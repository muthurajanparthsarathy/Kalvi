import { z } from 'zod';

const bool = z
  .string()
  .optional()
  .transform((v) => v === '1' || v?.toLowerCase() === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CLIENT_ORIGIN: z.string().url().default('http://localhost:3000'),

  DATABASE_URL: z.string().min(1),
  DIRECT_URL: z.string().min(1).optional(),

  BETTER_AUTH_SECRET: z.string().min(16, 'BETTER_AUTH_SECRET must be at least 16 characters'),
  BETTER_AUTH_URL: z.string().url().default('http://localhost:3000'),
  AUTH_SIGNIN_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(5),

  SUPABASE_URL: z.string().optional().default(''),
  SUPABASE_SECRET_KEY: z.string().optional().default(''),
  SUPABASE_BUCKET: z.string().optional().default('kalvi-private'),
  /** auto = Supabase when configured, else local disk. 'local' forces local disk (e.g. a network that blocks supabase.co). */
  STORAGE_DRIVER: z.enum(['auto', 'local', 'supabase']).optional().default('auto'),
  /** LibreOffice, for showing PowerPoint files in the LMS. Empty: looked for in the usual places. */
  LIBREOFFICE_PATH: z.string().optional().default(''),
  /** Piston, which runs students' programs for the LMS (a Docker container). */
  PISTON_URL: z.string().url().optional().default('http://localhost:2000'),
  /**
   * Who runs programs: piston — Piston only; local — this machine's own Python and Node (no sandbox: a development
   * machine only); auto (default) — Piston, and outside production, this machine's Python / Node while Piston is down.
   */
  CODE_RUNNER: z.enum(['auto', 'piston', 'local']).optional().default('auto'),

  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  MAIL_FROM: z.string().optional().default('Kalvi <no-reply@kalvi.local>'),

  // Resend (preferred email backend). RESENDMAIL_API_KEY is accepted as an alias.
  RESEND_API_KEY: z.string().optional().default(''),
  RESENDMAIL_API_KEY: z.string().optional().default(''),
  RESEND_FROM_EMAIL: z.string().optional().default(''),
  /** Outside production, only these addresses / @domains get real email (comma-separated). */
  MAIL_DEV_ALLOWLIST: z.string().optional().default(''),
  /** Deliver to every recipient even outside production (skips MAIL_DEV_ALLOWLIST). */
  MAIL_SEND_ALL: bool,
  /** Testing only: new accounts get this password (sent in the invite email) instead of a set-password link. Ignored in production. */
  DEFAULT_PASSWORD: z.string().optional().default(''),

  DEMO_NOW: z.string().optional().default(''),
  APP_TIMEZONE_DEFAULT: z.string().default('Asia/Kolkata'),

  ENABLE_PERSONA_SWITCHER: bool,

  // ── Animation studio (src/animation) — all adjustable without code changes ──
  /** FFmpeg / FFprobe binaries. Empty: `ffmpeg` / `ffprobe` on the PATH. */
  FFMPEG_PATH: z.string().optional().default(''),
  FFPROBE_PATH: z.string().optional().default(''),
  /** Export height in pixels (16:9 → 1280×720 at 720). Width follows the project's aspect ratio. */
  ANIMATION_EXPORT_HEIGHT: z.coerce.number().int().min(240).max(1080).default(720),
  ANIMATION_FPS: z.coerce.number().int().min(10).max(30).default(24),
  /** Longest video a project may be. */
  ANIMATION_MAX_SECONDS: z.coerce.number().int().min(10).max(1200).default(300),
  /** Exports rendered at the same time on this server. */
  ANIMATION_RENDER_CONCURRENCY: z.coerce.number().int().min(0).max(4).default(1),
  /** A render taking longer than this is stopped and marked failed. */
  ANIMATION_RENDER_TIMEOUT_SEC: z.coerce.number().int().min(30).max(7200).default(1200),
  /** Heap limit of the render worker process (MB); FFmpeg runs on its own beside it. */
  ANIMATION_RENDER_MAX_MEMORY_MB: z.coerce.number().int().min(256).max(8192).default(1024),
  /** FFmpeg threads for one export, and its x264 speed / quality trade-off. */
  ANIMATION_FFMPEG_THREADS: z.coerce.number().int().min(1).max(16).default(2),
  ANIMATION_X264_PRESET: z.enum(['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium']).default('veryfast'),
  ANIMATION_X264_CRF: z.coerce.number().int().min(16).max(32).default(23),
  /** Exports one college may have waiting or running at once. */
  ANIMATION_MAX_QUEUED_PER_COLLEGE: z.coerce.number().int().min(1).max(50).default(3),
  /** Export requests per person per hour. */
  ANIMATION_EXPORTS_PER_HOUR: z.coerce.number().int().min(1).max(500).default(20),
  /** Largest finished video kept (MB). */
  ANIMATION_MAX_OUTPUT_MB: z.coerce.number().int().min(5).max(2048).default(200),
  /** Largest picture / audio upload for a project (MB). */
  ANIMATION_MAX_ASSET_MB: z.coerce.number().int().min(1).max(100).default(20),
  /** Where renders keep their temporary files (assets, output) — cleaned after each run and swept hourly. */
  ANIMATION_TEMP_DIR: z.string().optional().default(''),
  /** Optional local LLM for storyboard help: off (default) | ollama. Only used after the resource check passes. */
  ANIMATION_LLM_PROVIDER: z.enum(['off', 'ollama']).default('off'),
  ANIMATION_LLM_URL: z.string().url().optional().default('http://127.0.0.1:11434'),
  ANIMATION_LLM_MODEL: z.string().optional().default(''),
  /**
   * The LLM adapter refuses to run unless this much RAM is free (MB) and no export is rendering. 0: no check — the model
   * runs on another machine (ANIMATION_LLM_URL elsewhere), so this server's free memory isn't the model's.
   */
  ANIMATION_LLM_MIN_FREE_MB: z.coerce.number().int().refine((n) => n === 0 || n >= 256, 'Use 0 (no check) or at least 256').default(4096),
  /** How long Ollama keeps the model in RAM after a request — then it is unloaded and the memory is free again. */
  ANIMATION_LLM_KEEP_ALIVE: z.string().regex(/^\d+[smh]$/).default('2m'),
  /** CPU threads the model may use (unset: Ollama decides). Leave cores for the LMS, e.g. 4 of 8. */
  ANIMATION_LLM_THREADS: z.coerce.number().int().min(1).max(64).optional(),
  ANIMATION_LLM_TIMEOUT_SEC: z.coerce.number().int().min(10).max(600).default(110),
  /** "Follow my description" writes a whole scene plan — longer on a CPU server (it runs as a background job). */
  ANIMATION_LLM_PLAN_TIMEOUT_SEC: z.coerce.number().int().min(30).max(1200).default(300),
  /** Don't run the model while a video export renders (both are CPU-heavy). 0 / false: allow. */
  ANIMATION_LLM_PAUSE_WHILE_RENDERING: z.string().optional().transform((v) => v !== '0' && v?.toLowerCase() !== 'false'),
  /** Optional self-hosted text-to-speech (Piper): the binary and a folder of .onnx voices. Empty: off. */
  PIPER_PATH: z.string().optional().default(''),
  PIPER_VOICES_DIR: z.string().optional().default(''),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Never print values — only which keys are missing or malformed.
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  console.error(`Invalid server environment:\n${issues}`);
  process.exit(1);
}

