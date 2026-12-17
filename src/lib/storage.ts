import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getSupabaseAdminClient } from './supabase-admin.ts';
import { ensurePrivateUploadDir, resolvePrivateFilePath } from '../server/security.ts';

const DEFAULT_BUCKET = process.env['SUPABASE_STORAGE_BUCKET'] || 'school-private-files';

const MIME_TO_EXT: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const EXT_TO_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

let bucketEnsured = false;

export function getExtensionForMime(mimetype: string): string {
  return MIME_TO_EXT[mimetype] || '';
}

export function inferMimeFromPath(relPath: string): string {
  const ext = path.extname(relPath).toLowerCase();
  return EXT_TO_MIME[ext] || 'application/octet-stream';
}

export function isSupabaseStorageActive(): boolean {
  return getSupabaseAdminClient() !== null;
}

async function ensurePrivateBucket(): Promise<void> {
  if (bucketEnsured) return;
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;

  const { data: buckets, error: listErr } = await supabase.storage.listBuckets();
  if (!listErr && buckets?.some((b) => b.name === DEFAULT_BUCKET)) {
    bucketEnsured = true;
    return;
  }

  const { error: createErr } = await supabase.storage.createBucket(DEFAULT_BUCKET, {
    public: false,
    fileSizeLimit: 5 * 1024 * 1024,
    allowedMimeTypes: Object.keys(MIME_TO_EXT),
  });

  if (createErr && !createErr.message.toLowerCase().includes('already exists')) {
    throw new Error(`Supabase Storage bucket setup failed: ${createErr.message}`);
  }
  bucketEnsured = true;
}

function sanitizeRelativeStoragePath(relativePath: string): string | null {
  const cleaned = relativePath.replace(/^\/+/, '').replace(/\\/g, '/');
  if (!cleaned || cleaned.includes('..') || !/^[a-z0-9_]+\/[a-zA-Z0-9._-]+$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export async function storePrivateFile(params: {
  folder: 'admissions' | 'student_docs' | 'payment_proofs' | 'school_qr';
  prefix: string;
  buffer: Buffer;
  mimetype: string;
}): Promise<string> {
  const ext = getExtensionForMime(params.mimetype);
  if (!ext) {
    throw new Error('Unsupported file MIME type.');
  }
  const filename = `${params.prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
  const relPath = `${params.folder}/${filename}`;

  const supabase = getSupabaseAdminClient();
  if (supabase) {
    await ensurePrivateBucket();
    const { error } = await supabase.storage.from(DEFAULT_BUCKET).upload(relPath, params.buffer, {
      contentType: params.mimetype,
      upsert: true,
    });
    if (error) {
      throw new Error(`Supabase file upload failed: ${error.message}`);
    }
    return relPath;
  }

  const dir = ensurePrivateUploadDir(params.folder);
  const fullPath = path.join(dir, filename);
  await fs.promises.writeFile(fullPath, params.buffer);
  return relPath;
}

export async function readPrivateFile(
  relativePath: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const safePath = sanitizeRelativeStoragePath(relativePath);
  if (!safePath) return null;

  const localResolved = resolvePrivateFilePath(safePath);
  if (localResolved && fs.existsSync(localResolved)) {
    const buffer = await fs.promises.readFile(localResolved);
    return { buffer, contentType: inferMimeFromPath(safePath) };
  }

  const supabase = getSupabaseAdminClient();
  if (supabase) {
    const { data, error } = await supabase.storage.from(DEFAULT_BUCKET).download(safePath);
    if (!error && data) {
      const arrayBuf = await data.arrayBuffer();
      return {
        buffer: Buffer.from(arrayBuf),
        contentType: data.type || inferMimeFromPath(safePath),
      };
    }
  }

  return null;
}

export async function removePrivateFile(relativePath: string): Promise<void> {
  const safePath = sanitizeRelativeStoragePath(relativePath);
  if (!safePath) return;

  const localResolved = resolvePrivateFilePath(safePath);
  if (localResolved && fs.existsSync(localResolved)) {
    await fs.promises.unlink(localResolved).catch(() => {});
  }

  const supabase = getSupabaseAdminClient();
  if (supabase) {
    await supabase.storage.from(DEFAULT_BUCKET).remove([safePath]).catch(() => {});
  }
}
