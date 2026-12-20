import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const aliasHook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith('@/')) return nextResolve(specifier, context);
    return nextResolve(new URL(`../../${specifier.slice(2)}.ts`, import.meta.url).href, context);
  },
});

const {
  appendOptimisticDmMessage,
  createOptimisticDmMessage,
  mergeDmMessageUpdates,
  reconcileOptimisticChatMessages,
} = await import('../chatEngine.ts');
const { mapRemoteDmMessageRow } = await import('../komanavi/dmMessageRow.ts');
aliasHook.deregister();

const textClientId = '46b94e64-7680-44df-ae92-bcecfda9ca71';
const otherClientId = 'd9a90e1d-f324-4f78-a941-bbac65d7dea3';
const serverId = '512c54eb-3415-4b30-9d18-b3485fdffbfe';
const localTime = '2026-12-20T02:00:00.000Z';
const serverTime = '2026-12-20T02:00:01.000Z';
const syncOptions = { refNowMs: Date.parse('2026-12-20T02:02:00.000Z') };

/** @type {import('@/types/komanavi').DmThread} */
const room = {
  id: 'room',
  category: '友だち',
  name: 'Peer',
  sub: '',
  doodleIdx: 0,
  unread: true,
  time: '',
  messages: [],
};

function makePendingText(clientMessageId = textClientId) {
  return createOptimisticDmMessage('Hello', { clientMessageId }, true, localTime);
}

function makePendingPhoto() {
  return createOptimisticDmMessage('Photo', {
    clientMessageId: otherClientId,
    mediaType: 'image',
    mediaUrl: 'blob:photo-preview',
  }, true, localTime);
}

function mapInsert(clientMessageId) {
  const payload = {
    new: {
      id: serverId,
      client_message_id: clientMessageId,
      sender_id: 'me',
      body: 'Hello',
      created_at: serverTime,
    },
  };
  const message = mapRemoteDmMessageRow(payload.new, 'me');
  assert.ok(message);
  return message;
}

test('optimistic append preserves the client ID supplied by the composer', () => {
  const optimistic = makePendingText();
  const pending = appendOptimisticDmMessage(room, optimistic);

  assert.deepEqual(room.messages, []);
  assert.deepEqual(pending.messages, [optimistic]);
  assert.equal(pending.messages[0].clientMessageId, textClientId);
  assert.equal(pending.messages[0].id, textClientId);
  assert.equal(pending.messages[0].deliveryStatus, 'sending');
  assert.equal(pending.lastMessageAt, localTime);
});

test('Realtime confirms only the matching client ID when two sends have identical text', () => {
  const first = makePendingText();
  const second = makePendingText(otherClientId);
  const pending = appendOptimisticDmMessage(appendOptimisticDmMessage(room, first), second);
  const received = mapInsert(otherClientId);

  const updated = mergeDmMessageUpdates(pending, [received]);

  assert.deepEqual(updated.messages, [first, received]);
  assert.equal(updated.messages[0].deliveryStatus, 'sending');
  assert.equal(updated.messages[1].id, serverId);
  assert.equal(updated.messages[1].clientMessageId, otherClientId);
  assert.equal(updated.messages[1].createdAtIso, serverTime);
  assert.equal(updated.messages[1].deliveryStatus, 'sent');
  assert.deepEqual(mergeDmMessageUpdates(updated, [received]).messages, updated.messages);
});

test('an empty sync snapshot preserves the pending text and photo preview beyond the grace period', () => {
  const pending = [makePendingText(), makePendingPhoto()];
  const expected = structuredClone(pending);

  assert.deepEqual(reconcileOptimisticChatMessages([], pending, syncOptions), expected);
});

test('sync can confirm a text send while preserving an in-flight photo and its preview', () => {
  const text = makePendingText();
  const photo = makePendingPhoto();
  const pending = appendOptimisticDmMessage(appendOptimisticDmMessage(room, text), photo);
  const confirmed = mapInsert(textClientId);
  const expected = structuredClone([photo, confirmed]);

  assert.deepEqual(reconcileOptimisticChatMessages([confirmed], pending.messages, syncOptions), expected);
  assert.deepEqual(mergeDmMessageUpdates(pending, [confirmed]).messages, expected);
});