const raw = parsed.data;

export const env = {
  ...raw,
  isProd: raw.NODE_ENV === 'production',
  /** Persona switcher is a dev tool and is hard-disabled in production. */
  personaSwitcher: raw.ENABLE_PERSONA_SWITCHER && raw.NODE_ENV !== 'production',
  /** Links in emails point at the web app (which proxies /api to this server). */
  appUrl: raw.CLIENT_ORIGIN.replace(/\/$/, ''),
  resendKey: raw.RESEND_API_KEY || raw.RESENDMAIL_API_KEY,
  mailFrom: raw.RESEND_FROM_EMAIL || raw.MAIL_FROM,
  /** resend → smtp → console */
  mailMode: (raw.RESEND_API_KEY || raw.RESENDMAIL_API_KEY ? 'resend' : raw.SMTP_HOST ? 'smtp' : 'console') as 'resend' | 'smtp' | 'console',
  mailDevMode: !(raw.RESEND_API_KEY || raw.RESENDMAIL_API_KEY || raw.SMTP_HOST),
  /** Testing convenience — never active in production. */
  defaultPassword: raw.NODE_ENV === 'production' ? '' : raw.DEFAULT_PASSWORD,
  mailAllowlist: raw.MAIL_DEV_ALLOWLIST.split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  storageMode: raw.STORAGE_DRIVER === 'local' || (raw.STORAGE_DRIVER === 'auto' && !(raw.SUPABASE_URL && raw.SUPABASE_SECRET_KEY)) ? ('local' as const) : ('supabase' as const),
};
export type Env = typeof env;
