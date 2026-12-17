import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  attendanceCorrectionLogs,
  attendanceRecords,
  classes,
  rfidCardHistory,
  rfidCards,
  rfidDevices,
  rfidEvents,
  schools,
  sections,
  students,
} from '../../db/schema.ts';
import {
  authenticateRfidDevice,
  getEsp32FirmwareTemplate,
  processRfidEventTx,
} from '../domain/rfid.ts';
import { getTeacherAssignments, requireAuth, requireRoles, type AuthenticatedRequest } from '../rbac.ts';
import { generateApiKey, rateLimit, writeAuditLog } from '../security.ts';

const router = Router();

// Admin: Register a new ESP32 RFID Reader/Writer Device
router.post(
  '/devices/register',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        deviceCode: z.string().min(3).max(40),
        name: z.string().min(2).max(100),
        location: z.string().min(2).max(120),
        directionMode: z.enum(['entry', 'exit', 'auto']).default('auto'),
        firmwareVersion: z.string().default('1.2.0'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid device registration details.' });
        return;
      }

      const [school] = await db.select().from(schools).limit(1);
      const { rawKey, hash, prefix } = generateApiKey();

      const [created] = await db
        .insert(rfidDevices)
        .values({
          schoolId: school.id,
          deviceCode: parsed.data.deviceCode.trim().toUpperCase(),
          name: parsed.data.name.trim(),
          location: parsed.data.location.trim(),
          directionMode: parsed.data.directionMode,
          apiKeyHash: hash,
          apiKeyPrefix: prefix,
          firmwareVersion: parsed.data.firmwareVersion,
          status: 'active',
        })
        .returning();

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: 'RFID_DEVICE_REGISTERED',
        entityType: 'rfid_device',
        entityId: created.id,
        details: { deviceCode: created.deviceCode, location: created.location },
      });

      // Return raw API key strictly once during registration
      res.status(201).json({
        device: {
          id: created.id,
          deviceCode: created.deviceCode,
          name: created.name,
          location: created.location,
          directionMode: created.directionMode,
          apiKeyPrefix: created.apiKeyPrefix,
        },
        deviceApiKey: rawKey,
        warning: 'Store this deviceApiKey securely on the ESP32 controller; it cannot be viewed again.',
      });
    } catch (error) {
      console.error('Device registration error:', error);
      res.status(400).json({ error: 'Failed to register RFID device (code may already exist).' });
    }
  }
);

router.post(
  '/devices/:id/rotate-key',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req: AuthenticatedRequest, res) => {
    const id = Number(req.params['id']);
    const { rawKey, hash, prefix } = generateApiKey();
    const [updated] = await db
      .update(rfidDevices)
      .set({ apiKeyHash: hash, apiKeyPrefix: prefix, status: 'active' })
      .where(eq(rfidDevices.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Device not found.' });
      return;
    }
    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleKey,
      action: 'RFID_DEVICE_KEY_ROTATED',
      entityType: 'rfid_device',
      entityId: id,
    });
    res.json({ deviceApiKey: rawKey, apiKeyPrefix: prefix });
  }
);

router.patch(
  '/devices/:id',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req: AuthenticatedRequest, res) => {
    const id = Number(req.params['id']);
    const schema = z.object({
      status: z.enum(['active', 'revoked']).optional(),
      directionMode: z.enum(['entry', 'exit', 'auto']).optional(),
      location: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid device update.' });
      return;
    }
    const [updated] = await db.update(rfidDevices).set(parsed.data).where(eq(rfidDevices.id, id)).returning();
    res.json({ device: updated });
  }
);

// Hardware Endpoint: Device Heartbeat
router.post('/devices/heartbeat', rateLimit(120, 60_000), async (req, res) => {
  try {
    const deviceCode = String(req.headers['x-device-code'] || '').trim().toUpperCase();
    const apiKey = String(req.headers['x-device-key'] || '').trim();
    const device = await authenticateRfidDevice(deviceCode, apiKey);
    if (!device) {
      res.status(401).json({ error: 'Unauthorized device credentials.' });
      return;
    }

    const firmwareVersion = String(req.body?.['firmwareVersion'] || device.firmwareVersion);
    await db
      .update(rfidDevices)
      .set({ lastHeartbeatAt: new Date(), firmwareVersion })
      .where(eq(rfidDevices.id, device.id));

    res.json({ ok: true, serverTime: new Date().toISOString(), directionMode: device.directionMode });
  } catch (error) {
    console.error('Device heartbeat error:', error);
    res.status(500).json({ error: 'Heartbeat failed.' });
  }
});

