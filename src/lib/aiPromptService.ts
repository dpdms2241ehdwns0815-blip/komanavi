import type { ByokMediaAttachment } from './aiClientConstants';

function parseDataUrlParts(dataUrl: string): { mimeType: string; base64: string } | null {
  const m = dataUrl.match(/^data:([^;,]+)(?:;[^;,=]+=[^;,]+)*;base64,([\s\S]+)$/);
  if (!m) return null;
  return { mimeType: m[1].toLowerCase(), base64: m[2].replace(/\s+/g, '') };
}

function decodeBase64Utf8Preview(base64: string, maxChars = 12000): string | null {
  try {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes).trim();
    if (!decoded) return null;
    return decoded.length > maxChars ? `${decoded.slice(0, maxChars)}\n...(以下省略)` : decoded;
  } catch {
    return null;
  }
}

function isPlainTextAttachment(mimeType: string, name: string): boolean {
  const lower = name.toLowerCase();
  return (
    mimeType.startsWith('text/') ||
    mimeType === 'application/json' ||
    /\.(txt|md|csv|json)$/.test(lower)
  );
}

async function transcribeOpenAiAudio(
  apiKey: string,
  att: ByokMediaAttachment,
  timeoutMs: number,
  fetchWithTimeout: (url: string, init: RequestInit, timeoutMs?: number) => Promise<Response>
): Promise<string | null> {
  const parsed = parseDataUrlParts(att.dataUrl);
  if (!parsed) return null;
  try {
    const bin = atob(parsed.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: parsed.mimeType });
    const form = new FormData();
    form.append('file', blob, att.name || 'voice.webm');
    form.append('model', 'whisper-1');
    form.append('language', 'ja');
    const resp = await fetchWithTimeout(
      'https://api.openai.com/v1/audio/transcriptions',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
      },
      timeoutMs
    );
    if (!resp.ok) return null;
    const json = (await resp.json()) as { text?: string };
    return json.text?.trim() || null;
  } catch {
    return null;
  }
}

export async function buildOpenAiUserContent(
  userPrompt: string,
  attachments: ByokMediaAttachment[],
  apiKey: string,
  timeoutMs: number,
  fetchWithTimeout: (url: string, init: RequestInit, timeoutMs?: number) => Promise<Response>
): Promise<string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>> {
  const promptExtras: string[] = [];
  const imageParts: Array<{ type: 'image_url'; image_url: { url: string } }> = [];

  for (const att of attachments) {
    const parsed = parseDataUrlParts(att.dataUrl);
    if (att.mediaType === 'image' && parsed?.mimeType.startsWith('image/')) {
      imageParts.push({ type: 'image_url', image_url: { url: att.dataUrl } });
    } else if (att.mediaType === 'audio') {
      const transcript = await transcribeOpenAiAudio(apiKey, att, timeoutMs, fetchWithTimeout);
      if (transcript) {
        promptExtras.push(`【録音音声文字起こし (${att.name})】\n${transcript}`);
      } else {
        promptExtras.push(`【音声添付: ${att.name}（音声認識を取得できなかったため、質問文の範囲で回答してください）】`);
      }
    } else if (parsed && isPlainTextAttachment(parsed.mimeType, att.name)) {
      const textBody = decodeBase64Utf8Preview(parsed.base64);
      promptExtras.push(
        textBody
          ? `【添付テキスト (${att.name})】\n${textBody}`
          : `【添付ファイル: ${att.name}】`
      );
    } else {
      promptExtras.push(
        `【添付ファイル: ${att.name} (${att.mimeType}) ※OpenAI APIではPDF/動画の直接読取非対応のため、必要な箇所はテキスト入力または画像化してお試しください】`
      );
    }
  }

  const combinedPrompt =
    promptExtras.length > 0
      ? `${userPrompt}\n\n${promptExtras.join('\n\n')}`
      : userPrompt;

  return imageParts.length > 0
    ? [{ type: 'text', text: combinedPrompt }, ...imageParts]
    : combinedPrompt;
}

export function buildGeminiUserParts(
  userPrompt: string,
  attachments: ByokMediaAttachment[]
): Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> {
  const geminiInlineParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
  const textNotes: string[] = [];

  for (const att of attachments) {
    const parsed = parseDataUrlParts(att.dataUrl);
    if (!parsed) continue;
    if (
      parsed.mimeType.startsWith('image/') ||
      parsed.mimeType.startsWith('audio/') ||
      parsed.mimeType.startsWith('video/') ||
      parsed.mimeType === 'application/pdf'
    ) {
      geminiInlineParts.push({
        inlineData: { mimeType: parsed.mimeType, data: parsed.base64 },
      });
    } else if (isPlainTextAttachment(parsed.mimeType, att.name)) {
      const textBody = decodeBase64Utf8Preview(parsed.base64);
      if (textBody) textNotes.push(`【添付ファイル (${att.name})】\n${textBody}`);
    } else {
      textNotes.push(`【添付ファイル: ${att.name} (${parsed.mimeType})】`);
    }
  }

  const combinedGeminiPrompt =
    textNotes.length > 0 ? `${userPrompt}\n\n${textNotes.join('\n\n')}` : userPrompt;

  return [{ text: combinedGeminiPrompt }, ...geminiInlineParts];
}
