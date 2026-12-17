import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import type { Request, Response, NextFunction } from 'express';
import { db } from '../db/index.ts';
import { auditLogs } from '../db/schema.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env['SESSION_SECRET'] || EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export interface SessionPayload {
  userId: number;
  email: string;
  roleKey: string;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>, ttlSeconds = 60 * 60 * 12): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const data = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(data).digest('base64url');
  return `ris.${data}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token.startsWith('ris.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, data, sig] = parts;
  if (!data || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.userId || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

export function generateApiKey(): { rawKey: string; hash: string; prefix: string } {
  const rawKey = `ris_rfid_${crypto.randomBytes(24).toString('hex')}`;
  return {
    rawKey,
    hash: hashApiKey(rawKey),
    prefix: rawKey.slice(0, 14),
  };
}

export const PRIVATE_UPLOAD_ROOT = path.resolve(process.cwd(), 'private_uploads');

export function ensurePrivateUploadDir(subDir = ''): string {
  const target = subDir ? path.resolve(PRIVATE_UPLOAD_ROOT, subDir) : PRIVATE_UPLOAD_ROOT;
  if (target !== PRIVATE_UPLOAD_ROOT && !target.startsWith(PRIVATE_UPLOAD_ROOT + path.sep)) {
    throw new Error('Invalid upload directory path');
  }
  fs.mkdirSync(target, { recursive: true });
  return target;
}

export function resolvePrivateFilePath(relativePath: string): string | null {
  const cleaned = relativePath.replace(/^\/+/, '');
  const resolved = path.resolve(PRIVATE_UPLOAD_ROOT, cleaned);
  if (!resolved.startsWith(PRIVATE_UPLOAD_ROOT + path.sep)) {
    return null;
  }
  return resolved;
}

// Simple in-memory sliding window rate limiter for API protection
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'unknown'}:${req.baseUrl}`;
    const now = Date.now();
    const bucket = rateLimitBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please slow down and try again.' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

export async function writeAuditLog(params: {
  actorUserId?: number | null;
  actorEmail?: string;
  actorRole?: string;
  action: string;
  entityType: string;
  entityId?: string | number;
  details?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditLogs).values({
      actorUserId: params.actorUserId ?? null,
      actorEmail: params.actorEmail ?? 'system',
      actorRole: params.actorRole ?? 'system',
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId !== undefined ? String(params.entityId) : '',
      detailsJson: params.details ?? {},
    });
  } catch (error) {
    console.error('Audit log write failed:', error);
  }
}