// Hardware Endpoint: Single RFID Attendance Scan
router.post('/attendance', rateLimit(120, 60_000), async (req, res) => {
  try {
    const deviceCode = String(req.headers['x-device-code'] || '').trim().toUpperCase();
    const apiKey = String(req.headers['x-device-key'] || '').trim();
    const device = await authenticateRfidDevice(deviceCode, apiKey);
    if (!device) {
      res.status(401).json({ error: 'Unauthorized RFID device.' });
      return;
    }

    const schema = z.object({
      eventUuid: z.string().min(6),
      cardUid: z.string().min(4),
      eventTimestamp: z.string().optional(),
      eventType: z.enum(['entry', 'exit']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid RFID event payload.' });
      return;
    }

    const ts = parsed.data.eventTimestamp ? new Date(parsed.data.eventTimestamp) : new Date();
    const validTs = Number.isNaN(ts.getTime()) ? new Date() : ts;

    const result = await processRfidEventTx({
      deviceId: device.id,
      deviceDirectionMode: device.directionMode,
      eventUuid: parsed.data.eventUuid,
      cardUid: parsed.data.cardUid,
      eventTimestamp: validTs,
      requestedType: parsed.data.eventType,
    });

    res.json(result);
  } catch (error) {
    console.error('RFID attendance error:', error);
    res.status(500).json({ error: 'Failed to process RFID event.' });
  }
});

// Hardware Endpoint: Batch Offline Synchronization
router.post('/attendance/batch', rateLimit(120, 60_000), async (req, res) => {
  try {
    const deviceCode = String(req.headers['x-device-code'] || '').trim().toUpperCase();
    const apiKey = String(req.headers['x-device-key'] || '').trim();
    const device = await authenticateRfidDevice(deviceCode, apiKey);
    if (!device) {
      res.status(401).json({ error: 'Unauthorized RFID device.' });
      return;
    }

    const schema = z.object({
      events: z.array(
        z.object({
          eventUuid: z.string().min(6),
          cardUid: z.string().min(4),
          eventTimestamp: z.string(),
          eventType: z.enum(['entry', 'exit']).optional(),
        })
      ),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid batch payload.' });
      return;
    }

    const results = [];
    for (const ev of parsed.data.events) {
      const ts = new Date(ev.eventTimestamp);
      const validTs = Number.isNaN(ts.getTime()) ? new Date() : ts;
      const resItem = await processRfidEventTx({
        deviceId: device.id,
        deviceDirectionMode: device.directionMode,
        eventUuid: ev.eventUuid,
        cardUid: ev.cardUid,
        eventTimestamp: validTs,
        requestedType: ev.eventType,
      });
      results.push({ eventUuid: ev.eventUuid, status: resItem.status, message: resItem.message });
    }

    await db
      .update(rfidDevices)
      .set({ lastHeartbeatAt: new Date(), lastSyncCount: parsed.data.events.length })
      .where(eq(rfidDevices.id, device.id));

    res.json({ synced: results.length, results });
  } catch (error) {
    console.error('RFID batch sync error:', error);
    res.status(500).json({ error: 'Batch synchronization failed.' });
  }
});

// Device Status & Event Logs
router.get(
  '/devices/status',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal', 'teacher'),
  async (_req, res) => {
    const now = Date.now();
    const devices = await db.select().from(rfidDevices).orderBy(rfidDevices.id);
    const enriched = devices.map((d) => {
      const msSinceHb = d.lastHeartbeatAt ? now - new Date(d.lastHeartbeatAt).getTime() : Infinity;
      return {
        id: d.id,
        deviceCode: d.deviceCode,
        name: d.name,
        location: d.location,
        directionMode: d.directionMode,
        apiKeyPrefix: d.apiKeyPrefix,
        firmwareVersion: d.firmwareVersion,
        status: d.status,
        onlineStatus: d.status === 'active' && msSinceHb < 5 * 60 * 1000 ? 'online' : 'offline',
        lastHeartbeatAt: d.lastHeartbeatAt,
        lastScanAt: d.lastScanAt,
        lastSyncCount: d.lastSyncCount,
      };
    });

    const recentEvents = await db
      .select({
        id: rfidEvents.id,
        eventUuid: rfidEvents.eventUuid,
        deviceCode: rfidDevices.deviceCode,
        deviceName: rfidDevices.name,
        cardUid: rfidEvents.cardUid,
        studentName: students.fullName,
        admissionNumber: students.admissionNumber,
        eventType: rfidEvents.eventType,
        eventTimestamp: rfidEvents.eventTimestamp,
        syncStatus: rfidEvents.syncStatus,
        errorMessage: rfidEvents.errorMessage,
      })
      .from(rfidEvents)
      .leftJoin(rfidDevices, eq(rfidEvents.deviceId, rfidDevices.id))
      .leftJoin(students, eq(rfidEvents.studentId, students.id))
      .orderBy(desc(rfidEvents.id))
      .limit(50);

    res.json({ devices: enriched, recentEvents });
  }
);

// RFID Card Management
router.get(
  '/cards',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal'),
  async (_req, res) => {
    const cards = await db
      .select({
        id: rfidCards.id,
        cardUid: rfidCards.cardUid,
        studentId: rfidCards.studentId,
        studentName: students.fullName,
        admissionNumber: students.admissionNumber,
        className: classes.name,
        sectionName: sections.name,
        status: rfidCards.status,
        assignedAt: rfidCards.assignedAt,
        notes: rfidCards.notes,
      })
      .from(rfidCards)
      .leftJoin(students, eq(rfidCards.studentId, students.id))
      .leftJoin(classes, eq(students.classId, classes.id))
      .leftJoin(sections, eq(students.sectionId, sections.id))
      .orderBy(desc(rfidCards.id));

    const history = await db
      .select({
        id: rfidCardHistory.id,
        cardId: rfidCardHistory.cardId,
        studentName: students.fullName,
        action: rfidCardHistory.action,
        reason: rfidCardHistory.reason,
        createdAt: rfidCardHistory.createdAt,
      })
      .from(rfidCardHistory)
      .leftJoin(students, eq(rfidCardHistory.studentId, students.id))
      .orderBy(desc(rfidCardHistory.id))
      .limit(40);

    res.json({ cards, history });
  }
);

router.post(
  '/cards',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        cardUid: z.string().min(4).max(40),
        studentId: z.coerce.number().int().positive().optional(),
        notes: z.string().max(200).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Valid card UID is required.' });
        return;
      }

      const [school] = await db.select().from(schools).limit(1);
      const uid = parsed.data.cardUid.trim().toUpperCase();

      const created = await db.transaction(async (tx) => {
        if (parsed.data.studentId) {
          // Deactivate any existing active card for this student before assigning new one
          await tx
            .update(rfidCards)
            .set({ status: 'replaced', deactivatedAt: new Date() })
            .where(and(eq(rfidCards.studentId, parsed.data.studentId), eq(rfidCards.status, 'active')));
        }

        const [card] = await tx
          .insert(rfidCards)
          .values({
            schoolId: school.id,
            cardUid: uid,
            studentId: parsed.data.studentId ?? null,
            status: 'active',
            assignedAt: parsed.data.studentId ? new Date() : null,
            notes: parsed.data.notes?.trim() ?? '',
          })
          .returning();

        await tx.insert(rfidCardHistory).values({
          cardId: card.id,
          studentId: parsed.data.studentId ?? null,
          action: parsed.data.studentId ? 'assigned' : 'registered',
          reason: parsed.data.notes?.trim() || 'Registered via RFID card desk',
          actorUserId: req.authUser!.id,
        });

        return card;
      });

      res.status(201).json({ card: created });
    } catch (error) {
      console.error('Register RFID card error:', error);
      res.status(400).json({ error: 'Failed to register RFID card (UID may already exist).' });
    }
  }
);

