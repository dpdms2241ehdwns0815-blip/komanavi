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
