interface ImageFingerprint {
  aHash: string;
  dHash: string;
  rgb16: Uint8Array;
  aspect: number;
}

// Clear metadata persisted by the retired document-review flow on existing clients.
if (typeof window !== 'undefined') {
  try {
    const legacyPrefix = 'komanavi_koma_verify_v2_';
    for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith(legacyPrefix)) window.localStorage.removeItem(key);
    }
  } catch {
    // Private browsing or storage restrictions must not block photo selection.
  }
}

const MAX_FINGERPRINT_CACHE = 60;
const FINGERPRINT_LOAD_TIMEOUT_MS = 5_000;
const FINGERPRINT_CACHE = new Map<string, ImageFingerprint>();

function setFingerprintCache(key: string, fp: ImageFingerprint): void {
  if (FINGERPRINT_CACHE.size >= MAX_FINGERPRINT_CACHE && !FINGERPRINT_CACHE.has(key)) {
    const oldest = FINGERPRINT_CACHE.keys().next().value;
    if (oldest !== undefined) FINGERPRINT_CACHE.delete(oldest);
  }
  FINGERPRINT_CACHE.set(key, fp);
}

async function computeImageFingerprint(imageUrl: string): Promise<ImageFingerprint | null> {
  if (typeof window === 'undefined' || !imageUrl) return null;
  const cached = FINGERPRINT_CACHE.get(imageUrl);
  if (cached) return cached;

  const isSupported =
    imageUrl.startsWith('data:image/') ||
    imageUrl.startsWith('blob:') ||
    /^https?:\/\//i.test(imageUrl);
  if (!isSupported) return null;

  return new Promise((resolve) => {
    let settled = false;
    const img = new Image();
    const finish = (fp: ImageFingerprint | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(fp);
    };
    const timer = setTimeout(() => finish(null), FINGERPRINT_LOAD_TIMEOUT_MS);

    if (/^https?:\/\//i.test(imageUrl)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      try {
        // 1) 9x8 grayscale for aHash + dHash
        const w = 9;
        const h = 8;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const { data } = ctx.getImageData(0, 0, w, h);
        canvas.width = 0;
        canvas.height = 0;
        const lum: number[] = [];
        for (let i = 0; i < data.length; i += 4) {
          lum.push(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
        }
        const grid8: number[] = [];
        for (let row = 0; row < 8; row++) {
          for (let col = 0; col < 8; col++) {
            grid8.push(lum[row * w + col]);
          }
        }
        const avg = grid8.reduce((s, v) => s + v, 0) / grid8.length;
        const aHash = grid8.map((v) => (v >= avg ? '1' : '0')).join('');

        let dHash = '';
        for (let row = 0; row < 8; row++) {
          for (let col = 0; col < 8; col++) {
            dHash += lum[row * w + col] > lum[row * w + col + 1] ? '1' : '0';
          }
        }

        // 2) 16x16 RGB thumbnail for exact/re-encoded pixel similarity (MAE)
        const c16 = document.createElement('canvas');
        c16.width = 16;
        c16.height = 16;
        const ctx16 = c16.getContext('2d');
        const rgb16 = new Uint8Array(16 * 16 * 3);
        if (ctx16) {
          ctx16.drawImage(img, 0, 0, 16, 16);
          const d16 = ctx16.getImageData(0, 0, 16, 16).data;
          for (let i = 0, j = 0; i < d16.length; i += 4, j += 3) {
            rgb16[j] = d16[i];
            rgb16[j + 1] = d16[i + 1];
            rgb16[j + 2] = d16[i + 2];
          }
        }
        c16.width = 0;
        c16.height = 0;

        const fp: ImageFingerprint = {
          aHash,
          dHash,
          rgb16,
          aspect: img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1,
        };
        setFingerprintCache(imageUrl, fp);
        finish(fp);
      } catch {
        finish(null);
      }
    };
    img.onerror = () => finish(null);
    img.src = imageUrl;
  });
}

function hammingDistance(a: string, b: string): number {
  if (a.length !== b.length) return 999;
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) dist += 1;
  }
  return dist;
}

function rgbMeanAbsoluteError(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length || a.length === 0) return 999;
  let total = 0;
  for (let i = 0; i < a.length; i++) {
    total += Math.abs(a[i] - b[i]);
  }
  return total / a.length;
}

/**
 * Checks whether a candidate photo is identical or visually indistinguishable
 * from any already-uploaded profile photo (exact URL, aHash/dHash, or 16x16 RGB MAE).
 */
export async function isDuplicateKomaPhoto(
  candidateUrl: string,
  existingUrls: Array<string | undefined | null>
): Promise<boolean> {
  const validExisting = existingUrls.filter((u): u is string => Boolean(u));
  if (validExisting.length === 0) return false;
  if (validExisting.some((u) => u === candidateUrl)) return true;

  const candFp = await computeImageFingerprint(candidateUrl);
  if (!candFp) return false;

  for (const prevUrl of validExisting) {
    const prevFp = await computeImageFingerprint(prevUrl);
    if (!prevFp) continue;
    const dDist = hammingDistance(candFp.dHash, prevFp.dHash);
    const aDist = hammingDistance(candFp.aHash, prevFp.aHash);
    const rgbMae = rgbMeanAbsoluteError(candFp.rgb16, prevFp.rgb16);
    const sameAspect = Math.abs(candFp.aspect - prevFp.aspect) < 0.12;
    if (
      rgbMae <= 12 ||
      (dDist <= 10 && aDist <= 10) ||
      (sameAspect && (dDist <= 12 || aDist <= 8 || rgbMae <= 18))
    ) {
      return true;
    }
  }
  return false;
}