router.post(
  '/cards/:id/replace-lost',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const schema = z.object({ newCardUid: z.string().min(4).max(40), reason: z.string().default('Lost card replaced') });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Valid replacement card UID is required.' });
        return;
      }

      const [oldCard] = await db.select().from(rfidCards).where(eq(rfidCards.id, id)).limit(1);
      if (!oldCard) {
        res.status(404).json({ error: 'Card not found.' });
        return;
      }

      const replacement = await db.transaction(async (tx) => {
        await tx
          .update(rfidCards)
          .set({ status: 'lost', deactivatedAt: new Date() })
          .where(eq(rfidCards.id, oldCard.id));

        await tx.insert(rfidCardHistory).values({
          cardId: oldCard.id,
          studentId: oldCard.studentId,
          action: 'lost_replaced',
          reason: parsed.data.reason,
          actorUserId: req.authUser!.id,
        });

        const [newCard] = await tx
          .insert(rfidCards)
          .values({
            schoolId: oldCard.schoolId,
            cardUid: parsed.data.newCardUid.trim().toUpperCase(),
            studentId: oldCard.studentId,
            status: 'active',
            assignedAt: new Date(),
            notes: `Replacement for lost card ${oldCard.cardUid}`,
          })
          .returning();

        await tx.insert(rfidCardHistory).values({
          cardId: newCard.id,
          studentId: oldCard.studentId,
          action: 'reassigned',
          reason: parsed.data.reason,
          actorUserId: req.authUser!.id,
        });

        return newCard;
      });

      res.json({ card: replacement });
    } catch (error) {
      console.error('Replace lost card error:', error);
      res.status(400).json({ error: 'Failed to replace lost RFID card.' });
    }
  }
);

