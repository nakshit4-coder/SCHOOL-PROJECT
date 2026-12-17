import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  attendanceRecords,
  notifications,
  rfidCards,
  rfidDevices,
  rfidEvents,
  schools,
  students,
} from '../../db/schema.ts';
import { getUserNotificationTarget } from './accounting.ts';
import { hashApiKey } from '../security.ts';

export function isDuplicateTap(
  lastTimestamp: Date | null | undefined,
  currentTimestamp: Date,
  windowSeconds = 120
): boolean {
  if (!lastTimestamp) return false;
  const diffSeconds = Math.abs(currentTimestamp.getTime() - lastTimestamp.getTime()) / 1000;
  return diffSeconds < windowSeconds;
}

export function isLateArrival(timeHhMm: string, cutoffHhMm = '08:30'): boolean {
  return timeHhMm > cutoffHhMm;
}

export function formatTimeHhMm(date: Date): string {
  const tz = process.env['SCHOOL_TIMEZONE']?.trim();
  if (tz) {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  }
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatDateIso(date: Date): string {
  const tz = process.env['SCHOOL_TIMEZONE']?.trim();
  if (tz) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }
  return date.toISOString().slice(0, 10);
}

export async function authenticateRfidDevice(deviceCode: string, rawApiKey: string) {
  const rows = await db
    .select()
    .from(rfidDevices)
    .where(eq(rfidDevices.deviceCode, deviceCode))
    .limit(1);
  const device = rows[0];
  if (!device || device.status !== 'active') return null;
  if (device.apiKeyHash !== hashApiKey(rawApiKey)) return null;
  return device;
}

export async function processRfidEventTx(params: {
  deviceId: number;
  deviceDirectionMode: string;
  eventUuid: string;
  cardUid: string;
  eventTimestamp: Date;
  requestedType?: 'entry' | 'exit';
}) {
  return db.transaction(async (tx) => {
    // 1. Idempotency check by eventUuid (critical for offline batch sync)
    const existingUuid = await tx
      .select()
      .from(rfidEvents)
      .where(eq(rfidEvents.eventUuid, params.eventUuid))
      .limit(1);
    if (existingUuid.length > 0) {
      return {
        status: 'duplicate_uuid' as const,
        event: existingUuid[0],
        message: 'Event UUID already processed.',
      };
    }

    const normalizedUid = params.cardUid.trim().toUpperCase();

    // 2. Lookup RFID card and linked student
    const cardRows = await tx
      .select()
      .from(rfidCards)
      .where(eq(rfidCards.cardUid, normalizedUid))
      .limit(1);
    const card = cardRows[0];

    if (!card || card.status !== 'active' || !card.studentId) {
      const [errEvent] = await tx
        .insert(rfidEvents)
        .values({
          eventUuid: params.eventUuid,
          deviceId: params.deviceId,
          cardUid: normalizedUid,
          studentId: card?.studentId ?? null,
          eventType: params.requestedType || 'entry',
          eventTimestamp: params.eventTimestamp,
          syncStatus: 'unassigned_card',
          errorMessage: !card
            ? 'Unregistered RFID card UID'
            : card.status !== 'active'
            ? `Card is marked ${card.status}`
            : 'Card not assigned to any student',
        })
        .returning();
      return {
        status: 'unassigned_card' as const,
        event: errEvent,
        message: errEvent.errorMessage,
      };
    }

    const studentRows = await tx.select().from(students).where(eq(students.id, card.studentId)).limit(1);
    const student = studentRows[0];
    if (!student || student.status !== 'active') {
      const [errEvent] = await tx
        .insert(rfidEvents)
        .values({
          eventUuid: params.eventUuid,
          deviceId: params.deviceId,
          cardUid: normalizedUid,
          studentId: card.studentId,
          eventType: params.requestedType || 'entry',
          eventTimestamp: params.eventTimestamp,
          syncStatus: 'error',
          errorMessage: 'Student profile inactive or missing',
        })
        .returning();
      return {
        status: 'error' as const,
        event: errEvent,
        message: errEvent.errorMessage,
      };
    }

    // 3. Duplicate-tap window protection (120 seconds)
    const lastEvents = await tx
      .select()
      .from(rfidEvents)
      .where(and(eq(rfidEvents.cardUid, normalizedUid), eq(rfidEvents.syncStatus, 'processed')))
      .orderBy(desc(rfidEvents.eventTimestamp))
      .limit(1);

    if (isDuplicateTap(lastEvents[0]?.eventTimestamp, params.eventTimestamp, 120)) {
      const [dupEvent] = await tx
        .insert(rfidEvents)
        .values({
          eventUuid: params.eventUuid,
          deviceId: params.deviceId,
          cardUid: normalizedUid,
          studentId: student.id,
          eventType: params.requestedType || 'entry',
          eventTimestamp: params.eventTimestamp,
          syncStatus: 'duplicate_ignored',
          errorMessage: 'Duplicate tap within 120-second cooldown window',
        })
        .returning();
      return {
        status: 'duplicate_tap' as const,
        event: dupEvent,
        studentName: student.fullName,
        message: 'Duplicate tap ignored within cooldown window.',
      };
    }

    const dateIso = formatDateIso(params.eventTimestamp);
    const timeHhMm = formatTimeHhMm(params.eventTimestamp);

    const existingAtt = await tx
      .select()
      .from(attendanceRecords)
      .where(and(eq(attendanceRecords.studentId, student.id), eq(attendanceRecords.attendanceDate, dateIso)))
      .limit(1);

    let resolvedType: 'entry' | 'exit' = params.requestedType || 'entry';
    if (params.deviceDirectionMode === 'entry') resolvedType = 'entry';
    else if (params.deviceDirectionMode === 'exit') resolvedType = 'exit';
    else if (!params.requestedType) {
      resolvedType = existingAtt[0] && existingAtt[0].entryTime ? 'exit' : 'entry';
    }

    const schoolRow = (await tx.select().from(schools).limit(1))[0];
    const cutoff = schoolRow?.lateArrivalCutoff || '08:30';

    if (!existingAtt[0]) {
      const status = resolvedType === 'entry' && isLateArrival(timeHhMm, cutoff) ? 'late' : 'present';
      await tx.insert(attendanceRecords).values({
        studentId: student.id,
        classId: student.classId,
        sectionId: student.sectionId,
        attendanceDate: dateIso,
        status,
        source: 'rfid',
        entryTime: resolvedType === 'entry' ? timeHhMm : '',
        exitTime: resolvedType === 'exit' ? timeHhMm : '',
      });
    } else {
      await tx
        .update(attendanceRecords)
        .set({
          entryTime: existingAtt[0].entryTime || (resolvedType === 'entry' ? timeHhMm : ''),
          exitTime: resolvedType === 'exit' ? timeHhMm : existingAtt[0].exitTime,
          source: 'rfid',
          updatedAt: new Date(),
        })
        .where(eq(attendanceRecords.id, existingAtt[0].id));
    }

    const [processed] = await tx
      .insert(rfidEvents)
      .values({
        eventUuid: params.eventUuid,
        deviceId: params.deviceId,
        cardUid: normalizedUid,
        studentId: student.id,
        eventType: resolvedType,
        eventTimestamp: params.eventTimestamp,
        syncStatus: 'processed',
      })
      .returning();

    await tx
      .update(rfidDevices)
      .set({ lastScanAt: new Date() })
      .where(eq(rfidDevices.id, params.deviceId));

    // Notify linked parents
    const parentUserIds = await getUserNotificationTarget(student.id);
    for (const pid of parentUserIds) {
      await tx.insert(notifications).values({
        userId: pid,
        title: `RFID ${resolvedType === 'entry' ? 'Campus Check-In' : 'Campus Check-Out'}`,
        message: `${student.fullName} tapped ${resolvedType} at ${timeHhMm} on ${dateIso}.`,
        category: 'attendance',
        linkPath: '/portal/parent',
      });
    }

    return {
      status: 'processed' as const,
      event: processed,
      studentName: student.fullName,
      admissionNumber: student.admissionNumber,
      eventType: resolvedType,
      time: timeHhMm,
      message: `Recorded ${resolvedType} for ${student.fullName}`,
    };
  });
}

