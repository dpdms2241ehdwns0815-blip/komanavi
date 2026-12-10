import fs from 'node:fs';
import path from 'node:path';

export const BUILD_PROFILES = Object.freeze({
  qa: Object.freeze({ file: '.env.development', projectId: 'bfiwwfvzzgszeiimvnis' }),
  release: Object.freeze({ file: '.env.production', projectId: 'omyigmzxoorbbqhhqlpp' }),
});

const SUPABASE_KEYS = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
];

export function parseEnvText(contents) {
  const values = new Map();
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, '').trim();
    }
    values.set(match[1], value);
  }
  return values;
}

function projectIdFromUrl(value) {
  try {
    const hostname = new URL(value).hostname.toLowerCase();
    const match = hostname.match(/^([a-z0-9]+)\.supabase\.co$/);
    return match?.[1] ?? '';
  } catch {
    return '';
  }
}

function readEnvFile(root, file) {
  const absolute = path.join(root, file);
  if (!fs.existsSync(absolute)) throw new Error(`Required build environment file is missing: ${file}`);
  return parseEnvText(fs.readFileSync(absolute, 'utf8'));
}

export function validateBuildEnvironment(mode, { root = process.cwd(), envFileValues } = {}) {
  const profile = BUILD_PROFILES[mode];
  if (!profile) throw new Error('Build mode must be qa or release.');
  const values = envFileValues ?? readEnvFile(root, profile.file);
  const local = readEnvFile(root, '.env.local');
  const collisions = SUPABASE_KEYS.filter((key) => local.has(key));
  if (collisions.length) throw new Error(`Remove these Supabase settings from .env.local before building: ${collisions.join(', ')}`);

  for (const key of SUPABASE_KEYS) {
    if (!values.get(key)?.trim()) throw new Error(`${profile.file} is missing required setting ${key}.`);
  }
  for (const key of ['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_URL']) {
    if (projectIdFromUrl(values.get(key)) !== profile.projectId) {
      throw new Error(`${profile.file} ${key} does not target the configured ${mode} Supabase project.`);
    }
  }

  const publicBypass = values.get('NEXT_PUBLIC_ALLOW_NON_AC_JP');
  const serverBypass = values.get('ALLOW_NON_AC_JP');
  const demoSeed = values.get('NEXT_PUBLIC_ENABLE_DEMO_SEED');
  if (mode === 'qa' && serverBypass !== 'true') {
    throw new Error(`${profile.file} must enable server-only ALLOW_NON_AC_JP=true for QA.`);
  }
  if (mode === 'release' && serverBypass === 'true') {
    throw new Error(`${profile.file} must keep server-only ALLOW_NON_AC_JP disabled for Release.`);
  }
  if (publicBypass === 'true') {
    throw new Error(`${profile.file} must not enable the client-side non-.ac.jp bypass.`);
  }
  if (mode === 'release' && demoSeed === 'true') {
    throw new Error(`${profile.file} must not enable demo seed data for Release.`);
  }
  return { profile, values };
}

export function makeBuildEnvironment(mode, { root = process.cwd(), baseEnv = process.env, command = 'build', demoSeed = false } = {}) {
  const { profile, values } = validateBuildEnvironment(mode, { root });
  const env = { ...baseEnv };
  for (const [key, value] of values) env[key] = value;

  // Override .env.production fallback and keep service credentials out of the Next process.
  env.SUPABASE_URL = values.get('SUPABASE_URL');
  env.SUPABASE_SERVICE_ROLE_KEY = '';
  env.INTERNAL_CRON_SECRET = '';
  env.OTP_PEPPER = '';
  env.NEXT_PUBLIC_QA_ALLOWLIST_EMAILS = '';
  env.QA_ALLOWLIST_EMAILS = '';
  for (const key of Object.keys(env)) {
    if (!key.startsWith('NEXT_PUBLIC_') && /(?:SERVICE_ROLE|SECRET|PASSWORD|PRIVATE_KEY|ACCESS_KEY|DATABASE_URL|PEPPER|GEMINI_API_KEY|KEYSTORE)/i.test(key)) {
      env[key] = '';
    }
  }

  env.NODE_ENV = command === 'dev' ? 'development' : 'production';
  env.NEXT_PUBLIC_ENABLE_DEMO_SEED = command === 'build'
    ? (mode === 'qa' ? 'true' : 'false')
    : (demoSeed ? 'true' : (values.get('NEXT_PUBLIC_ENABLE_DEMO_SEED') ?? 'false'));
  env.NEXT_PUBLIC_ALLOW_NON_AC_JP = 'false';
  env.ALLOW_NON_AC_JP = mode === 'qa' ? 'true' : 'false';
  env.NEXT_PUBLIC_DISABLE_ADMIN = mode === 'release' ? 'true' : (values.get('NEXT_PUBLIC_DISABLE_ADMIN') ?? 'false');
  env.KOMANAVI_BUILD_PROFILE = mode;
  return { env, projectId: profile.projectId, envFile: profile.file };
}
