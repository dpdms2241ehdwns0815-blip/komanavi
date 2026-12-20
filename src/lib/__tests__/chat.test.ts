import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import type { ChatMessage, DmThread } from '@/types/komanavi';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith('@/')) return nextResolve(specifier, context);
    return nextResolve(new URL(`../../${specifier.slice(2)}.ts`, import.meta.url).href, context);
  },
});

const {
  appendOptimisticDmMessage, createOptimisticDmMessage, mergeDmMessageUpdates, promoteDmThread,
  reconcileOptimisticChatMessages, settleOptimisticDmMessage,
} = await import('@/lib/chatEngine');
const { encodeRemoteChatBody } = await import('@/lib/chatMessageEnvelope');
const { mapRemoteDmMessageRow } = await import('@/lib/komanavi/dmMessageRow');
const { mergeCachedMessageList } = await import('@/lib/localChatMerge');

const room: DmThread = {
  id: 'room', category: '友だち', name: 'Peer', sub: '', doodleIdx: 0, unread: true, time: '', messages: [],
};
const localTime = '2026-12-20T02:00:00.000Z';
const serverTime = '2026-12-20T02:00:01.000Z';

function messageFromInsert(optimistic: ChatMessage, extra?: Partial<ChatMessage>): ChatMessage {
  const payload = { new: {
    id: '97440848-be2b-44ac-861e-64c742b02f87',
    client_message_id: optimistic.clientMessageId,
    sender_id: 'me',
    body: encodeRemoteChatBody(optimistic.text, extra),
    created_at: serverTime,
  } };
  const message = mapRemoteDmMessageRow(payload.new, 'me');
  assert.ok(message);
  return message;
}

test('send appends an optimistic message immediately with a unique client UUID', () => {
  const first = createOptimisticDmMessage('hello', undefined, true, localTime);
  const second = createOptimisticDmMessage('hello', undefined, true, localTime);
  const next = appendOptimisticDmMessage(appendOptimisticDmMessage(room, first), second);

  assert.deepEqual(next.messages, [first, second]);
  assert.equal(room.messages.length, 0);
  assert.equal(next.unread, false);
  assert.equal(first.deliveryStatus, 'sending');
  assert.match(first.clientMessageId ?? '', /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
  assert.notEqual(first.clientMessageId, second.clientMessageId);
});

test('Realtime replaces a matching blob preview with the server ID, time, and media', () => {
  const image = createOptimisticDmMessage('photo', { mediaType: 'image', mediaUrl: 'blob:preview' }, true, localTime);
  const sending = appendOptimisticDmMessage(room, image);
  assert.equal(sending.messages[0].mediaUrl, 'blob:preview');
  const storedUrl = 'r2chat:chat/room/photo.webp';
  const confirmed = messageFromInsert(image, { mediaType: 'image', mediaUrl: storedUrl });
  assert.notEqual(confirmed.id, image.id);

  const fromRealtime = mergeDmMessageUpdates(sending, [confirmed]);
  const fromResponse = settleOptimisticDmMessage(sending, image.id, { ok: true, message: confirmed });
  for (const result of [
    settleOptimisticDmMessage(fromRealtime, image.id, { ok: true, message: confirmed }),
    mergeDmMessageUpdates(fromResponse, [confirmed]),
    settleOptimisticDmMessage(fromRealtime, image.id, { ok: false }),
  ]) {
    assert.equal(result.messages.length, 1);
    assert.equal(result.messages[0].id, confirmed.id);
    assert.equal(result.messages[0].clientMessageId, image.clientMessageId);
    assert.equal(result.messages[0].createdAtIso, serverTime);
    assert.equal(result.messages[0].mediaUrl, storedUrl);
    assert.equal(result.messages[0].deliveryStatus, 'sent');
  }
  assert.deepEqual(mergeCachedMessageList([confirmed], sending.messages), [confirmed]);
});

test('promoting a draft room merges its in-flight sends into the room already seen by sync', () => {
  const first = createOptimisticDmMessage('first', undefined, true, localTime);
  const second = createOptimisticDmMessage('second', undefined, true, localTime);
  const draft = { ...room, id: 'dm_custom_123', messages: [first, second] };
  const confirmed = messageFromInsert(first);
  const promoted = promoteDmThread([draft, { ...room, messages: [confirmed] }], draft.id, room.id);

  assert.equal(promoted.length, 1);
  assert.equal(promoted[0].id, room.id);
  assert.equal(promoted[0].clientTempId, draft.id);
  assert.deepEqual(promoted[0].messages, [second, confirmed]);
});

test('unmatched inserts append and refresh preserves sends that are still in flight', () => {
  const first = createOptimisticDmMessage('same text', undefined, true, localTime);
  const second = createOptimisticDmMessage('same text', undefined, true, localTime);
  const pending = appendOptimisticDmMessage(appendOptimisticDmMessage(room, first), second);
  const legacyPeerMessage = mapRemoteDmMessageRow({
    id: 'old-peer-message', sender_id: 'peer', client_message_id: null, body: 'hello', created_at: serverTime,
  }, 'me');
  assert.ok(legacyPeerMessage);

  const delta = mergeDmMessageUpdates(pending, [legacyPeerMessage]);
  assert.deepEqual(delta.messages, [first, second, legacyPeerMessage]);
  assert.deepEqual(reconcileOptimisticChatMessages([legacyPeerMessage], pending.messages), delta.messages);

  const confirmed = messageFromInsert(first);
  const snapshot = reconcileOptimisticChatMessages([legacyPeerMessage, confirmed], pending.messages);
  assert.deepEqual(snapshot, [second, legacyPeerMessage, confirmed]);
  assert.equal(snapshot[0].deliveryStatus, 'sending');
});
