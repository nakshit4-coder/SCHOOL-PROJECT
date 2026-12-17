import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createRemoteJWKSet, jwtVerify } from 'jose';

let cachedAdminClient: SupabaseClient | null = null;
let cachedAdminKey = '';
let cachedJwksUrl = '';
let cachedJwksFn: ReturnType<typeof createRemoteJWKSet> | null = null;

export interface VerifiedSupabaseUser {
  uid: string;
  email: string;
  fullName: string;
}

export function getSupabaseConfig() {
  const url = (process.env['SUPABASE_URL'] || '').trim().replace(/\/$/, '');
  const publishableKey = (process.env['SUPABASE_PUBLISHABLE_KEY'] || '').trim();
  const secretKey = (process.env['SUPABASE_SECRET_KEY'] || '').trim();
  const jwksUrl = (
    process.env['SUPABASE_JWKS_URL'] ||
    (url ? `${url}/auth/v1/.well-known/jwks.json` : '')
  ).trim();

  return { url, publishableKey, secretKey, jwksUrl };
}

export function isSupabaseAuthEnabled(): boolean {
  const { url, jwksUrl, secretKey } = getSupabaseConfig();
  return Boolean(url && (jwksUrl || secretKey));
}

export function getPublicSupabaseConfig() {
  const { url, publishableKey } = getSupabaseConfig();
  return {
    enabled: Boolean(url && publishableKey),
    url,
    publishableKey,
  };
}

export function getSupabaseAdminClient(): SupabaseClient | null {
  const { url, secretKey } = getSupabaseConfig();
  if (!url || !secretKey) return null;

  const cacheKey = `${url}:${secretKey.slice(0, 16)}`;
  if (!cachedAdminClient || cachedAdminKey !== cacheKey) {
    cachedAdminClient = createClient(url, secretKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    cachedAdminKey = cacheKey;
  }
  return cachedAdminClient;
}

function getJwksResolver(jwksUrl: string) {
  if (!cachedJwksFn || cachedJwksUrl !== jwksUrl) {
    cachedJwksFn = createRemoteJWKSet(new URL(jwksUrl));
    cachedJwksUrl = jwksUrl;
  }
  return cachedJwksFn;
}

export function isLikelySupabaseIssuer(token: string): boolean {
  const { url } = getSupabaseConfig();
  if (!url) return false;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      iss?: string;
    };
    return typeof payload.iss === 'string' && payload.iss.startsWith(`${url}/auth/v1`);
  } catch {
    return false;
  }
}

export async function verifySupabaseAccessToken(token: string): Promise<VerifiedSupabaseUser> {
  const { url, jwksUrl } = getSupabaseConfig();
  if (!url) {
    throw new Error('Supabase Auth is not configured on the server.');
  }

  const expectedIssuer = `${url}/auth/v1`;

  if (jwksUrl) {
    try {
      const JWKS = getJwksResolver(jwksUrl);
      const { payload } = await jwtVerify(token, JWKS, {
        issuer: expectedIssuer,
      });

      const sub = typeof payload.sub === 'string' ? payload.sub : '';
      const email = typeof payload['email'] === 'string' ? payload['email'].toLowerCase().trim() : '';
      const meta = (payload['user_metadata'] || {}) as Record<string, unknown>;
      const fullName =
        typeof meta['full_name'] === 'string'
          ? meta['full_name']
          : typeof meta['name'] === 'string'
            ? meta['name']
            : email.split('@')[0] || 'User';

      if (!sub || !email) {
        throw new Error('Supabase token missing verified subject or email claim.');
      }

      return { uid: sub, email, fullName };
    } catch (jwksErr) {
      // Fall back to server-side Supabase Auth getUser when symmetric HS256 JWTs are used
      const admin = getSupabaseAdminClient();
      if (!admin) throw jwksErr;
      const { data, error } = await admin.auth.getUser(token);
      if (error || !data.user || !data.user.email) {
        throw jwksErr;
      }
      const meta = (data.user.user_metadata || {}) as Record<string, unknown>;
      return {
        uid: data.user.id,
        email: data.user.email.toLowerCase().trim(),
        fullName:
          typeof meta['full_name'] === 'string'
            ? meta['full_name']
            : data.user.email.split('@')[0] || 'User',
      };
    }
  }

  const admin = getSupabaseAdminClient();
  if (!admin) {
    throw new Error('Neither SUPABASE_JWKS_URL nor SUPABASE_SECRET_KEY is configured.');
  }
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user || !data.user.email) {
    throw new Error('Invalid Supabase session token.');
  }
  const meta = (data.user.user_metadata || {}) as Record<string, unknown>;
  return {
    uid: data.user.id,
    email: data.user.email.toLowerCase().trim(),
    fullName:
      typeof meta['full_name'] === 'string'
        ? meta['full_name']
        : data.user.email.split('@')[0] || 'User',
  };
}
