import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { getPublicSupabaseConfig, verifySupabaseAccessToken } from '../src/lib/supabase-admin.ts';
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

  it('verifies Supabase JWTs against SUPABASE_JWKS_URL and never exposes secretKey publicly', async () => {
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const jwk = await exportJWK(publicKey);
    jwk.kid = 'test-sb-kid-1';
    jwk.alg = 'ES256';
    jwk.use = 'sig';

    const jwksServer = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ keys: [jwk] }));
    });
    await new Promise<void>((resolve) => jwksServer.listen(0, '127.0.0.1', () => resolve()));
    const port = (jwksServer.address() as AddressInfo).port;

    const prevEnv = {
      url: process.env['SUPABASE_URL'],
      pub: process.env['SUPABASE_PUBLISHABLE_KEY'],
      sec: process.env['SUPABASE_SECRET_KEY'],
      jwks: process.env['SUPABASE_JWKS_URL'],
    };

    try {
      process.env['SUPABASE_URL'] = 'https://example-proj.supabase.co';
      process.env['SUPABASE_PUBLISHABLE_KEY'] = 'sb_publishable_demo_only';
      process.env['SUPABASE_SECRET_KEY'] = 'sb_secret_never_leak';
      process.env['SUPABASE_JWKS_URL'] = `http://127.0.0.1:${port}/jwks.json`;

      const publicCfg = getPublicSupabaseConfig();
      expect(publicCfg.enabled).toBe(true);
      expect(JSON.stringify(publicCfg)).not.toContain('sb_secret_never_leak');

      const validJwt = await new SignJWT({
        email: 'parent.sb@example.com',
        user_metadata: { full_name: 'Supabase Parent' },
      })
        .setProtectedHeader({ alg: 'ES256', kid: 'test-sb-kid-1' })
        .setSubject('sb-uid-12345')
        .setIssuer('https://example-proj.supabase.co/auth/v1')
        .setExpirationTime('10m')
        .sign(privateKey);

      const verified = await verifySupabaseAccessToken(validJwt);
      expect(verified.uid).toBe('sb-uid-12345');
      expect(verified.email).toBe('parent.sb@example.com');
      expect(verified.fullName).toBe('Supabase Parent');

      const tamperedJwt = `${validJwt.slice(0, -4)}AAAA`;
      await expect(verifySupabaseAccessToken(tamperedJwt)).rejects.toThrow();
    } finally {
      if (prevEnv.url === undefined) delete process.env['SUPABASE_URL'];
      else process.env['SUPABASE_URL'] = prevEnv.url;
      if (prevEnv.pub === undefined) delete process.env['SUPABASE_PUBLISHABLE_KEY'];
      else process.env['SUPABASE_PUBLISHABLE_KEY'] = prevEnv.pub;
      if (prevEnv.sec === undefined) delete process.env['SUPABASE_SECRET_KEY'];
      else process.env['SUPABASE_SECRET_KEY'] = prevEnv.sec;
      if (prevEnv.jwks === undefined) delete process.env['SUPABASE_JWKS_URL'];
      else process.env['SUPABASE_JWKS_URL'] = prevEnv.jwks;
      await new Promise<void>((resolve) => jwksServer.close(() => resolve()));
    }
  });
});
