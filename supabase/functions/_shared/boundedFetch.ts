/** Cancel the reader as soon as the byte budget is exceeded, including chunked bodies. */
export async function readBoundedBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > maxBytes) {
    await response.body?.cancel();
    throw new Error('RESPONSE_TOO_LARGE');
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error('RESPONSE_TOO_LARGE');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

export function isTrustedImageUrl(raw: string, allowedHosts: readonly string[]): boolean {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    // Only explicit DNS hosts: blocks IPv4/IPv6 (including normalized and mapped forms).
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') ||
      !/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(host) ||
      /(?:^|\.)(?:localhost|local|internal)$/.test(host)) return false;
    return allowedHosts.map((h) => h.trim().toLowerCase()).filter(Boolean).includes(host);
  } catch { return false; }
}

export function isPublicAddress(address: string): boolean {
  const ip = address.toLowerCase();
  if (ip.includes(':')) {
    // IPv6 global unicast only; excludes loopback, ULA, link-local and IPv4-mapped IPs.
    return /^[23][0-9a-f]{0,3}:/.test(ip) && !ip.startsWith('2001:db8:');
  }
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  return a > 0 && a < 224 && a !== 10 && a !== 127 &&
    !(a === 169 && b === 254) && !(a === 172 && b >= 16 && b <= 31) &&
    !(a === 192 && (b === 168 || b === 0)) && !(a === 100 && b >= 64 && b <= 127) &&
    !(a === 198 && (b === 18 || b === 19));
}

export async function hasOnlyPublicAddresses(hostname: string): Promise<boolean> {
  const results = await Promise.allSettled([
    Deno.resolveDns(hostname, 'A'), Deno.resolveDns(hostname, 'AAAA'),
  ]);
  const addresses = results.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
  return addresses.length > 0 && addresses.every(isPublicAddress);
}
