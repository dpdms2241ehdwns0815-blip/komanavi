import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
}

test('message unsend (送信を取り消す) is wired across DM, KomaTomo, OpenChat, realtime, and RLS migration', () => {
  const menuSrc = readRepoFile('src/components/chat/ChatMessageContextMenu.tsx');
  const threadOverlaysSrc = readRepoFile('src/components/chat/ChatThreadOverlays.tsx');
  const groupOverlaysSrc = readRepoFile('src/components/koma/CampusGroupOverlays.tsx');
  const dmServiceSrc = readRepoFile('src/lib/komanavi/dmChatService.ts');
  const liveSocialSrc = readRepoFile('src/lib/liveSocialService.ts');
  const groupServiceSrc = readRepoFile('src/lib/campusGroupService.ts');
  const messagingHookSrc = readRepoFile('src/hooks/useChatMessaging.ts');
  const groupRoomHookSrc = readRepoFile('src/hooks/useCampusGroupRoom.ts');
  const migrationSrc = readRepoFile(
    'supabase/migrations/20261221010000_chat_message_unsend_delete_policy.sql'
  );

  assert.ok(menuSrc.includes("'unsend'"));
  assert.ok(threadOverlaysSrc.includes("label: '送信を取り消す'"));
  assert.ok(threadOverlaysSrc.includes('props.onUnsendMessage'));
  assert.ok(groupOverlaysSrc.includes("label: '送信を取り消す'"));
  assert.ok(groupOverlaysSrc.includes('handleUnsendOpenChatMessage'));

  assert.ok(dmServiceSrc.includes('export async function unsendRemoteDmMessage('));
  assert.ok(dmServiceSrc.includes("event: 'DELETE', schema: 'public', table: 'messages'"));
  assert.ok(liveSocialSrc.includes('export async function unsendLiveKomaMessageRemote('));
  assert.ok(liveSocialSrc.includes("event: '*', schema: 'public', table: 'komatomo_messages'"));
  assert.ok(groupServiceSrc.includes('export async function unsendCampusGroupMessage('));
  assert.ok(groupServiceSrc.includes("payload?.eventType === 'DELETE'"));

  assert.ok(messagingHookSrc.includes('handleUnsendDmMessage'));
  assert.ok(messagingHookSrc.includes('handleUnsendKomaMessage'));
  assert.ok(groupRoomHookSrc.includes('handleUnsendOpenChatMessage'));

  assert.ok(migrationSrc.includes('campus_group_messages_delete_own'));
  assert.ok(migrationSrc.includes('alter table public.messages replica identity full'));
  assert.ok(migrationSrc.includes('alter table public.komatomo_messages replica identity full'));
  assert.ok(migrationSrc.includes('alter table public.campus_group_messages replica identity full'));
});

test('DM, KomaTomo, and OpenChat rooms stay pinned to the very bottom on entry and async hydration', () => {
  const richWindowSrc = readRepoFile('src/hooks/useRichChatThreadWindow.ts');
  const openTimelineSrc = readRepoFile('src/components/koma/useCampusGroupOpenChatTimeline.ts');
  const openCanvasSrc = readRepoFile('src/components/koma/CampusGroupChatMessageCanvas.tsx');

  // DM / KomaTomo keeps entry bottom pin even when earlier messages load above an identical tail ID
  assert.ok(richWindowSrc.includes('entryPinToBottomRef.current &&'));
  assert.ok(richWindowSrc.includes('!tailChanged'));

  // OpenChat uses ResizeObserver + user-initiated scroll guard + image load re-pinning
  assert.ok(openTimelineSrc.includes('openChatEntryPinToBottomRef'));
  assert.ok(openTimelineSrc.includes('repinOpenChatBottomIfPinned'));
  assert.ok(openTimelineSrc.includes('new ResizeObserver('));
  assert.ok(openCanvasSrc.includes('userInitiatedScroll') || openCanvasSrc.includes('evaluateChatScrollEvent'));
  assert.ok(openCanvasSrc.includes('onLoadCapture={() => {'));
});

test('chat gallery preview thumbnails decode at crisp 512px / JPEG 85 quality', () => {
  const pluginSrc = readRepoFile('android/app/src/main/java/jp/komanavi/app/DeviceGalleryPlugin.java');
  const panelSrc = readRepoFile('src/components/chat/TelegramGalleryPanel.tsx');

  assert.ok(pluginSrc.includes('new Size(512, 512)'));
  assert.ok(pluginSrc.includes('maxDim / sample > 512'));
  assert.ok(pluginSrc.includes('Bitmap.CompressFormat.JPEG, 85'));
  assert.equal(panelSrc.includes('sizes="150px"'), false);
});

test('admin university switch forwards overrideUni to workspace sync and hydrates university_notices directly', () => {
  const komaSyncSrc = readRepoFile('src/hooks/useKomaSync.ts');
  const realtimeSvcSrc = readRepoFile('src/lib/komanavi/workspaceAndRealtimeService.ts');
  const workspaceSvcSrc = readRepoFile('src/lib/komanavi/workspaceService.ts');
  const noticeSvcSrc = readRepoFile('src/lib/universityNoticeService.ts');
  const noticeAlertsSrc = readRepoFile('src/hooks/useLiveNoticeAlerts.ts');

  assert.ok(komaSyncSrc.includes('fetchRemoteWorkspace(uid, fallbackUni, adminPreviewUni)'));
  assert.ok(realtimeSvcSrc.includes('overrideUni?: UniversityName | null'));
  assert.ok(workspaceSvcSrc.includes('const uniId = overrideUni ? getUniversityId(overrideUni)'));
  assert.ok(noticeSvcSrc.includes('onUniversityNoticesLoaded?:'));
  assert.ok(noticeAlertsSrc.includes('onUniversityNoticesLoaded: (rows) =>'));
  assert.ok(noticeAlertsSrc.includes('uniChanged && m.id?.startsWith(\'uni_notice_\')'));
});

test('transit follow notice is strictly ranked first and bus route selector uses high-contrast chips', () => {
  const homeBoardSrc = readRepoFile('src/components/HomeBoardChapter.tsx');
  const shuttleSrc = readRepoFile('src/components/ShuttleTimetablePanel.tsx');

  const transitIdx = homeBoardSrc.indexOf("if (t.includes('交通フォロー')) return 0;");
  const importantIdx = homeBoardSrc.indexOf('if (n.important) return 2;');
  assert.ok(transitIdx > 0 && importantIdx > transitIdx, '交通フォロー must rank strictly ahead of important notices');

  assert.ok(shuttleSrc.includes('aria-label="路線・乗り場を選択"'));
  assert.ok(shuttleSrc.includes('role="tablist"'));
  assert.ok(shuttleSrc.includes('role="tab"'));
  assert.ok(
    shuttleSrc.includes('bg-[var(--kn-text-primary)] text-[var(--kn-surface)] font-bold') ||
      shuttleSrc.includes('bg-[#191F28] text-white font-bold')
  );
  assert.ok(shuttleSrc.includes('aria-label="運行方向"'));
});
