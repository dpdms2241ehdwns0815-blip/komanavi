import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

import {
  decodeRemoteChatBody,
  encodeRemoteChatBody,
  MAX_CHAT_MULTI_PHOTOS,
  partitionMediaUrlsForEnvelopeLimit,
} from '../chatMessageEnvelope.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

function makeGroupR2Url(index, ext = 'webp') {
  const groupId = '11111111-2222-4333-8444-555555555555';
  const userId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const fileUuid = `0000000${index}-1234-4567-89ab-cdef01234567`;
  const rand16 = `0123456789abcde${index}`;
  return `r2chat:chat/group_${groupId}/${userId}/${fileUuid}-${rand16}.${ext}`;
}

test('[P0-07] encodeRemoteChatBody preserves all 6 group R2 image URLs under OPEN_CHAT_BODY_LIMIT (490)', () => {
  assert.equal(MAX_CHAT_MULTI_PHOTOS, 6);
  const sixWebp = Array.from({ length: 6 }, (_, i) => makeGroupR2Url(i, 'webp'));
  const encoded = encodeRemoteChatBody(
    '[写真 6枚]',
    {
      mediaType: 'image',
      mediaUrl: sixWebp[0],
      mediaUrls: sixWebp,
      fileName: 'IMG_20261217_0001.webp',
      fileSize: 980_000,
      mimeType: 'image/webp',
    },
    { maxEnvelopeLength: 490 }
  );

  assert.ok(encoded.length <= 490, `Expected <= 490 chars, got ${encoded.length}`);
  assert.ok(
    encoded.startsWith('__KN_CHAT_V1__:') || encoded.startsWith('__KNM__:'),
    'Must preserve structured JSON envelope instead of dropping to plain text'
  );
  const decoded = decodeRemoteChatBody(encoded);
  assert.equal(decoded.extra.mediaType, 'image');
  assert.deepEqual(decoded.extra.mediaUrls, sixWebp);
});

test('[P0-07] partitionMediaUrlsForEnvelopeLimit preserves all 6 mixed-extension R2 URLs and user caption under 490 chars', () => {
  const mixedSix = [
    makeGroupR2Url(0, 'webp'),
    makeGroupR2Url(1, 'jpg'),
    makeGroupR2Url(2, 'webp'),
    makeGroupR2Url(3, 'png'),
    makeGroupR2Url(4, 'webp'),
    makeGroupR2Url(5, 'jpg'),
  ];
  const caption = '今日のサークル合宿の写真6枚まとめたよ！みんな確認してね〜';

  const chunks = partitionMediaUrlsForEnvelopeLimit(
    caption,
    {
      mediaType: 'image',
      mediaUrl: mixedSix[0],
      mediaUrls: mixedSix,
    },
    490
  );

  assert.ok(chunks.length >= 2, 'Mixed extensions + caption should cleanly partition into multiple <=490 chunks');
  const recoveredUrls = [];
  for (const chunk of chunks) {
    assert.ok(chunk.encoded.length <= 490, `Chunk exceeded 490 chars: ${chunk.encoded.length}`);
    const decoded = decodeRemoteChatBody(chunk.encoded);
    assert.equal(decoded.extra.mediaType, 'image');
    const urls =
      decoded.extra.mediaUrls && decoded.extra.mediaUrls.length > 0
        ? decoded.extra.mediaUrls
        : decoded.extra.mediaUrl
          ? [decoded.extra.mediaUrl]
          : [];
    recoveredUrls.push(...urls);
  }
  assert.deepEqual(recoveredUrls, mixedSix);
  assert.equal(decodeRemoteChatBody(chunks[0].encoded).text, caption);
});