router.patch(
  '/cards/:id',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const schema = z.object({
        status: z.enum(['active', 'inactive']).optional(),
        studentId: z.coerce.number().int().positive().nullable().optional(),
        reason: z.string().max(200).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid RFID card update payload.' });
        return;
      }

      const [existing] = await db.select().from(rfidCards).where(eq(rfidCards.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'RFID card not found.' });
        return;
      }

      const updated = await db.transaction(async (tx) => {
        if (parsed.data.studentId) {
          await tx
            .update(rfidCards)
            .set({ status: 'replaced', deactivatedAt: new Date() })
            .where(and(eq(rfidCards.studentId, parsed.data.studentId), eq(rfidCards.status, 'active')));
        }

        const nextStatus = parsed.data.status ?? existing.status;
        const nextStudentId = parsed.data.studentId !== undefined ? parsed.data.studentId : existing.studentId;
        const [card] = await tx
          .update(rfidCards)
          .set({
            status: nextStatus,
            studentId: nextStudentId,
            assignedAt: parsed.data.studentId ? new Date() : existing.assignedAt,
            deactivatedAt: nextStatus === 'inactive' ? new Date() : null,
          })
          .where(eq(rfidCards.id, id))
          .returning();

        const actionName =
          parsed.data.studentId !== undefined && parsed.data.studentId !== existing.studentId
            ? 'reassigned'
            : nextStatus === 'inactive'
              ? 'deactivated'
              : 'assigned';

        await tx.insert(rfidCardHistory).values({
          cardId: card.id,
          studentId: card.studentId,
          action: actionName,
          reason: parsed.data.reason?.trim() || `Card ${actionName} by administrator`,
          actorUserId: req.authUser!.id,
        });

        return card;
      });

      res.json({ card: updated });
    } catch (error) {
      console.error('Update RFID card error:', error);
      res.status(500).json({ error: 'Failed to update RFID card.' });
    }
  }
);

// Attendance Logs & Audited Manual Correction
router.get(
  '/attendance-logs',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal', 'teacher'),
  async (req: AuthenticatedRequest, res) => {
    const date = String(req.query['date'] || new Date().toISOString().slice(0, 10));
    const classId = req.query['classId'] ? Number(req.query['classId']) : null;

    const rows = await db
      .select({
        id: attendanceRecords.id,
        studentId: attendanceRecords.studentId,
        studentName: students.fullName,
        admissionNumber: students.admissionNumber,
        classId: attendanceRecords.classId,
        className: classes.name,
        sectionName: sections.name,
        attendanceDate: attendanceRecords.attendanceDate,
        status: attendanceRecords.status,
        source: attendanceRecords.source,
        entryTime: attendanceRecords.entryTime,
        exitTime: attendanceRecords.exitTime,
        correctionReason: attendanceRecords.correctionReason,
      })
      .from(attendanceRecords)
      .leftJoin(students, eq(attendanceRecords.studentId, students.id))
      .leftJoin(classes, eq(attendanceRecords.classId, classes.id))
      .leftJoin(sections, eq(attendanceRecords.sectionId, sections.id))
      .where(eq(attendanceRecords.attendanceDate, date))
      .orderBy(students.fullName);

    let scoped = rows;
    if (req.authUser!.roleKey === 'teacher') {
      const assigns = await getTeacherAssignments(req.authUser!.id);
      const allowedClasses = new Set(assigns.map((a) => a.classId));
      scoped = rows.filter((r) => allowedClasses.has(r.classId));
    }

    const filtered = classId ? scoped.filter((r) => r.classId === classId) : scoped;
    res.json({ date, records: filtered });
  }
);

