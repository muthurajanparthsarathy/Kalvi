import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, normalize, resolve } from 'node:path';
import { StorageClient } from '@supabase/storage-js';
import { env } from '../config/env.js';
import { clock } from '../lib/clock.js';
import { sign, verifySignature } from '../lib/crypto.js';
import { logger } from '../lib/logger.js';

/**
 * Storage interface. All objects are private; clients only ever receive
 * short-lived signed URLs. Keys are always tenant-prefixed by callers:
 *   colleges/<collegeId>/resumes/<uuid>.pdf
 */
export interface Storage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** A file already on this server's disk (a big upload). */
  putFile(key: string, path: string, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  signedUrl(key: string, expiresInSeconds?: number, downloadName?: string): Promise<string>;
  remove(key: string): Promise<void>;
}

class SupabaseStorage implements Storage {
  private client = new StorageClient(`${env.SUPABASE_URL.replace(/\/$/, '')}/storage/v1`, {
    apikey: env.SUPABASE_SECRET_KEY,
    Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
  });
  private bucket = env.SUPABASE_BUCKET;
  private ready: Promise<void> | null = null;

  private ensureBucket(): Promise<void> {
    this.ready ??= (async () => {
      const { data } = await this.client.getBucket(this.bucket);
      if (!data) {
        const { error } = await this.client.createBucket(this.bucket, { public: false, fileSizeLimit: 10 * 1024 * 1024 });
        if (error && !/already exists/i.test(error.message)) throw error;
        logger.info({ bucket: this.bucket }, 'created private storage bucket');
      }
    })().catch((err) => {
      this.ready = null;
      throw err;
    });
    return this.ready;
  }

  async put(key: string, body: Buffer, contentType: string) {
    await this.ensureBucket();
    const { error } = await this.client.from(this.bucket).upload(key, body, { contentType, upsert: true });
    if (error) throw error;
  }
  async putFile(key: string, path: string, contentType: string) {
    await this.put(key, await readFile(path), contentType);
  }
  async get(key: string) {
    await this.ensureBucket();
    const { data, error } = await this.client.from(this.bucket).download(key);
    if (error || !data) throw error ?? new Error('Not found');
    return Buffer.from(await data.arrayBuffer());
  }
  async signedUrl(key: string, expiresIn = 300, downloadName?: string) {
    await this.ensureBucket();
    const { data, error } = await this.client.from(this.bucket).createSignedUrl(key, expiresIn, downloadName ? { download: downloadName } : undefined);
    if (error || !data) throw error ?? new Error('Could not sign URL');
    return data.signedUrl;
  }
  async remove(key: string) {
    await this.ensureBucket();
    await this.client.from(this.bucket).remove([key]);
  }
}

/** Dev fallback when Supabase isn't configured: private files on disk, HMAC-signed URLs. */
class LocalStorage implements Storage {
  readonly root = resolve(process.cwd(), 'uploads');
  private path(key: string) {
    const p = normalize(join(this.root, key));
    if (!p.startsWith(this.root)) throw new Error('Invalid key');
    return p;
  }
  async put(key: string, body: Buffer) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body);
  }
  async putFile(key: string, path: string) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await copyFile(path, p);
  }
  async get(key: string) {
    return readFile(this.path(key));
  }
  async signedUrl(key: string, expiresIn = 300, downloadName?: string) {
    const exp = Math.floor(Date.now() / 1000) + expiresIn;
    const payload = `${key}|${exp}`;
    const q = new URLSearchParams({ key, exp: String(exp), sig: sign(payload), ...(downloadName ? { name: downloadName } : {}) });
    return `/api/files?${q.toString()}`;
  }
  async remove(key: string) {
    await rm(this.path(key), { force: true });
  }
  verify(key: string, exp: string, sig: string): boolean {
    return Number(exp) * 1000 > Date.now() && verifySignature(`${key}|${exp}`, sig);
  }
}

export const localStorage = new LocalStorage();
export const storage: Storage = env.storageMode === 'supabase' ? new SupabaseStorage() : localStorage;

export function tenantKey(collegeId: string, folder: 'resumes' | 'logos' | 'imports' | 'placement' | 'hall' | 'lms', fileName: string): string {
  const safe = fileName.replace(/[^A-Za-z0-9._-]/g, '_').slice(-80);
  return `colleges/${collegeId}/${folder}/${clock.nowMs()}-${Math.random().toString(36).slice(2, 8)}-${safe}`;
}