test('[P0-07] TelegramAttachSheetModal & RichChatThreadView enforce 6-photo cap and never run failedItems recovery inside onProgress', () => {
  const modalSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/chat/TelegramAttachSheetModal.tsx'),
    'utf8'
  );
  const threadSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'),
    'utf8'
  );
  const groupSvcSrc = fs.readFileSync(
    path.join(repoRoot, 'src/lib/campusGroupService.ts'),
    'utf8'
  );

  // Unified 6-photo staging cap across both surfaces
  assert.equal(/\.slice\(0,\s*8\)/.test(modalSrc), false, 'TelegramAttachSheetModal must not slice to 8');
  assert.equal(/\.slice\(0,\s*8\)/.test(threadSrc), false, 'RichChatThreadView must not slice to 8');
  assert.ok(modalSrc.includes('MAX_CHAT_MULTI_PHOTOS'));

  // onProgress callback must NOT contain failedItems recovery toast/ObjectURL storm
  const onProgressIdx = modalSrc.indexOf('onProgress: (pct) => {');
  assert.ok(onProgressIdx > 0);
  const onProgressEnd = modalSrc.indexOf('});', onProgressIdx);
  const onProgressBlock = modalSrc.slice(onProgressIdx, onProgressEnd);
  assert.equal(onProgressBlock.includes('failedItems'), false, 'failedItems recovery must not live inside onProgress');
  assert.equal(onProgressBlock.includes('setStagedPhotos'), false, 'setStagedPhotos must not live inside onProgress');

  // Group open chat service uses zero-loss partitioning
  assert.ok(groupSvcSrc.includes('partitionMediaUrlsForEnvelopeLimit'));
});

test('[P0-08] komanaviService removes broken courses->course_ai_tips PostgREST embedded joins', () => {
  const svcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanaviService.ts'), 'utf8');
  const courseSvcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/timetableCourseService.ts'), 'utf8');
  assert.equal(/course_ai_tips\(/.test(svcSrc), false, 'Must not embed course_ai_tips(...) inside .from(courses).select(...)');
  assert.ok(svcSrc.includes("export * from '@/lib/komanavi/timetableCourseService'"));
  assert.ok(courseSvcSrc.includes("export const LIVE_COURSE_V6_SELECT_COLUMNS"));
  assert.ok(courseSvcSrc.includes(".from('course_ai_tips')"));
});

test('[P0-09] page.tsx & useBoardAndSafetyActions await createRemotePost with rollback/ID-sync and eliminate React 19 onAddComment updater race', () => {
  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const boardHookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useBoardAndSafetyActions.ts'), 'utf8');
  const boardSrc = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/home/useHomeBoardChapterOverlayState.ts'), 'utf8');

  assert.ok(pageSrc.includes('useBoardAndSafetyActions('));
  assert.ok(pageSrc.includes('onCreatePost: handleCreatePost,'));
  assert.ok(pageSrc.includes('onAddComment: handleAddComment,'));

  // onCreatePost must await createRemotePost (no fire-and-forget `void createRemotePost`)
  assert.equal(boardHookSrc.includes('void createRemotePost('), false, 'onCreatePost must await createRemotePost');
  assert.ok(boardHookSrc.includes('created = await createRemotePost('));
  assert.ok(boardHookSrc.includes("new CustomEvent('komanavi-post-id-resolved'"));
  assert.ok(boardSrc.includes("window.addEventListener('komanavi-post-id-resolved', onPostIdResolved)"));

  // onAddComment must NOT mutate outer computedIsOp/computedLabel inside setPosts updater
  assert.equal(boardHookSrc.includes('let computedIsOp = false;'), false);
  assert.equal(boardHookSrc.includes('let computedLabel = '), false);
  assert.ok(boardHookSrc.includes('const rollbackOptimisticComment = () => {'));
  assert.ok(boardHookSrc.includes('anonLabel: remoteAnonLabel,'));
});

test('[P0-10] useCourseRoutine isolates tutorial attendance edits in ephemeral practiceStore so real counts survive tutorial exit', () => {
  const hookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useCourseRoutine.ts'), 'utf8');

  assert.ok(hookSrc.includes('export function cloneCourseRoutineStore('));
  assert.ok(hookSrc.includes('const [practiceStore, setPracticeStore] = useState<CourseRoutineStore | null>(null);'));
  assert.ok(hookSrc.includes('const effectiveStore = tutorialActive ? (practiceStore ?? store) : store;'));
  assert.ok(hookSrc.includes('if (hydratedScope !== scopeKey || tutorialActive) return;'));
  assert.ok(hookSrc.includes('setPracticeStore(null);'));

  // Zero invalid Tailwind var opacity modifiers in touched components
  const modalSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/chat/TelegramAttachSheetModal.tsx'),
    'utf8'
  );
  const invalidVarOpacity = /var\(--kn-[^)]+\)\//;
  assert.equal(invalidVarOpacity.test(modalSrc), false);
});
