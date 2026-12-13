/**
 * Pure Web Crypto AWS SigV4 Signer for Cloudflare R2 S3 API:
 * - Presigned PUT URL (60s expiry, strictly binding `content-length` and `content-type`)
 * - Batch `DeleteObjects` helper (up to 1,000 keys per batch)
 */

const textEncoder = new TextEncoder();

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? textEncoder.encode(data) : data;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const hash = await crypto.subtle.digest('SHA-256', copy.buffer);
  return toHex(hash);
}

async function hmacSha256(key: Uint8Array, data: string): Promise<Uint8Array> {
  const keyCopy = new Uint8Array(key.byteLength);
  keyCopy.set(key);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyCopy.buffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const dataBytes = textEncoder.encode(data);
  const dataCopy = new Uint8Array(dataBytes.byteLength);
  dataCopy.set(dataBytes);
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, dataCopy.buffer);
  return new Uint8Array(sig);
}

async function deriveSigningKey(
  secretAccessKey: string,
  dateStamp: string,
  region = 'auto',
  service = 's3'
): Promise<Uint8Array> {
  const kDate = await hmacSha256(textEncoder.encode(`AWS4${secretAccessKey}`), dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function encodeS3Path(bucket: string, objectKey: string): string {
  const segments = [bucket, ...objectKey.split('/')].map((s) => encodeRfc3986(s));
  return `/${segments.join('/')}`;
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

export interface PresignPutParams {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  objectKey: string;
  contentType: string;
  contentLength: number;
  expiresSec?: number;
  cacheControl?: string;
  now?: Date;
}

/**
 * Generates an AWS SigV4 Presigned PUT URL for Cloudflare R2 binding
 * `content-length`, `content-type`, and `host` (expires in 60 seconds by default).
 */
export async function createR2PresignedPutUrl(params: PresignPutParams): Promise<string> {
  const expiresSec = Math.max(10, Math.min(300, params.expiresSec ?? 60));
  const now = params.now ?? new Date();
  const { amzDate, dateStamp } = formatAmzDate(now);
  const region = 'auto';
  const service = 's3';
  const host = `${params.accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = encodeS3Path(params.bucket, params.objectKey);
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;

  // Strictly bind content-length & content-type in SignedHeaders so client cannot swap bytes/MIME
  const signedHeadersList = ['content-length', 'content-type', 'host'];
  const canonicalHeaderLines = [
    `content-length:${Math.trunc(params.contentLength)}`,
    `content-type:${params.contentType}`,
    `host:${host}`,
  ];
  if (params.cacheControl) {
    signedHeadersList.unshift('cache-control');
    canonicalHeaderLines.unshift(`cache-control:${params.cacheControl}`);
  }
  const signedHeaders = signedHeadersList.join(';');
  const canonicalHeaders = `${canonicalHeaderLines.join('\n')}\n`;

  const queryParams: Array<[string, string]> = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${params.accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expiresSec)],
    ['X-Amz-SignedHeaders', signedHeaders],
  ];
  queryParams.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const canonicalQuery = queryParams
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join('&');

  const canonicalRequest = [
    'PUT',
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = await deriveSigningKey(params.secretAccessKey, dateStamp, region, service);
  const signature = toHex(await hmacSha256(signingKey, stringToSign));

  return `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

export function chunkKeysForDelete(keys: string[], batchSize = 1000): string[][] {
  const unique = Array.from(new Set(keys.filter(Boolean)));
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += batchSize) {
    chunks.push(unique.slice(i, i + batchSize));
  }
  return chunks;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Deletes up to 1,000 objects per S3 `DeleteObjects` batch via SigV4 when R2 binding isn't used.
 */
export function parseDeleteObjectsResult(xml: string, requested: string[]): { deletedKeys: string[]; failedKeys: string[] } {
  if (!/<DeleteResult(?:\s[^>]*)?>[\s\S]*<\/DeleteResult>/.test(xml)) throw new Error('R2_DELETE_INVALID_XML');
  const decode = (value: string) => value.replace(/&#x([0-9a-f]+);|&#(\d+);|&(amp|lt|gt|quot|apos);/gi,
    (_, hex, dec, entity) => hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) :
      ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[entity.toLowerCase()]);
  const keys = (tag: string) => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))]
    .map((match) => /<Key>([\s\S]*?)<\/Key>/.exec(match[1]))
    .filter((match) => match !== null).map((match) => decode(match![1]));
  const failed = new Set(keys('Error'));
  const deleted = new Set(keys('Deleted'));
  const deletedKeys = requested.filter((key) => deleted.has(key) && !failed.has(key));
  const successful = new Set(deletedKeys);
  return { deletedKeys, failedKeys: requested.filter((key) => !successful.has(key)) };
}

export async function deleteR2ObjectsViaS3(params: {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  keys: string[];
  fetcher?: typeof fetch;
}): Promise<{ deletedCount: number; batches: number; deletedKeys: string[]; failedKeys: string[] }> {
  const fetcher = params.fetcher ?? fetch;
  const chunks = chunkKeysForDelete(params.keys, 1000);
  let deletedCount = 0;
  const deletedKeys: string[] = [];
  const failedKeys: string[] = [];

  for (const chunk of chunks) {
    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>` +
      `<Delete><Quiet>false</Quiet>` +
      chunk.map((k) => `<Object><Key>${escapeXml(k)}</Key></Object>`).join('') +
      `</Delete>`;
    const bodyBytes = textEncoder.encode(xml);
    const payloadHash = await sha256Hex(bodyBytes);

    const now = new Date();
    const { amzDate, dateStamp } = formatAmzDate(now);
    const region = 'auto';
    const service = 's3';
    const host = `${params.accountId}.r2.cloudflarestorage.com`;
    const canonicalUri = `/${encodeRfc3986(params.bucket)}`;
    const canonicalQuery = 'delete=';
    const canonicalHeaders =
      `host:${host}\n` +
      `x-amz-content-sha256:${payloadHash}\n` +
      `x-amz-date:${amzDate}\n`;
    const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

    const canonicalRequest = [
      'POST',
      canonicalUri,
      canonicalQuery,
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      await sha256Hex(canonicalRequest),
    ].join('\n');

    const signingKey = await deriveSigningKey(params.secretAccessKey, dateStamp, region, service);
    const signature = toHex(await hmacSha256(signingKey, stringToSign));

    const resp = await fetcher(`https://${host}${canonicalUri}?delete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/xml',
        'x-amz-content-sha256': payloadHash,
        'x-amz-date': amzDate,
        Authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
      },
      body: xml,
    });
    if (!resp.ok) {
      throw new Error(`R2_DELETE_OBJECTS_HTTP_${resp.status}`);
    }
    const result = parseDeleteObjectsResult(await resp.text(), chunk);
    deletedKeys.push(...result.deletedKeys);
    failedKeys.push(...result.failedKeys);
    deletedCount += result.deletedKeys.length;
  }

  return { deletedCount, batches: chunks.length, deletedKeys, failedKeys };
}