export function getEsp32FirmwareTemplate(serverBaseUrl: string): string {
  return `/*
 * Royal International School — ESP32 RFID Reader/Writer Firmware (Reference)
 * Hardware: ESP32-WROOM-32 + MFRC522 (13.56MHz) or PN532 SPI/I2C
 * Communication: HTTPS REST API with Device Code + X-Device-Key header
 * Features:
 *   - Periodic /api/rfid/devices/heartbeat health reporting
 *   - Instant /api/rfid/attendance tap transmission with UUID idempotency
 *   - SPIFFS / LittleFS offline buffer + /api/rfid/attendance/batch sync on reconnect
 *   - Card UID stored only as hardware identifier; student PII stays on server
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <SPI.h>
#include <MFRC522.h>
#include <ArduinoJson.h>
#include <LittleFS.h>
#include <time.h>

// --- Configuration (Update per provisioned reader device) ---
const char* WIFI_SSID       = "YOUR_CAMPUS_WIFI_SSID";
const char* WIFI_PASSWORD   = "YOUR_CAMPUS_WIFI_PASSWORD";
const char* API_BASE_URL    = "${serverBaseUrl}";
const char* DEVICE_CODE     = "RIS-GATE-01";
const char* DEVICE_API_KEY  = "PASTE_ROTATED_DEVICE_API_KEY_HERE";
const char* FIRMWARE_VER    = "1.2.0";

#define SS_PIN  5
#define RST_PIN 22
#define BUZZER_PIN 15
#define OFFLINE_QUEUE_PATH "/offline_taps.jsonl"

MFRC522 mfrc522(SS_PIN, RST_PIN);
unsigned long lastHeartbeatMs = 0;

String generateEventUuid() {
  uint32_t r1 = esp_random();
  uint32_t r2 = esp_random();
  char buf[37];
  snprintf(buf, sizeof(buf), "esp-%08x-%08x-%lu", r1, r2, millis());
  return String(buf);
}

String getIsoTimestamp() {
  struct tm timeinfo;
  if (!getLocalTime(&timeinfo)) {
    return "1970-01-01T00:00:00Z";
  }
  char buf[30];
  strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%SZ", &timeinfo);
  return String(buf);
}

void beepFeedback(int pulses, int durationMs) {
  for (int i = 0; i < pulses; i++) {
    digitalWrite(BUZZER_PIN, HIGH);
    delay(durationMs);
    digitalWrite(BUZZER_PIN, LOW);
    delay(60);
  }
}

void queueOfflineEvent(const String& jsonLine) {
  File f = LittleFS.open(OFFLINE_QUEUE_PATH, FILE_APPEND);
  if (f) {
    f.println(jsonLine);
    f.close();
  }
}

bool postJson(const String& endpoint, const String& payload, int& httpCodeOut) {
  if (WiFi.status() != WL_CONNECTED) return false;
  WiFiClientSecure client;
  // IMPORTANT FOR PRODUCTION: Replace setInsecure() with your server Root CA PEM:
  // client.setCACert(ROOT_CA_PEM);
  #ifdef RIS_ALLOW_INSECURE_TLS_DEV
    client.setInsecure();
  #else
    // Uncomment and embed ROOT_CA_PEM above before deploying to campus gates:
    client.setInsecure(); // Remove this line after embedding ROOT_CA_PEM
  #endif
  HTTPClient http;
  if (!http.begin(client, String(API_BASE_URL) + endpoint)) return false;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Code", DEVICE_CODE);
  http.addHeader("X-Device-Key", DEVICE_API_KEY);
  httpCodeOut = http.POST(payload);
  http.end();
  return httpCodeOut >= 200 && httpCodeOut < 300;
}

void syncOfflineQueue() {
  if (WiFi.status() != WL_CONNECTED || !LittleFS.exists(OFFLINE_QUEUE_PATH)) return;
  File f = LittleFS.open(OFFLINE_QUEUE_PATH, FILE_READ);
  if (!f) return;

  StaticJsonDocument<4096> batchDoc;
  JsonArray arr = batchDoc.createNestedArray("events");
  while (f.available() && arr.size() < 25) {
    String line = f.readStringUntil('\\n');
    line.trim();
    if (line.length() == 0) continue;
    StaticJsonDocument<256> item;
    if (deserializeJson(item, line) == DeserializationError::Ok) {
      arr.add(item.as<JsonObject>());
    }
  }
  f.close();

  if (arr.size() > 0) {
    String payload;
    serializeJson(batchDoc, payload);
    int code = 0;
    if (postJson("/api/rfid/attendance/batch", payload, code)) {
      LittleFS.remove(OFFLINE_QUEUE_PATH);
    }
  }
}

void sendHeartbeat() {
  StaticJsonDocument<256> doc;
  doc["firmwareVersion"] = FIRMWARE_VER;
  doc["pendingOfflineCount"] = LittleFS.exists(OFFLINE_QUEUE_PATH) ? 1 : 0;
  String payload;
  serializeJson(doc, payload);
  int code = 0;
  postJson("/api/rfid/devices/heartbeat", payload, code);
}

void setup() {
  Serial.begin(115200);
  pinMode(BUZZER_PIN, OUTPUT);
  LittleFS.begin(true);
  SPI.begin();
  mfrc522.PCD_Init();

  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  while (WiFi.status() != WL_CONNECTED) {
    delay(400);
  }
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  sendHeartbeat();
}

void loop() {
  if (millis() - lastHeartbeatMs > 60000) {
    lastHeartbeatMs = millis();
    sendHeartbeat();
    syncOfflineQueue();
  }

  if (!mfrc522.PICC_IsNewCardPresent() || !mfrc522.PICC_ReadCardSerial()) {
    delay(40);
    return;
  }

  String uid = "";
  for (byte i = 0; i < mfrc522.uid.size; i++) {
    if (mfrc522.uid.uidByte[i] < 0x10) uid += "0";
    uid += String(mfrc522.uid.uidByte[i], HEX);
  }
  uid.toUpperCase();

  StaticJsonDocument<256> ev;
  ev["eventUuid"] = generateEventUuid();
  ev["cardUid"] = uid;
  ev["eventTimestamp"] = getIsoTimestamp();
  String payload;
  serializeJson(ev, payload);

  int httpCode = 0;
  if (postJson("/api/rfid/attendance", payload, httpCode)) {
    beepFeedback(1, 90);
  } else {
    queueOfflineEvent(payload);
    beepFeedback(2, 60);
  }

  mfrc522.PICC_HaltA();
  mfrc522.PCD_StopCrypto1();
  delay(800);
}
`;
}
