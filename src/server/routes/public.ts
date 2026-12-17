import path from 'node:path';
import multer from 'multer';
import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  academicYears,
  admissionEnquiries,
  admissions,
  announcements,
  classes,
  events,
  galleryItems,
  schools,
  websiteContents,
} from '../../db/schema.ts';
import { ensurePrivateUploadDir, rateLimit } from '../security.ts';

const router = Router();

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, ensurePrivateUploadDir('admissions'));
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
    cb(null, `adm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`);
  },
});

const admissionUpload = multer({
  storage: uploadStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    cb(null, allowed.includes(file.mimetype));
  },
});

router.get('/overview', async (_req, res) => {
  try {
    const [school] = await db.select().from(schools).limit(1);
    const sections = await db.select().from(websiteContents).orderBy(websiteContents.sortOrder);
    const eventRows = await db
      .select()
      .from(events)
      .where(eq(events.isPublic, true))
      .orderBy(events.eventDate);
    const announcementRows = await db
      .select()
      .from(announcements)
      .where(eq(announcements.isPublished, true))
      .orderBy(desc(announcements.createdAt))
      .limit(10);
    const galleryRows = await db.select().from(galleryItems).orderBy(desc(galleryItems.createdAt));
    const classRows = await db.select().from(classes).orderBy(classes.numericOrder);

    res.json({
      school: school
        ? {
            name: school.name,
            tagline: school.tagline,
            address: school.address,
            city: school.city,
            phone: school.phone,
            email: school.email,
            affiliationText: school.affiliationText,
            principalName: school.principalName,
            principalMessage: school.principalMessage,
            visionText: school.visionText,
            missionText: school.missionText,
            aboutText: school.aboutText,
            mapLat: Number(school.mapLat) || 28.6139,
            mapLng: Number(school.mapLng) || 77.209,
            demoMode: school.demoMode,
          }
        : null,
      sections,
      events: eventRows,
      announcements: announcementRows.filter((a) => a.audience === 'all' || a.audience === 'public'),
      gallery: galleryRows,
      classes: classRows,
    });
  } catch (error) {
    console.error('Public overview error:', error);
    res.status(500).json({ error: 'Unable to load school information.' });
  }
});

router.post('/enquiries', rateLimit(20, 60_000), async (req, res) => {
  try {
    const schema = z.object({
      studentName: z.string().min(2).max(120),
      parentName: z.string().min(2).max(120),
      email: z.string().email(),
      phone: z.string().min(7).max(24),
      targetClass: z.string().min(1).max(60),
      message: z.string().max(1000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all required enquiry fields.' });
      return;
    }

    const [school] = await db.select().from(schools).limit(1);
    const [created] = await db
      .insert(admissionEnquiries)
      .values({
        schoolId: school?.id ?? 1,
        studentName: parsed.data.studentName.trim(),
        parentName: parsed.data.parentName.trim(),
        email: parsed.data.email.toLowerCase().trim(),
        phone: parsed.data.phone.trim(),
        targetClass: parsed.data.targetClass.trim(),
        message: parsed.data.message?.trim() ?? '',
        status: 'new',
      })
      .returning();

    res.status(201).json({ enquiry: created });
  } catch (error) {
    console.error('Enquiry error:', error);
    res.status(500).json({ error: 'Failed to submit enquiry.' });
  }
});

router.post('/applications', rateLimit(15, 60_000), admissionUpload.single('document'), async (req, res) => {
  try {
    const schema = z.object({
      studentName: z.string().min(2).max(120),
      dob: z.string().min(8).max(20),
      gender: z.string().min(1).max(30),
      targetClassId: z.coerce.number().int().positive(),
      parentName: z.string().min(2).max(120),
      parentEmail: z.string().email(),
      parentPhone: z.string().min(7).max(24),
      emergencyContact: z.string().max(30).optional(),
      previousSchool: z.string().max(160).optional(),
      address: z.string().max(300).optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all required application fields.' });
      return;
    }

    const [school] = await db.select().from(schools).limit(1);
    const [ay] = await db.select().from(academicYears).where(eq(academicYears.isCurrent, true)).limit(1);

    const appNumber = `APP-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const docs = req.file
      ? [{ name: req.file.originalname, path: `admissions/${req.file.filename}`, verified: false }]
      : [];

    const [created] = await db
      .insert(admissions)
      .values({
        schoolId: school?.id ?? 1,
        applicationNumber: appNumber,
        studentName: parsed.data.studentName.trim(),
        dob: parsed.data.dob,
        gender: parsed.data.gender,
        targetClassId: parsed.data.targetClassId,
        academicYearId: ay?.id ?? 1,
        parentName: parsed.data.parentName.trim(),
        parentEmail: parsed.data.parentEmail.toLowerCase().trim(),
        parentPhone: parsed.data.parentPhone.trim(),
        emergencyContact: parsed.data.emergencyContact?.trim() ?? '',
        previousSchool: parsed.data.previousSchool?.trim() ?? '',
        address: parsed.data.address?.trim() ?? '',
        documentsJson: docs,
        status: 'submitted',
      })
      .returning();

    res.status(201).json({
      application: {
        id: created.id,
        applicationNumber: created.applicationNumber,
        status: created.status,
      },
    });
  } catch (error) {
    console.error('Application submission error:', error);
    res.status(500).json({ error: 'Failed to submit admission application.' });
  }
});

router.get('/applications/track', async (req, res) => {
  try {
    const appNo = String(req.query['applicationNumber'] || '').trim();
    const email = String(req.query['email'] || '').toLowerCase().trim();
    if (!appNo || !email) {
      res.status(400).json({ error: 'Both application number and parent email are required.' });
      return;
    }

    const rows = await db
      .select({
        applicationNumber: admissions.applicationNumber,
        studentName: admissions.studentName,
        status: admissions.status,
        reviewNotes: admissions.reviewNotes,
        createdAt: admissions.createdAt,
      })
      .from(admissions)
      .where(and(eq(admissions.applicationNumber, appNo), eq(admissions.parentEmail, email)))
      .limit(1);

    if (!rows[0]) {
      res.status(404).json({ error: 'No matching application found.' });
      return;
    }

    res.json({ application: rows[0] });
  } catch (error) {
    console.error('Track application error:', error);
    res.status(500).json({ error: 'Failed to look up application status.' });
  }
});

export default router;
