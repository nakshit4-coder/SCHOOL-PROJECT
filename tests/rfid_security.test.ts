import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isDuplicateTap, isLateArrival } from '../src/server/domain/rfid.ts';
import {
  generateApiKey,
  hashPassword,
  PRIVATE_UPLOAD_ROOT,
  resolvePrivateFilePath,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from '../src/server/security.ts';

describe('RFID Rules & Platform Security', () => {
  it('enforces 120-second duplicate tap window and late-arrival cutoff', () => {
    const t0 = new Date('2026-12-16T08:15:00Z');
    const t30s = new Date('2026-12-16T08:15:30Z');
    const t180s = new Date('2026-12-16T08:18:00Z');

    expect(isDuplicateTap(t0, t30s, 120)).toBe(true);
    expect(isDuplicateTap(t0, t180s, 120)).toBe(false);
    expect(isDuplicateTap(null, t0, 120)).toBe(false);

    expect(isLateArrival('08:29', '08:30')).toBe(false);
    expect(isLateArrival('08:30', '08:30')).toBe(false);
    expect(isLateArrival('08:31', '08:30')).toBe(true);
  });

  it('hashes and verifies passwords with scrypt timingSafeEqual', () => {
    const hash = hashPassword('RoyalDemo#2026');
    expect(verifyPassword('RoyalDemo#2026', hash)).toBe(true);
    expect(verifyPassword('WrongPassword', hash)).toBe(false);
    expect(verifyPassword('RoyalDemo#2026', 'malformed')).toBe(false);
  });

  it('signs and verifies HMAC-SHA256 session tokens and rejects tampering', () => {
    const token = signSessionToken({ userId: 42, email: 'admin@royalschool.demo', roleKey: 'school_admin' });
    const verified = verifySessionToken(token);
    expect(verified?.userId).toBe(42);
    expect(verified?.roleKey).toBe('school_admin');

    const tampered = `${token.slice(0, -3)}xyz`;
    expect(verifySessionToken(tampered)).toBeNull();
  });

  it('generates prefixed hashed RFID device keys and blocks path traversal in private uploads', () => {
    const key = generateApiKey();
    expect(key.rawKey.startsWith('ris_rfid_')).toBe(true);
    expect(key.hash).toHaveLength(64);

    const safe = resolvePrivateFilePath('payment_proofs/sample.png');
    expect(safe).toBe(path.resolve(PRIVATE_UPLOAD_ROOT, 'payment_proofs/sample.png'));
    expect(resolvePrivateFilePath('../../etc/passwd')).toBeNull();
  });
});
