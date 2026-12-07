'use client';

import React, { useEffect, useRef, useState } from 'react';
import { LEGAL_DOCUMENTS, type LegalDocTab } from '@/data/legalDocuments';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';

interface LegalCenterModalProps {
  initialTab?: LegalDocTab;
  initialReportTarget?: string | null;
  onClose: () => void;
  onSubmitTakedown?: (payload: {
    category: string;
    target: string;
    detail: string;
    contactEmail: string;
  }) => void;
}

const TABS: { id: LegalDocTab; label: string }[] = [
  { id: 'terms', label: '利用規約' },
  { id: 'privacy', label: 'プライバシー' },
  { id: 'copyright', label: '著作権・商標' },
  { id: 'safety', label: '安全ガイド' },
  { id: 'official', label: '大学公式窓口' },
];

export function LegalCenterModal({
  initialTab = 'terms',
  initialReportTarget = null,
  onClose,
  onSubmitTakedown,
}: LegalCenterModalProps) {
  const [tab, setTab] = useState<LegalDocTab>(initialTab);
  const [showTakedownForm, setShowTakedownForm] = useState(Boolean(initialReportTarget));
  const [category, setCategory] = useState('著作権・試験問題/教材の削除依頼');
  const [target, setTarget] = useState(initialReportTarget ?? '');
  const [detail, setDetail] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const swipe = useExpandableSheet({ onClose });
  const tabBarRef = useRef<HTMLDivElement | null>(null);
  const tabDragRef = useRef<{
    active: boolean;
    startX: number;
    scrollLeft: number;
    moved: boolean;
  }>({ active: false, startX: 0, scrollLeft: 0, moved: false });
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const el = tabBarRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const handleTabBarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || e.button !== 0) return;
    const el = tabBarRef.current;
    if (!el) return;
    dragCleanupRef.current?.();
    tabDragRef.current = {
      active: true,
      startX: e.clientX,
      scrollLeft: el.scrollLeft,
      moved: false,
    };

    const onPointerMove = (moveEvent: PointerEvent) => {
      const drag = tabDragRef.current;
      const bar = tabBarRef.current;
      if (!drag.active || !bar) return;
      const dx = moveEvent.clientX - drag.startX;
      if (Math.abs(dx) > 4) drag.moved = true;
      if (drag.moved) {
        bar.scrollLeft = drag.scrollLeft - dx;
      }
    };

    const cleanup = () => {
      tabDragRef.current.active = false;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      dragCleanupRef.current = null;
    };

    const onPointerEnd = () => {
      cleanup();
      if (tabDragRef.current.moved) {
        setTimeout(() => {
          tabDragRef.current.moved = false;
        }, 0);
      }
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
  };

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialReportTarget) {
      setTarget(initialReportTarget);
      setShowTakedownForm(true);
    }
  }, [initialReportTarget]);

  const doc = LEGAL_DOCUMENTS[tab];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!target.trim() || !detail.trim()) return;
    onSubmitTakedown?.({
      category,
      target: target.trim(),
      detail: detail.trim(),
      contactEmail: contactEmail.trim(),
    });
    setSubmittedRef(`REQ-${Date.now().toString().slice(-6)}`);
    setDetail('');
  };

  return (
    <ModalPortal>
      <div ref={swipe.overlayRef} className={getExpandableSheetOverlayClass(swipe.isFullscreen, 'z-50')}>
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/35 anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.bodyHandlers}
          className={`${getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'h-[88dvh] sm:h-[780px]')} shadow-xl`}
        >
          <div
            ref={swipe.headerDragZoneRef}
            {...swipe.headerHandlers}
            className="p-4 pb-3 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[15.5px] font-bold text-[#111111]">法務・著作権・安全センター</h3>
                <p className="text-[10.5px] text-[#71717A] truncate">法令遵守・送信防止措置・大学公式連携</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px] shrink-0 hover:text-[#111111] transition"
              >
                ✕
              </button>
            </div>

            <div
              ref={tabBarRef}
              data-no-sheet-drag="true"
              onPointerDown={handleTabBarPointerDown}
              onTouchStart={(e) => e.stopPropagation()}
              onTouchMove={(e) => e.stopPropagation()}
              onClickCapture={(e) => {
                if (tabDragRef.current.moved) {
                  e.preventDefault();
                  e.stopPropagation();
                  tabDragRef.current.moved = false;
                }
              }}
              style={{ touchAction: 'pan-x', WebkitOverflowScrolling: 'touch' }}
              className="mt-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar select-none cursor-grab active:cursor-grabbing pr-2"
            >
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={(e) => {
                    setTab(t.id);
                    setShowTakedownForm(false);
                    e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                  }}
                  className={`px-2.5 py-1.5 rounded-full text-[10.5px] font-semibold border shrink-0 transition ${
                    !showTakedownForm && tab === t.id
                      ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                      : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A] hover:text-[#111111]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
              <button
                type="button"
                onClick={(e) => {
                  setShowTakedownForm(true);
                  e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                }}
                className={`px-2.5 py-1.5 rounded-full text-[10.5px] font-semibold border shrink-0 transition ${
                  showTakedownForm
                    ? 'bg-[#EF4444] border-[#EF4444] text-[#FFFFFF]'
                    : 'bg-[#FFFFFF] border-[#EF4444]/40 text-[#EF4444]'
                }`}
              >
                権利侵害・訂正申告
              </button>
            </div>
          </div>

          <div ref={swipe.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] space-y-3">
            {!showTakedownForm ? (
              <>
                <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-bold text-[#111111]">{doc.title}</span>
                    <span className="font-num text-[9.5px] text-[#71717A] shrink-0">{doc.updatedAt}</span>
                  </div>
                  <p className="text-[11.5px] text-[#71717A] leading-relaxed">{doc.summary}</p>
                </div>

                {doc.sections.map((sec) => (
                  <div key={sec.heading} className="p-3.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-1.5">
                    <h4 className="text-[12.5px] font-bold text-[#111111]">{sec.heading}</h4>
                    <p className="text-[12px] text-[#111111]/85 leading-relaxed">{sec.body}</p>
                  </div>
                ))}

                <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11.5px] font-bold text-[#111111]">著作権削除・誤情報訂正・ロゴ修正のご請求</div>
                    <div className="text-[10.5px] text-[#71717A]">権利者・大学法人・在学生の方はこちらから送信できます</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowTakedownForm(true)}
                    className="px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold shrink-0"
                  >
                    申告フォーム ›
                  </button>
                </div>
              </>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3">
                <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7]">
                  <div className="text-[13px] font-bold text-[#111111]">
                    送信防止措置・著作権侵害申告・情報訂正フォーム
                  </div>
                  <p className="text-[11px] text-[#71717A] mt-1 leading-relaxed">
                    著作権法およびプロバイダ責任制限法に基づき、対象ページ・該当箇所を確認次第、迅速に非表示・訂正対応を実施します。
                  </p>
                </div>

                {submittedRef && (
                  <div className="p-3.5 rounded-2xl bg-[#10B981]/10 border border-[#10B981]/30 text-[11.5px] text-[#111111] space-y-1">
                    <div className="font-bold">受付完了 · {submittedRef}</div>
                    <div className="text-[#71717A]">
                      申告内容を記録しました。運営・法務確認の上、対象箇所の停止または訂正を行います。
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-[#71717A] mb-1">申告区分</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2.5 text-[12px] font-semibold"
                  >
                    <option value="著作権・試験問題/教材の削除依頼">著作権・試験問題/教材の削除依頼</option>
                    <option value="大学公式ロゴ・商標表記の変更依頼">大学公式ロゴ・商標表記の変更依頼</option>
                    <option value="シラバス/AI要約の誤情報訂正依頼">シラバス/AI要約の誤情報訂正依頼</option>
                    <option value="個人情報・プライバシー侵害/削除依頼">個人情報・プライバシー侵害/削除依頼</option>
                    <option value="大学公式アカウント申請">大学公式アカウント認証・登録相談</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#71717A] mb-1">対象画面 / 講義コード / 投稿</label>
                  <input
                    type="text"
                    required
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                    placeholder="例: 講義コード LAW1010 / 投稿タイトル / 大学名"
                    className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2 text-[12.5px] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#71717A] mb-1">申告理由・侵害内容・訂正箇所</label>
                  <textarea
                    rows={4}
                    required
                    value={detail}
                    onChange={(e) => setDetail(e.target.value)}
                    placeholder="権利関係の根拠、削除または訂正を希望する具体的箇所をご記入ください..."
                    className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2.5 text-[12.5px] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111] resize-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#71717A] mb-1">ご連絡先メール · 任意</label>
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="legal@university.ac.jp"
                    className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2 text-[12.5px] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111]"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold active:scale-[0.98] transition"
                >
                  法務窓口へ送信する
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