router.post(
  '/attendance/manual-correct',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal', 'teacher'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        studentId: z.coerce.number().int().positive(),
        attendanceDate: z.string().min(8),
        status: z.enum(['present', 'absent', 'late', 'excused']),
        reason: z.string().min(4),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Student, date, status, and correction reason are required.' });
        return;
      }

      const [st] = await db.select().from(students).where(eq(students.id, parsed.data.studentId)).limit(1);
      if (!st) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }

      if (req.authUser!.roleKey === 'teacher') {
        const assigns = await getTeacherAssignments(req.authUser!.id);
        if (!assigns.some((a) => a.classId === st.classId)) {
          res.status(403).json({ error: 'Forbidden: Student belongs to an unassigned class.' });
          return;
        }
      }

      const updated = await db.transaction(async (tx) => {
        const existing = await tx
          .select()
          .from(attendanceRecords)
          .where(
            and(
              eq(attendanceRecords.studentId, st.id),
              eq(attendanceRecords.attendanceDate, parsed.data.attendanceDate)
            )
          )
          .limit(1);

        if (existing[0]) {
          const [saved] = await tx
            .update(attendanceRecords)
            .set({
              status: parsed.data.status,
              correctionReason: parsed.data.reason.trim(),
              markedBy: req.authUser!.id,
              updatedAt: new Date(),
            })
            .where(eq(attendanceRecords.id, existing[0].id))
            .returning();

          await tx.insert(attendanceCorrectionLogs).values({
            attendanceRecordId: saved.id,
            previousStatus: existing[0].status,
            newStatus: parsed.data.status,
            reason: parsed.data.reason.trim(),
            correctedBy: req.authUser!.id,
          });
          return saved;
        }

        const [inserted] = await tx
          .insert(attendanceRecords)
          .values({
            studentId: st.id,
            classId: st.classId,
            sectionId: st.sectionId,
            attendanceDate: parsed.data.attendanceDate,
            status: parsed.data.status,
            source: 'manual',
            markedBy: req.authUser!.id,
            correctionReason: parsed.data.reason.trim(),
          })
          .returning();

        await tx.insert(attendanceCorrectionLogs).values({
          attendanceRecordId: inserted.id,
          previousStatus: 'unmarked',
          newStatus: parsed.data.status,
          reason: parsed.data.reason.trim(),
          correctedBy: req.authUser!.id,
        });
        return inserted;
      });

      res.json({ record: updated });
    } catch (error) {
      console.error('Manual correction error:', error);
      res.status(500).json({ error: 'Failed to update attendance record.' });
    }
  }
);

// Development-Only RFID Simulator (Strictly disabled if demoMode === false)
router.post(
  '/simulator/tap',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const [school] = await db.select().from(schools).limit(1);
      if (!school?.demoMode) {
        res.status(403).json({ error: 'RFID simulator is disabled in production mode.' });
        return;
      }

      const schema = z.object({
        deviceCode: z.string().min(3),
        cardUid: z.string().min(4),
        eventType: z.enum(['entry', 'exit']).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Select device and card UID.' });
        return;
      }

      const [device] = await db
        .select()
        .from(rfidDevices)
        .where(eq(rfidDevices.deviceCode, parsed.data.deviceCode.toUpperCase()))
        .limit(1);
      if (!device) {
        res.status(404).json({ error: 'Device not found.' });
        return;
      }

      const result = await processRfidEventTx({
        deviceId: device.id,
        deviceDirectionMode: device.directionMode,
        eventUuid: `sim-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        cardUid: parsed.data.cardUid,
        eventTimestamp: new Date(),
        requestedType: parsed.data.eventType,
      });

      res.json({ simulated: true, ...result });
    } catch (error) {
      console.error('Simulator tap error:', error);
      res.status(500).json({ error: 'RFID simulation failed.' });
    }
  }
);

router.get(
  '/esp32-firmware',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req, res) => {
    const baseUrl = process.env['APP_URL'] || `${req.protocol}://${req.get('host')}`;
    const code = getEsp32FirmwareTemplate(baseUrl);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ris_esp32_rfid_reader.ino"');
    res.send(code);
  }
);

export default router;
