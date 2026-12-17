import type { R2ObjectLike } from './types.ts';

export function detectImageMime(bytes: Uint8Array): string | null {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v, i) => bytes[i] === v)) return 'image/png';
  if (bytes.length >= 16 && ascii(4, 8) === 'ftyp') {
    const brands = new Set(['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heif', 'heis']);
    if (brands.has(ascii(8, 12).toLowerCase())) return 'image/heic';
    for (let i = 16; i + 4 <= Math.min(bytes.length, 64); i += 4) {
      if (brands.has(ascii(i, i + 4).toLowerCase())) return 'image/heic';
    }
  }
  return null;
}

export type ReadValidatedObjectResult =
  | { ok: true; bytes: Uint8Array }
  | { ok: false };

/**
 * Reads an R2 object body ONCE (bounded strictly by `declaredBytes` <= `cap`),
 * verifies metadata, exact byte size, and image magic bytes, and returns the
 * single reusable byte buffer so callers (e.g. `/media/confirm` NSFW scan)
 * never disturb or re-read a `ReadableStream`.
 */
export async function readAndValidateUploadedObject(
  object: R2ObjectLike | null,
  declaredMime: string | null | undefined,
  declaredBytes: number | null | undefined,
  cap: number
): Promise<ReadValidatedObjectResult> {
  if (!object?.body) return { ok: false };
  const reject = async (): Promise<ReadValidatedObjectResult> => {
    if (object.body instanceof ReadableStream) {
      await object.body.cancel().catch(() => {});
    }
    return { ok: false };
  };
  if (
    !declaredMime ||
    !declaredBytes ||
    !Number.isSafeInteger(declaredBytes) ||
    declaredBytes <= 0 ||
    !Number.isSafeInteger(object.size) ||
    object.size !== declaredBytes ||
    object.size! > cap ||
    object.httpMetadata?.contentType?.split(';')[0].trim().toLowerCase() !== declaredMime
  ) {
    return reject();
  }

  let bytes: Uint8Array;
  if (object.body instanceof ReadableStream) {
    const reader = object.body.getReader();
    const out = new Uint8Array(declaredBytes);
    let offset = 0;
    let overflowed = false;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        if (offset + value.byteLength > declaredBytes) {
          overflowed = true;
          break;
        }
        out.set(value, offset);
        offset += value.byteLength;
      }
    } finally {
      if (overflowed) {
        await reader.cancel().catch(() => {});
      }
      reader.releaseLock();
    }
    if (overflowed || offset !== declaredBytes) {
      return { ok: false };
    }
    bytes = out;
  } else {
    bytes = object.body instanceof Uint8Array ? object.body : new Uint8Array(object.body);
    if (bytes.byteLength !== declaredBytes) {
      return { ok: false };
    }
  }

  if (detectImageMime(bytes.subarray(0, 64)) !== declaredMime) {
    return { ok: false };
  }
  return { ok: true, bytes };
}

export async function validateUploadedObject(object: R2ObjectLike | null, declaredMime: string | null | undefined,
  declaredBytes: number | null | undefined, cap: number): Promise<boolean> {
  if (!object?.body) return false;
  const reject = async () => {
    if (object.body instanceof ReadableStream) await object.body.cancel();
    return false;
  };
  if (!declaredMime || !declaredBytes || !Number.isSafeInteger(object.size) || object.size !== declaredBytes ||
    object.size! > cap || object.httpMetadata?.contentType?.split(';')[0].trim().toLowerCase() !== declaredMime) return reject();
  let prefix: Uint8Array;
  if (object.body instanceof ReadableStream) {
    const reader = object.body.getReader();
    const head = new Uint8Array(Math.min(64, declaredBytes));
    let offset = 0;
    try {
      while (offset < head.length) {
        const { done, value } = await reader.read();
        if (done) break;
        const count = Math.min(value.byteLength, head.length - offset);
        head.set(value.subarray(0, count), offset); offset += count;
      }
    } finally { await reader.cancel(); reader.releaseLock(); }
    prefix = head.subarray(0, offset);
  } else {
    const bytes = object.body instanceof Uint8Array ? object.body : new Uint8Array(object.body);
    if (bytes.byteLength !== declaredBytes) return false;
    prefix = bytes.subarray(0, 64);
  }
  return detectImageMime(prefix) === declaredMime;
}
