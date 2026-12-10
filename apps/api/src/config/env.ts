import { csv, loadEnv, nodeEnv, z } from '@greenscape/config';

export const EnvSchema = z.object({
  NODE_ENV: nodeEnv,
  API_PORT: z.coerce.number().int().default(4000),
  API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),
  DATABASE_URL: z.string().startsWith('postgres'),
  MONGODB_URL: z.string().startsWith('mongodb'),
  MONGODB_DB: z.string().default('greenscape'),
  REDIS_URL: z.string().startsWith('redis'),
  SUPABASE_URL: z.string().url(),
  SUPABASE_SECRET_KEY: z.string().min(20),
  WEB_URL: z.string().url().default('http://localhost:3000'),
  ADMIN_URL: z.string().url().default('http://localhost:3001'),
  EMPLOYEE_URL: z.string().url().default('http://localhost:3002'),
  // Mail: unset SMTP_URL logs messages instead of sending (dev without Mailpit).
  SMTP_URL: z.string().optional().or(z.literal('').transform(() => undefined)),
  MAIL_FROM: z.string().default('Greenscape Palawan <no-reply@greenscapelandscapingph.com>'),
  QUOTE_NOTIFY_TO: csv,
  // Shared with the web app: lets the API trigger revalidation and read drafts for preview (server-to-server only).
  REVALIDATE_SECRET: z.string().min(16).optional().or(z.literal('').transform(() => undefined)),
  PREVIEW_SECRET: z.string().min(16).optional().or(z.literal('').transform(() => undefined)),
  // Server-only secret the website and admin servers send with the visitor's address (x-client-ip) so rate limits
  // count visitors, not our own servers. Also keys the hashed rate-limit/log identifiers. Same value in all three apps.
  INTERNAL_API_KEY: z.string().min(32).optional().or(z.literal('').transform(() => undefined)),
  // Payments (Phase 8). Live keys are refused unless PAYMENTS_LIVE_APPROVED=true (never set in this repository).
  PAYMENT_PROVIDER: z.enum(['mock', 'stripe_test']).default('mock'),
  STRIPE_SECRET_KEY: z.string().optional().or(z.literal('').transform(() => undefined)),
  STRIPE_WEBHOOK_SECRET: z.string().optional().or(z.literal('').transform(() => undefined)),
  PAYMENTS_LIVE_APPROVED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  MOCK_PAYMENT_SECRET: z.string().min(16).optional().or(z.literal('').transform(() => undefined)),
  RESERVATION_MINUTES: z.coerce.number().int().min(5).max(24 * 60).default(30),
  ORDER_NOTIFY_TO: csv,
  // Web Push (VAPID). Unset = push is off; the inbox and live stream still work. Generate a pair with `pnpm vapid:keys`.
  VAPID_PUBLIC_KEY: z.string().min(40).optional().or(z.literal('').transform(() => undefined)),
  VAPID_PRIVATE_KEY: z.string().min(20).optional().or(z.literal('').transform(() => undefined)),
  VAPID_SUBJECT: z.string().default('mailto:greenscapepalawan@gmail.com'),
  FORM_RATE_LIMIT_PER_HOUR: z.coerce.number().int().positive().default(10),
  CACHE_PREFIX: z.string().default('gs:dev'),
  CORS_ORIGINS: csv,
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(300),
  // Optional hardening: staff permissions need a multi-factor (aal2) session. Off by default: the business chose
  // password sign-in without authenticator apps (password policy, throttling, audit and suspension still apply).
  REQUIRE_STAFF_MFA: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  SENTRY_DSN: z.string().url().optional().or(z.literal('').transform(() => undefined)),
  APP_VERSION: z.string().default('0.1.0'),
  // AI assistant providers. Keys live here only (never in settings, the admin or the browser). Without a key the
  // provider shows as "not configured"; the offline "mock" provider needs none (local development and tests).
  ANTHROPIC_API_KEY: z.string().min(20).optional().or(z.literal('').transform(() => undefined)),
  OPENAI_COMPAT_BASE_URL: z.string().url().optional().or(z.literal('').transform(() => undefined)),
  OPENAI_COMPAT_API_KEY: z.string().min(8).optional().or(z.literal('').transform(() => undefined)),
  // Coolify monitoring (Developer → Infrastructure). Server-side only; unset = the page says it is not configured.
  // Use a dedicated token with `read` (add `read:sensitive` only for logs), never write or deploy.
  COOLIFY_BASE_URL: z.string().url().optional().or(z.literal('').transform(() => undefined)),
  COOLIFY_API_TOKEN: z.string().min(8).optional().or(z.literal('').transform(() => undefined)),
  COOLIFY_POLL_INTERVAL_SECONDS: z.coerce.number().int().min(10).max(3600).default(30),
  // Model the assistant uses. Optional with an Anthropic key; required for an OpenAI-compatible service.
  ASSISTANT_MODEL: z.string().max(80).regex(/^[\w.:/-]+$/).optional().or(z.literal('').transform(() => undefined)),
  API_DOCS: z.enum(['true', 'false']).optional(),
});
export type Env = z.infer<typeof EnvSchema>;

// Half a VAPID pair would silently switch push off: refuse to start instead.
const Checked = EnvSchema.refine((e) => !e.VAPID_PUBLIC_KEY === !e.VAPID_PRIVATE_KEY, { message: 'Set both VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY, or neither', path: ['VAPID_PRIVATE_KEY'] });
export const readEnv = (source?: Record<string, string | undefined>) => loadEnv(Checked, source);
