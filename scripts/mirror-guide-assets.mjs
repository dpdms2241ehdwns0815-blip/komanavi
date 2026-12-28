#!/usr/bin/env node
/**
 * Idempotent Official Guide media mirror pipeline.
 * Downloads external heroImage (55) and useInGuide (109) images from
 * src/data/universityGuideVisuals.json, converts them to WebP (960px + 480px thumb)
 * using ffmpeg, uploads them to Supabase Storage public bucket `guide-assets/`,
 * preserves the original page URL in `sourceUrl`, and updates:
 *   - src/data/guideVisuals/<univId>.json (shards)
 *   - src/data/universityGuideVisuals.json (canonical aggregate)
 *
 * Usage:
 *   node scripts/mirror-guide-assets.mjs --dry-run
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/mirror-guide-assets.mjs --apply
 *
 * Environment variables required for --apply:
 *   - SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL)
 *   - SUPABASE_SERVICE_ROLE_KEY
 * Optional:
 *   - GUIDE_ASSETS_BUCKET (default: 'guide-assets')
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const VISUALS_JSON_PATH = resolve(process.cwd(), 'src/data/universityGuideVisuals.json');
const SHARD_DIR = resolve(process.cwd(), 'src/data/guideVisuals');
const BUCKET = process.env.GUIDE_ASSETS_BUCKET || 'guide-assets';
const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const USER_AGENT = 'KomaNaviGuideMirror/1.0 (https://komanavi.app)';

function parseArgs(argv) {
  const apply = argv.includes('--apply');
  const dryRun = argv.includes('--dry-run') || !apply;
  return { apply, dryRun };
}

function hasFfmpeg() {
  const res = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  return res.status === 0;
}

function buildStorageKey(uniId, role, sourceUrl) {
  const hash = createHash('sha256').update(sourceUrl).digest('hex').slice(0, 12);
  return {
    main: `${uniId}/${role}-${hash}-960.webp`,
    thumb: `${uniId}/${role}-${hash}-480.webp`,
  };
}

function convertToWebp(inputPath, outputPath, width) {
  const res = spawnSync(
    'ffmpeg',
    ['-y', '-i', inputPath, '-vf', `scale='min(${width},iw)':-1`, '-q:v', '80', outputPath],
    { stdio: 'pipe' }
  );
  if (res.status !== 0 || !existsSync(outputPath)) {
    throw new Error(`ffmpeg conversion failed for ${outputPath}: ${res.stderr?.toString('utf8').slice(0, 200)}`);
  }
}

async function storageObjectExists(objectPath) {
  const url = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${objectPath}`;
  const res = await fetch(url, { method: 'HEAD' });
  return res.ok;
}

async function uploadToStorage(objectPath, buffer) {
  const url = `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${objectPath}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${SERVICE_KEY}`,
      apikey: SERVICE_KEY,
      'Content-Type': 'image/webp',
      'x-upsert': 'true',
      'Cache-Control': '31536000',
    },
    body: buffer,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Upload failed (${res.status}) for ${objectPath}: ${text.slice(0, 200)}`);
  }
  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${objectPath}`;
}

async function main() {
  const { apply, dryRun } = parseArgs(process.argv.slice(2));
  const visuals = JSON.parse(readFileSync(VISUALS_JSON_PATH, 'utf8'));
  const targets = [];

  for (const [uniId, entry] of Object.entries(visuals)) {
    if (entry.heroImage?.url) {
      targets.push({ uniId, role: 'hero', asset: entry.heroImage });
    }
    for (const [idx, photo] of (entry.photos ?? []).entries()) {
      if (!photo.useInGuide || !photo.url) continue;
      targets.push({ uniId, role: `guide-${idx}`, asset: photo });
    }
  }

  const externalTargets = targets.filter((t) => {
    const prefix = SUPABASE_URL ? `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/` : '';
    return !prefix || !t.asset.url.startsWith(prefix);
  });

  console.log(`Mode: ${dryRun ? 'DRY-RUN' : 'APPLY'}`);
  console.log(`Bucket: ${BUCKET}`);
  console.log(`Targets total: ${targets.length} (external to mirror: ${externalTargets.length})`);
  console.log(`ffmpeg available: ${hasFfmpeg()}`);

  if (dryRun) {
    for (const sample of externalTargets.slice(0, 5)) {
      const keys = buildStorageKey(sample.uniId, sample.role, sample.asset.sourceUrl || sample.asset.url);
      console.log(`  [plan] ${sample.uniId}/${sample.role} -> ${keys.main}, ${keys.thumb}`);
    }
    console.log('Dry-run complete. No uploads or JSON writes performed.');
    return;
  }

  if (!SUPABASE_URL || !SERVICE_KEY) {
    throw new Error('Missing SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY for --apply.');
  }
  if (!hasFfmpeg()) {
    throw new Error('ffmpeg is required for WebP conversion during --apply.');
  }

  const workDir = join(tmpdir(), `komanavi-guide-mirror-${Date.now()}`);
  mkdirSync(workDir, { recursive: true });
  let uploaded = 0;
  let skipped = 0;

  try {
    for (const target of externalTargets) {
      const keys = buildStorageKey(target.uniId, target.role, target.asset.sourceUrl || target.asset.url);
      const mainExists = await storageObjectExists(keys.main);
      const thumbExists = await storageObjectExists(keys.thumb);
      const mainPublicUrl = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${keys.main}`;
      const thumbPublicUrl = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${keys.thumb}`;

      if (!mainExists || !thumbExists) {
        const res = await fetch(target.asset.url, { headers: { 'User-Agent': USER_AGENT } });
        if (!res.ok) throw new Error(`Download failed (${res.status}) for ${target.asset.url}`);
        const rawPath = join(workDir, `${target.uniId}-${target.role}.bin`);
        const mainPath = join(workDir, `${target.uniId}-${target.role}-960.webp`);
        const thumbPath = join(workDir, `${target.uniId}-${target.role}-480.webp`);
        writeFileSync(rawPath, Buffer.from(await res.arrayBuffer()));
        if (!mainExists) {
          convertToWebp(rawPath, mainPath, 960);
          await uploadToStorage(keys.main, readFileSync(mainPath));
        }
        if (!thumbExists) {
          convertToWebp(rawPath, thumbPath, 480);
          await uploadToStorage(keys.thumb, readFileSync(thumbPath));
        }
        uploaded++;
      } else {
        skipped++;
      }

      target.asset.url = mainPublicUrl;
      target.asset.thumbUrl = thumbPublicUrl;
      target.asset.fetchedAt = new Date().toISOString().slice(0, 10);
    }

    writeFileSync(VISUALS_JSON_PATH, JSON.stringify(visuals, null, 2) + '\n', 'utf8');
    mkdirSync(SHARD_DIR, { recursive: true });
    for (const [uniId, entry] of Object.entries(visuals)) {
      writeFileSync(join(SHARD_DIR, `${uniId}.json`), JSON.stringify(entry, null, 2) + '\n', 'utf8');
    }
    console.log(`Mirror complete. Uploaded: ${uploaded}, Skipped (already mirrored): ${skipped}`);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
