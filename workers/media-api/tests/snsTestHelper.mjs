// Local, publicly committed fixture credentials. Never used for a real AWS topic.
import { readFileSync } from 'node:fs';
import { sign } from 'node:crypto';
import { parseSesSnsWebhookPayload, snsStringToSign } from '../src/sesWebhook.ts';
const key = readFileSync(new URL('./fixtures/sns-test-key.fixture', import.meta.url));
export const certificate = readFileSync(new URL('./fixtures/sns-test-cert.fixture', import.meta.url), 'utf8');
export const testTopic = 'arn:aws:sns:ap-northeast-1:123456789012:komanavi-ses-events';
export function signedEnvelope(input = {}, version = '2') {
  const envelope = { Type: 'Notification', MessageId: 'local-test-id', Timestamp: '2026-12-12T00:00:00Z',
    TopicArn: testTopic, Message: '{}', SignatureVersion: version,
    SigningCertURL: 'https://sns.ap-northeast-1.amazonaws.com/SimpleNotificationService-test.pem', ...input };
  envelope.Signature = sign(version === '2' ? 'RSA-SHA256' : 'RSA-SHA1', Buffer.from(snsStringToSign(envelope)), key).toString('base64');
  return envelope;
}
export const certFetcher = async () => new Response(certificate);
export async function parseSignedTestPayload(raw, topic) {
  return parseSesSnsWebhookPayload(JSON.stringify(signedEnvelope(JSON.parse(raw))), topic, certFetcher);
}
