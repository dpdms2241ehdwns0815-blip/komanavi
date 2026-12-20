'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import { AppIcon } from '@/components/AppIcon';
import {
  buildSampleTimetableImageDataUrl,
  SAMPLE_TIMETABLE_IMAGE_SIZE,
  compressImageFileToDataUrl,
  extractTextFromPdfFile,
  extractTimetableFromDataUrl,
  parseTimetableFromText,
  renderPdfFirstPageToDataUrl,
  type ParsedCourseDraft,
  type TimetableVisionPerf,
} from '@/lib/timetableParser';
import { loadPrioritizedCatalogForUniversity } from '@/lib/timetableMatcher';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import type { ByokAiProvider, UniversityName } from '@/types/komanavi';

type CatalogLoadResult = Awaited<ReturnType<typeof loadPrioritizedCatalogForUniversity>>;

interface TimetableImportImageFormProps {
  uni: UniversityName;
  tutorialActive: boolean;
  busy: boolean;
  busyDots: string;
  statusNote: string | null;
  setBusy: (busy: boolean) => void;
  setStatusNote: (note: string | null) => void;
  setRawText: (text: string) => void;
  onShowTextTab: () => void;
  getOrStartCatalogLoad: () => Promise<CatalogLoadResult>;
  runMatchingPipeline: (
    drafts: ParsedCourseDraft[],
    sourceNote: string,
    perfCtx?: {
      startedAtMs: number;
      visionPerf?: TimetableVisionPerf;
      preloadedCatalog?: CatalogLoadResult;
    }
  ) => Promise<void>;
  onSampleCourses: (courses: ParsedCourseDraft[]) => void;
  byokAiProvider: ByokAiProvider;
  byokApiKey: string;
  userEmail?: string;
}

