// Pure Web Crypto AWS SigV4 helper for Cloudflare R2 Private Bucket operations
// Used by Supabase Edge Functions for temporary private admission certificate storage & immediate physical purge.

const encoder = new TextEncoder();

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256HexBytes(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return toHex(digest);
}

async function hmacSha256Raw(key: Uint8Array, data: string): Promise<Uint8Array> {
  const keyCopy = new Uint8Array(key.byteLength);
  keyCopy.set(key);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyCopy.buffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const dataBytes = encoder.encode(data);
  const dataCopy = new Uint8Array(dataBytes.byteLength);
  dataCopy.set(dataBytes);
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, dataCopy.buffer);
  return new Uint8Array(sig);
}

async function deriveSigningKey(secretAccessKey: string, dateStamp: string): Promise<Uint8Array> {
  const kDate = await hmacSha256Raw(encoder.encode(`AWS4${secretAccessKey}`), dateStamp);
  const kRegion = await hmacSha256Raw(kDate, 'auto');
  const kService = await hmacSha256Raw(kRegion, 's3');
  return hmacSha256Raw(kService, 'aws4_request');
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function encodeS3Path(bucket: string, objectKey: string): string {
  return `/${[bucket, ...objectKey.split('/')].map((s) => encodeRfc3986(s)).join('/')}`;
}

function formatAmzDate(date = new Date()): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

export interface R2PrivateConfig {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

export function resolveR2BucketConfigFromEnv(
  bucketKind: 'public' | 'chat_private' | 'admission_private'
): R2PrivateConfig | null {
  const accountId = (Deno.env.get('R2_ACCOUNT_ID') ?? '').trim();
  const accessKeyId = (Deno.env.get('R2_ACCESS_KEY_ID') ?? '').trim();
  const secretAccessKey = (Deno.env.get('R2_SECRET_ACCESS_KEY') ?? '').trim();
  const bucket =
    bucketKind === 'public'
      ? (Deno.env.get('R2_BUCKET_MEDIA') ?? '').trim()
      : bucketKind === 'chat_private'
        ? (Deno.env.get('R2_BUCKET_CHAT_PRIVATE') ?? '').trim()
        : (
            Deno.env.get('R2_BUCKET_ADMISSION_PRIVATE') ??
            Deno.env.get('R2_BUCKET_CHAT_PRIVATE') ??
            ''
          ).trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

export function resolveR2PrivateConfigFromEnv(): R2PrivateConfig | null {
  return resolveR2BucketConfigFromEnv('admission_private');
}

async function signedR2Request(params: {
  config: R2PrivateConfig;
  method: 'PUT' | 'GET' | 'DELETE';
  objectKey: string;
  body?: Uint8Array;
  contentType?: string;
  cacheControl?: string;
  timeoutMs?: number;
}): Promise<Response> {
  const { config, method, objectKey, body, contentType, cacheControl, timeoutMs = 12_000 } = params;
  const { amzDate, dateStamp } = formatAmzDate();
  const host = `${config.accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = encodeS3Path(config.bucket, objectKey);
  const payloadHash = await sha256HexBytes(body ?? '');
  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;

  const headerEntries: Array<[string, string]> = [
    ['host', host],
    ['x-amz-content-sha256', payloadHash],
    ['x-amz-date', amzDate],
  ];
  if (contentType) headerEntries.push(['content-type', contentType]);
  if (cacheControl) headerEntries.push(['cache-control', cacheControl]);
  headerEntries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const signedHeaders = headerEntries.map(([k]) => k).join(';');
  const canonicalHeaders = headerEntries.map(([k, v]) => `${k}:${v}\n`).join('');
  const canonicalRequest = [method, canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256HexBytes(canonicalRequest),
  ].join('\n');
  const signingKey = await deriveSigningKey(config.secretAccessKey, dateStamp);
  const signature = toHex(await hmacSha256Raw(signingKey, stringToSign));

  const fetchHeaders: Record<string, string> = {
    Authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) fetchHeaders['Content-Type'] = contentType;
  if (cacheControl) fetchHeaders['Cache-Control'] = cacheControl;

  return await fetch(`https://${host}${canonicalUri}`, {
    method,
    headers: fetchHeaders,
    body: body ? (body as BodyInit) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
}

export async function putR2PrivateObject(params: {
  config: R2PrivateConfig;
  objectKey: string;
  bytes: Uint8Array;
  contentType: string;
}): Promise<{ ok: true } | { ok: false; status: number }> {
  const res = await signedR2Request({
    config: params.config,
    method: 'PUT',
    objectKey: params.objectKey,
    body: params.bytes,
    contentType: params.contentType,
    cacheControl: 'private, no-store',
  });
  return res.ok ? { ok: true } : { ok: false, status: res.status };
}

export async function getR2PrivateObject(params: {
  config: R2PrivateConfig;
  objectKey: string;
}): Promise<{ ok: true; bytes: Uint8Array; contentType: string } | { ok: false; status: number }> {
  const res = await signedR2Request({
    config: params.config,
    method: 'GET',
    objectKey: params.objectKey,
  });
  if (!res.ok) return { ok: false, status: res.status };
  const buf = await res.arrayBuffer();
  const ct = (res.headers.get('content-type') ?? 'image/jpeg').split(';', 1)[0].trim().toLowerCase();
  return { ok: true, bytes: new Uint8Array(buf), contentType: ct };
}

export async function deleteR2PrivateObject(params: {
  config: R2PrivateConfig;
  objectKey: string;
}): Promise<{ ok: true } | { ok: false; status: number }> {
  const res = await signedR2Request({
    config: params.config,
    method: 'DELETE',
    objectKey: params.objectKey,
  });
  return res.ok || res.status === 404 ? { ok: true } : { ok: false, status: res.status };
}
