import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

test('buildTutorHandoffPrompt assembles course context, tips, reviews, and question cleanly', async () => {
  const mod = await import('../externalAiHandoff.ts');

  const prompt = mod.buildTutorHandoffPrompt({
    uni: '立命館大学',
    courseTitle: 'ミクロ経済学Ⅰ',
    professor: '佐藤 健',
    evalBreakdown: '期末試験 70% / 小テスト 30%',
    examInfo: '期末試験（持込不可・論述あり）',
    pastTips: ['弾力性の計算が毎年出る', 'グラフのシフト説明が配点高い'],
    reviewComments: ['出席点はないが小テストを毎回出せば単位は安定'],
    question: '中間までの重要公式をまとめて',
    attachmentNames: ['lecture03.pdf'],
  });

  assert.ok(prompt.includes('立命館大学'));
  assert.ok(prompt.includes('ミクロ経済学Ⅰ（担当: 佐藤 健）'));
  assert.ok(prompt.includes('期末試験 70% / 小テスト 30%'));
  assert.ok(prompt.includes('期末試験（持込不可・論述あり）'));
  assert.ok(prompt.includes('弾力性の計算が毎年出る'));
  assert.ok(prompt.includes('小テストを毎回出せば単位は安定'));
  assert.ok(prompt.includes('lecture03.pdf'));
  assert.ok(prompt.includes('中間までの重要公式をまとめて'));

  // Deduplicates examInfo when identical to evalBreakdown and uses default question when blank
  const dedupPrompt = mod.buildTutorHandoffPrompt({
    uni: '京都大学',
    courseTitle: '線形代数学',
    professor: '田中 太郎',
    evalBreakdown: '期末試験100%',
    examInfo: '期末試験100%',
    question: '   ',
  });
  assert.equal(dedupPrompt.includes('試験・課題情報:'), false);
  assert.ok(dedupPrompt.includes('最優先で対策すべき論点'));
});

test('buildExternalAiAppUrl generates safe HTTPS URLs for ChatGPT, Gemini, Claude, and Perplexity', async () => {
  const mod = await import('../externalAiHandoff.ts');

  const shortPrompt = 'この講義の試験対策を教えて';
  const chatgptUrl = mod.buildExternalAiAppUrl('chatgpt', shortPrompt);
  assert.ok(chatgptUrl.startsWith('https://chatgpt.com/?q='));
  assert.ok(decodeURIComponent(chatgptUrl).includes(shortPrompt));

  const claudeUrl = mod.buildExternalAiAppUrl('claude', shortPrompt);
  assert.ok(claudeUrl.startsWith('https://claude.ai/new?q='));

  const perplexityUrl = mod.buildExternalAiAppUrl('perplexity', shortPrompt);
  assert.ok(perplexityUrl.startsWith('https://www.perplexity.ai/search/new?q='));

  const geminiUrl = mod.buildExternalAiAppUrl('gemini', shortPrompt);
  assert.equal(geminiUrl, 'https://gemini.google.com/app');

  // Very long prompt must be safely truncated so URL length stays within browser/intent limits
  const longPrompt = '立命館大学の試験対策メモです。'.repeat(250);
  const cappedUrl = mod.buildExternalAiAppUrl('chatgpt', longPrompt);
  assert.ok(cappedUrl.length <= 1900, `Expected capped URL <= 1900, got ${cappedUrl.length}`);
  assert.ok(decodeURIComponent(cappedUrl).endsWith('…'));
});

test('MyAiTutorPanel wires copy prompt and external AI app handoff buttons without breaking existing contracts', () => {
  const panelSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/MyAiTutorPanel.tsx'),
    'utf8'
  );
  assert.ok(panelSrc.includes('EXTERNAL_AI_APPS'));
  assert.ok(panelSrc.includes('buildTutorHandoffPrompt'));
  assert.ok(panelSrc.includes('copyTextToClipboard'));
  assert.ok(panelSrc.includes('openExternalAiApp'));
  assert.ok(panelSrc.includes('プロンプトコピー'));
  assert.ok(panelSrc.includes('自分のAIアプリで聞く'));
  assert.equal(/var\(--kn-[^)]+\)\/\d+/.test(panelSrc), false);
});

test('TimetableChapter course detail sheet uses 3 focused tabs, horizontal swipe, tutorial auto-routing, and single review modal', () => {
  const ttParent = fs.readFileSync(path.join(repoRoot, 'src/components/TimetableChapter.tsx'), 'utf8');
  const ttOverlays = fs.readFileSync(path.join(repoRoot, 'src/components/timetable/TimetableOverlays.tsx'), 'utf8');
  const courseDetail = fs.readFileSync(path.join(repoRoot, 'src/components/timetable/CourseDetailOverlay.tsx'), 'utf8');
  assert.match(ttParent, /<TimetableOverlays\b/);
  assert.match(ttOverlays, /<CourseDetailOverlay\b/);
  const ttSrc = `${ttParent}\n${ttOverlays}\n${courseDetail}`;
  assert.ok(ttSrc.includes("const COURSE_DETAIL_TABS = ['manage', 'ai', 'reviews'] as const;"));
  assert.ok(ttSrc.includes("useState<CourseDetailTab>('manage')"));
  assert.ok(ttSrc.includes('useCategorySwipe('));
  assert.ok(ttSrc.includes('{...detailTabSwipe}'));
  assert.ok(ttSrc.includes('data-community-panel=""'));
  assert.ok(ttSrc.includes("label: '管理'"));
  assert.ok(ttSrc.includes("label: 'AI対策'"));
  assert.ok(ttSrc.includes("detailTab === 'manage'"));
  assert.ok(ttSrc.includes("detailTab === 'ai'"));
  assert.ok(ttSrc.includes("detailTab === 'reviews'"));
  assert.ok(ttSrc.includes('pendingTutorialTabRef.current = targetTab'));
  assert.equal(ttSrc.includes('StarRatingPickerModal'), false);
  assert.equal(ttSrc.includes('授業評価・対策メモを投稿'), false);
});

test('MyPageOverlay My QR view renders fullscreen inside ModalPortal without gradients or theme gimmicks', () => {
  const myPageSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/MyPageOverlay.tsx'),
    'utf8'
  );
  const qrModalSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/mypage/MyPageQrModal.tsx'),
    'utf8'
  );
  assert.ok(myPageSrc.includes("import { MyPageQrModal } from '@/components/mypage/MyPageQrModal'"));
  assert.ok(myPageSrc.includes('<MyPageQrModal'));
  assert.equal((myPageSrc + qrModalSrc).includes('QR_CARD_THEMES'), false);
  assert.equal((myPageSrc + qrModalSrc).includes('createLinearGradient'), false);
  assert.ok(qrModalSrc.includes('<ModalPortal>'));
  assert.ok(qrModalSrc.includes('aria-label="マイQR"'));
  assert.ok(qrModalSrc.includes('className={`absolute inset-0 z-[80] w-full h-full flex flex-col overflow-hidden anim-fade'));
  assert.match(myPageSrc, /useSystemBarOverride\(\s*showQrModal,/);
});