export function TimetableImportImageForm({
  uni,
  tutorialActive,
  busy,
  busyDots,
  statusNote,
  setBusy,
  setStatusNote,
  setRawText,
  onShowTextTab,
  getOrStartCatalogLoad,
  runMatchingPipeline,
  onSampleCourses,
  byokAiProvider,
  byokApiKey,
  userEmail,
}: TimetableImportImageFormProps) {
  const [samplePreviewOpen, setSamplePreviewOpen] = useState(false);
  useEffect(() => {
    const closePreview = () => setSamplePreviewOpen(false);
    const onTutorialSubaction = (ev: Event) => {
      const detail = (ev as CustomEvent<{ stepId?: string; targetId?: string }>).detail;
      if (detail?.targetId === 'tutorial-import-sample-btn' || detail?.stepId === '__tutorial_end__') {
        setSamplePreviewOpen(false);
      }
    };
    window.addEventListener('komanavi-tutorial-sample-back', closePreview);
    window.addEventListener('komanavi-tutorial-subaction', onTutorialSubaction);
    window.addEventListener('komanavi-tutorial-recover', onTutorialSubaction);
    return () => {
      window.removeEventListener('komanavi-tutorial-sample-back', closePreview);
      window.removeEventListener('komanavi-tutorial-subaction', onTutorialSubaction);
      window.removeEventListener('komanavi-tutorial-recover', onTutorialSubaction);
    };
  }, []);
  const [samplePreviewUrl, setSamplePreviewUrl] = useState<string | null>(null);

  const handleRunSampleImageDemo = async () => {
    if (!samplePreviewUrl || busy) return;
    setBusy(true);
    setStatusNote(null);
    try {
      const result = await extractTimetableFromDataUrl(samplePreviewUrl, undefined, { sample: true });
      onSampleCourses(result.courses);
      setStatusNote(`サンプル結果 · ${result.courses.length}件`);
      setSamplePreviewOpen(false);
      if (tutorialActive) window.dispatchEvent(new Event('komanavi-tutorial-sample-read-done'));
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const startedAtMs = performance.now();
    setBusy(true);
    setSamplePreviewUrl(null);
    setStatusNote(null);

    try {
      const byokOpt = byokApiKey.trim() ? { provider: byokAiProvider, apiKey: byokApiKey } : undefined;
      // Launch catalog load immediately in parallel with image preprocessing & Vision extraction
      const catalogPromise = getOrStartCatalogLoad();

      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        const [text, catRes] = await Promise.all([
          extractTextFromPdfFile(file).catch(() => ''),
          catalogPromise,
        ]);
        const parsed = parseTimetableFromText(text);
        setRawText(text.slice(0, 1800));
        if (parsed.length > 0) {
          await runMatchingPipeline(
            parsed,
            `PDFから${parsed.length}件の授業を読み取りました`,
            { startedAtMs, preloadedCatalog: catRes }
          );
        } else {
          const pageImg = await renderPdfFirstPageToDataUrl(file);
          const vis = await extractTimetableFromDataUrl(pageImg ?? '', byokOpt, { userEmail });
          if (vis.courses.length > 0) {
            await runMatchingPipeline(
              vis.courses,
              `PDFから${vis.courses.length}件の授業を読み取りました`,
              { startedAtMs, visionPerf: vis.perf, preloadedCatalog: catRes }
            );
          } else {
            if (text.trim().length > 0) onShowTextTab();
            setStatusNote(vis.error ?? 'PDFを読み取れませんでした。テキスト貼付を試してください');
          }
        }
      } else {
        const visionPromise = compressImageFileToDataUrl(file, 1600)
          .catch(() => '')
          .then((dataUrl) =>
            extractTimetableFromDataUrl(dataUrl, byokOpt, { userEmail })
          );
        const [res, catRes] = await Promise.all([visionPromise, catalogPromise]);
        await runMatchingPipeline(
          res.courses,
          res.courses.length > 0
            ? res.source === 'user-byok-vision'
              ? `${byokAiProvider === 'gemini' ? 'Gemini' : 'OpenAI'}で${res.courses.length}件の授業を読み取りました`
              : `${res.courses.length}件の授業を読み取りました`
            : res.error ?? '授業を読み取れませんでした',
          { startedAtMs, visionPerf: res.perf, preloadedCatalog: catRes }
        );
      }
    } catch {
      setStatusNote('読み込めませんでした。別の画像かテキスト貼付を試してください');
    } finally {
      setBusy(false);
    }
  };

  return (
                <div className="space-y-2.5">
                  <label hidden={tutorialActive} className={`min-h-[44px] min-w-[44px] ${tutorialActive ? "hidden" : "flex flex-col items-center"} p-5 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] cursor-pointer text-center gap-2 transition-colors kn-press ${busy ? 'pointer-events-none opacity-85' : ''}`}>
                    <div className="w-10 h-10 rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] flex items-center justify-center text-[var(--kn-text-primary)]">
                      <AppIcon name="camera" className="w-4 h-4" />
                    </div>
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                      {busy ? (
                        <span className="inline-flex items-center justify-center whitespace-nowrap max-w-full">
                          <span className="whitespace-nowrap">AI解析・シラバス照合中</span>
                          <span
                            aria-hidden="true"
                            className="inline-block w-[3ch] shrink-0 whitespace-nowrap text-left font-mono"
                          >
                            {busyDots}
                          </span>
                        </span>
                      ) : (
                        '時間割スクショ・登録画面PDFを選択'
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--kn-text-secondary)]">
                      JPG / PNG / PDF対応 · 画像は外部に公開されません
                    </div>
                    <input
                      type="file"
                      accept={`${UNIVERSAL_IMAGE_ACCEPT},.pdf,application/pdf`}
                      disabled={busy}
                      className="hidden"
                      onChange={handleFileUpload}
                    />
                  </label>

                  {tutorialActive && (
                    <button
                      type="button"
                      data-tutorial-target="tutorial-import-sample-btn"
                      disabled={busy}
                      onClick={() => {
                        setStatusNote(null);
                        setSamplePreviewUrl(buildSampleTimetableImageDataUrl(uni || '大学ポータル'));
                        setSamplePreviewOpen(true);
                      }}
                      className="min-h-[44px] w-full py-2.5 px-4 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[13px] font-bold text-[var(--kn-text-primary)] flex items-center justify-between gap-2 transition-colors kn-press smooth-tap"
                    >
                      <span className="inline-flex items-center gap-2 text-left">
                        <AppIcon name="sparkles" className="w-4 h-4 shrink-0 text-[var(--kn-brand)]" />
                        <span>サンプルで試す</span>
                      </span>
                      <AppIcon name="chevronRight" className="w-4 h-4 shrink-0 text-[var(--kn-text-muted)]" />
                    </button>
                  )}

                  {tutorialActive && samplePreviewOpen && samplePreviewUrl && (
                    <div data-no-sheet-drag role="dialog" aria-modal="true" aria-label="サンプル時間割" className="ocr-dialog-scrim kn-overlay-scrim tutorial-mask-reveal">
                      <div className="ocr-dialog-panel tutorial-popup-spring">
                      <div className="flex items-center justify-between gap-2 px-0.5">
                        <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                          サンプル時間割
                        </div>
                        <span className="text-[11px] font-semibold text-[var(--kn-brand)] whitespace-nowrap">
                          「読み取る」をタップして体験
                        </span>
                      </div>
                      <Image
                        src={samplePreviewUrl}
                        alt="サンプル時間割"
                        {...SAMPLE_TIMETABLE_IMAGE_SIZE}
                        className="w-full h-auto max-h-[52dvh] object-contain rounded-[var(--kn-radius-sm)] border border-[var(--kn-border-subtle)]"
                      />
                      {statusNote && <p role="status" className="text-[13px] text-[var(--kn-text-secondary)]">{statusNote}</p>}
                      <div className="flex items-center justify-end gap-2">
                        <button type="button" data-tutorial-sample-back disabled={busy} onClick={() => setSamplePreviewOpen(false)} className="min-w-[44px] min-h-[40px] px-3.5 rounded-[var(--kn-radius-sm)] text-[13px] font-semibold text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-subtle)] transition-colors whitespace-nowrap kn-press smooth-tap">閉じる</button>
                        <button type="button" data-tutorial-target="tutorial-import-sample-read" disabled={busy} onClick={() => void handleRunSampleImageDemo()} className="min-w-[44px] min-h-[40px] kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] px-5 text-[13px] font-bold text-[var(--kn-brand-ink)] inline-flex items-center justify-center whitespace-nowrap transition-colors kn-press smooth-tap tutorial-next-bounce">
                          {busy ? (
                            <>
                              <span className="whitespace-nowrap">読み取り中</span>
                              <span
                                aria-hidden="true"
                                className="inline-block w-[3ch] shrink-0 whitespace-nowrap text-left font-mono"
                              >
                                {busyDots}
                              </span>
                            </>
                          ) : (
                            '読み取る'
                          )}
                        </button>
                      </div>
                      </div>
                    </div>
                  )}
                </div>
  );
}
