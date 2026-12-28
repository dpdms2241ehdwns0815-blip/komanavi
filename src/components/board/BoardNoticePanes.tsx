'use client';

import type { ComponentProps } from 'react';
import type { HomeBoardChapter } from '@/components/HomeBoardChapter';
import type { NoticeItem } from '@/types/komanavi';
import { AppIcon } from '@/components/AppIcon';
import { CafeteriaNoticeInteractivePanel } from '@/components/CafeteriaNoticeInteractivePanel';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { ShuttleTimetablePanel } from '@/components/ShuttleTimetablePanel';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { DEFAULT_CAFETERIA_USER_PREFS, normalizeCafeteriaNoticePayload } from '@/lib/cafeteriaPayload';
import { formatHomeNoticeSummaryCard, resolveNoticeCardLineBudget } from '@/lib/noticeEngine';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass } from '@/lib/useSwipeToClose';
import { getUniversityMeta } from '@/data/universities';

type HomeBoardChapterProps = ComponentProps<typeof HomeBoardChapter>;
export type BoardNoticeOverlayValues = {
  props: HomeBoardChapterProps;
  HOME_NOTICE_FILTER_TABS: Array<{ id: string; label: string; emoji: string }>;
  [key: string]: any;
};

export function BoardAllNoticesPane({
  values,
  inline = false,
}: {
  values: BoardNoticeOverlayValues;
  inline?: boolean;
}) {
  const {
    HOME_NOTICE_FILTER_TABS,
    allNoticesOpen,
    allNoticesSheet,
    getHomeNoticeDisplayRank,
    isUrgentNoticeTag,
    liveNowMs,
    matchesHomeNoticeFilterTab,
    noticeFilterDrag,
    noticeFilterTab,
    props,
    resolveNoticeSpotEmoji,
    setActiveNotice,
    setAllNoticesOpen,
    setNoticeFilterTab,
  } = values;

  if (!inline && !allNoticesOpen) return null;

  const list = [...props.notices]
    .filter((n: NoticeItem) => matchesHomeNoticeFilterTab(n, noticeFilterTab))
    .sort((a: NoticeItem, b: NoticeItem) => getHomeNoticeDisplayRank(a) - getHomeNoticeDisplayRank(b));

  const panel = (
    <div
      ref={inline ? undefined : allNoticesSheet.sheetRef}
      {...(inline ? {} : allNoticesSheet.bodyHandlers)}
      className={
        inline
          ? 'relative flex-1 min-h-0 h-full bg-[#FFFFFF] text-[var(--kn-text-primary)] flex flex-col overflow-hidden'
          : `${getExpandableSheetFrameClass(allNoticesSheet.isFullscreen, allNoticesSheet.hasSheetInteracted, 'h-[78dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
              allNoticesSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
            }`
      }
    >
      <div
        ref={inline ? undefined : allNoticesSheet.headerDragZoneRef}
        {...(inline ? {} : allNoticesSheet.headerHandlers)}
        className={
          inline
            ? 'px-6 pt-5 pb-4 bg-[var(--kn-surface)] border-b border-[var(--kn-border-subtle)] shrink-0'
            : 'px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none'
        }
      >
        {!inline && <SheetGrabberBar grabberProps={allNoticesSheet.grabberProps} isFullscreen={allNoticesSheet.isFullscreen} />}
        <div className="mx-auto w-full max-w-[720px]">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex items-center gap-2.5">
              {inline && (
                <span className="w-9 h-9 rounded-[12px] bg-[#EBF4FF] text-[var(--kn-brand)] flex items-center justify-center shrink-0 text-[16px]">
                  <span aria-hidden="true" className="native-emoji">📣</span>
                </span>
              )}
              <div className="min-w-0">
                <h3 className={inline ? 'text-[17px] font-bold tracking-[-0.02em] text-[var(--kn-text-primary)] truncate' : 'kn-title'}>
                  キャンパスお知らせ・学内ガイド
                </h3>
                {inline && (
                  <p className="text-[12px] text-[var(--kn-text-secondary)] mt-0.5 font-num tabular-nums">
                    全 {list.length}件 · 学食・学年暦・バス・運行情報
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => (inline ? setAllNoticesOpen(false) : allNoticesSheet.animateClose())}
              aria-label="閉じる"
              className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors kn-press"
            >
              <AppIcon name="close" className="w-4 h-4" />
            </button>
          </div>
          <div
            {...noticeFilterDrag.handlers}
            className={`${inline ? 'mt-3.5' : '-mx-4 px-4 mt-3'} flex items-center gap-1.5 overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing select-none`}
          >
            {HOME_NOTICE_FILTER_TABS.map((tab: { id: string; label: string; emoji: string }) => {
              const count = props.notices.filter((n: NoticeItem) => matchesHomeNoticeFilterTab(n, tab.id)).length;
              const active = noticeFilterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setNoticeFilterTab(tab.id)}
                  className={`px-3.5 py-1.5 rounded-full text-[12px] font-bold shrink-0 inline-flex items-center gap-1.5 transition-colors kn-press ${
                    active
                      ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] shadow-[0_2px_8px_rgba(49,130,246,0.28)]'
                      : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)]'
                  }`}
                >
                  {tab.emoji && <span aria-hidden="true" className="native-emoji text-[12px]">{tab.emoji}</span>}
                  <span>{tab.label}</span>
                  <span className="font-num text-[11px] opacity-80">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div
        ref={inline ? undefined : allNoticesSheet.scrollRef}
        className={
          inline
            ? 'flex-1 min-h-0 overflow-y-auto no-scrollbar px-6 py-5'
            : 'flex-1 overflow-y-auto no-scrollbar p-4 safe-sheet-pb space-y-2.5'
        }
      >
        <div className={inline ? 'mx-auto w-full max-w-[720px] grid grid-cols-1 xl:grid-cols-2 gap-3 kn-tablet-panel-stagger' : 'space-y-2.5'}>
          {list.length === 0 ? (
            <div className="col-span-full kn-card-subtle py-12 px-4 text-center text-[13px] text-[var(--kn-text-secondary)]">
              お知らせはまだありません
            </div>
          ) : (
            list.map((n: NoticeItem) => {
              const fallbackRight = formatNoticeRelativeDate(n.publishedAtIso || n.time, { now: liveNowMs });
              const card = formatHomeNoticeSummaryCard(n, fallbackRight);
              const lineBudget = resolveNoticeCardLineBudget(card, 'list');
              const tagColorClass = isUrgentNoticeTag(n)
                ? 'text-[var(--kn-status-danger)]'
                : 'text-[var(--kn-brand)]';
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => setActiveNotice(n)}
                  className={`kn-section-card w-full text-left px-4 py-3.5 hover:bg-[var(--kn-surface-hover)] transition-colors kn-press space-y-1.5 ${
                    inline ? 'kn-tablet-card-hover border border-[var(--kn-border-subtle)] rounded-[20px]' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${tagColorClass}`}>
                      <span aria-hidden="true" className="native-emoji text-[13px] leading-none">
                        {resolveNoticeSpotEmoji(n.tag, n.title)}
                      </span>
                      <span>{card.tag}</span>
                    </span>
                    <span className="font-num text-[11px] text-[var(--kn-text-muted)] truncate">
                      {card.headerRight}
                    </span>
                  </div>
                  <div
                    className={`text-[14px] font-bold text-[var(--kn-text-primary)] leading-[1.38] ${
                      lineBudget.titleMaxLines === 1 ? 'line-clamp-1' : 'line-clamp-2'
                    }`}
                  >
                    {card.titleLines.join(' ')}
                  </div>
                  {card.subtitleLines.length > 0 && (
                    <p
                      className={`text-[12px] text-[var(--kn-text-secondary)] leading-[1.45] ${
                        lineBudget.bodyMaxLines === 1 ? 'line-clamp-1' : 'line-clamp-2'
                      }`}
                    >
                      {card.subtitleLines.join(' ')}
                    </p>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );

  if (inline) return panel;
  return (
    <ModalPortal>
      <div ref={allNoticesSheet.overlayRef} className={getExpandableSheetOverlayClass(allNoticesSheet.isFullscreen, 'z-50')}>
        <div onClick={allNoticesSheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        {panel}
      </div>
    </ModalPortal>
  );
}

export function BoardNoticeDetailPane({
  values,
  inline = false,
}: {
  values: BoardNoticeOverlayValues;
  inline?: boolean;
}) {
  const {
    activeNotice,
    allNoticesOpen,
    customTransitInput,
    enrichedNoticeMap,
    isUrgentNoticeTag,
    liveNowMs,
    noticeDetailLoadingUrl,
    noticeSheet,
    props,
    resolveNoticeSpotEmoji,
    setActiveNotice,
    setCustomTransitInput,
    setPendingTransitAdd,
    setTransitRefreshing,
    transitRefreshing,
  } = values;

  if (!activeNotice) return null;

  const directMatch = props.notices.find((n: NoticeItem) => n.id === activeNotice.id);
  const liveCafeteriaUpgrade =
    (activeNotice.noticeKind === 'cafeteria' || activeNotice.tag === '学食') &&
    !normalizeCafeteriaNoticePayload(activeNotice.metadata)
      ? props.notices.find(
          (n: NoticeItem) =>
            (n.noticeKind === 'cafeteria' || n.campusCode === 'cafeteria') &&
            Boolean(normalizeCafeteriaNoticePayload(n.metadata))
        )
      : undefined;
  const currentNotice = liveCafeteriaUpgrade ?? directMatch ?? activeNotice;

  const panel = (
    <div
      ref={inline ? undefined : noticeSheet.sheetRef}
      {...(inline ? {} : noticeSheet.bodyHandlers)}
      className={
        inline
          ? 'relative flex-1 min-h-0 h-full bg-[#FFFFFF] text-[var(--kn-text-primary)] flex flex-col overflow-hidden'
          : `${getExpandableSheetFrameClass(noticeSheet.isFullscreen, noticeSheet.hasSheetInteracted, 'h-[82dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
              noticeSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
            }`
      }
    >
      <div
        ref={inline ? undefined : noticeSheet.headerDragZoneRef}
        {...(inline ? {} : noticeSheet.headerHandlers)}
        className={
          inline
            ? 'px-6 py-3.5 bg-[var(--kn-surface)] border-b border-[var(--kn-border-subtle)] shrink-0'
            : 'px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none'
        }
      >
        {!inline && <SheetGrabberBar grabberProps={noticeSheet.grabberProps} isFullscreen={noticeSheet.isFullscreen} />}
        <div className={inline ? 'mx-auto w-full max-w-[720px] flex items-center justify-between gap-3' : 'flex items-center justify-between gap-2'}>
          <div className="flex items-center gap-2 min-w-0">
            {inline && allNoticesOpen && (
              <button
                type="button"
                onClick={() => setActiveNotice(null)}
                aria-label="お知らせ一覧へ戻る"
                className="w-8 h-8 rounded-full hover:bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 kn-press"
              >
                <AppIcon name="chevronLeft" className="w-4 h-4" />
              </button>
            )}
            <span className={`inline-flex items-center gap-1.5 text-[12px] font-bold truncate ${inline ? 'px-3 py-1 rounded-full bg-[var(--kn-surface-subtle)]' : 'text-[var(--kn-text-primary)]'}`}>
              <span aria-hidden="true" className="native-emoji text-[14px] leading-none shrink-0">
                {resolveNoticeSpotEmoji(currentNotice.tag, currentNotice.title)}
              </span>
              <span className={`${isUrgentNoticeTag(currentNotice) ? 'text-[var(--kn-status-danger)]' : 'text-[var(--kn-brand)]'} shrink-0`}>{currentNotice.tag}</span>
              <span className="text-[var(--kn-text-muted)] shrink-0">·</span>
              <span className="font-num truncate font-semibold text-[var(--kn-text-secondary)]">
                {formatNoticeRelativeDate(currentNotice.publishedAtIso || currentNotice.time, { now: liveNowMs })}
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => (inline ? setActiveNotice(null) : noticeSheet.animateClose())}
            aria-label="閉じる"
            className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors kn-press"
          >
            <AppIcon name="close" className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        ref={inline ? undefined : noticeSheet.scrollRef}
        className={
          inline
            ? 'flex-1 min-h-0 overflow-y-auto no-scrollbar px-6 py-6'
            : 'flex-1 overflow-y-auto no-scrollbar p-4 safe-sheet-pb space-y-4'
        }
      >
        <div className={inline ? 'mx-auto w-full max-w-[720px] space-y-4' : 'space-y-4'}>
          {(() => {
            const enriched = currentNotice.sourceUrl ? enrichedNoticeMap[currentNotice.sourceUrl] : undefined;
            const isCafeteriaNotice =
              currentNotice.noticeKind === 'cafeteria' || currentNotice.tag === '学食';
            const isShuttleNotice =
              currentNotice.noticeKind === 'shuttle' ||
              (!currentNotice.tag.includes('交通') &&
                (currentNotice.tag.includes('バス') || /シャトル|連絡バス|学内バス/.test(currentNotice.title)));
            const fullTitleRaw = enriched?.title || currentNotice.title;
            const fullTitle = isCafeteriaNotice
              ? fullTitleRaw.replace(/^【(?:学食|生協食堂)】\s*/, '').trim() || fullTitleRaw
              : isShuttleNotice
                ? fullTitleRaw
                    .replace(/^【(?:シャトルバス|連絡バス|学内バス)】\s*/, '')
                    .replace(/（(?:平日|土曜|日曜・祝日|休日)ダイヤ）/g, '')
                    .trim() || fullTitleRaw
                : fullTitleRaw;
            const rawDetail = (enriched?.detail || currentNotice.detail || '').replace(/\s+/g, ' ').trim();
            const isGenericCafeteriaFallback =
              isCafeteriaNotice &&
              (/(?:公式(?:生協|案内)?ページで確認できます|公式サイトで確認できます)/.test(rawDetail) ||
                /^対象食堂\s*\(\d+店舗\)/.test(rawDetail) ||
                /^本日の食堂営業時間[:：]/.test(rawDetail));
            const hasStructuredCafeteriaMenus =
              isCafeteriaNotice &&
              Boolean(
                normalizeCafeteriaNoticePayload(currentNotice.metadata)?.halls.some(
                  (h) => h.items.length > 0
                )
              );
            const isConvenienceNotice =
              isCafeteriaNotice ||
              currentNotice.noticeKind === 'academic_calendar' ||
              currentNotice.noticeKind === 'shuttle' ||
              currentNotice.noticeKind === 'campus_life';
            const isUniversityOrAcademic =
              !isConvenienceNotice &&
              (currentNotice.category === 'university' ||
                currentNotice.tag.includes('大学') ||
                currentNotice.tag === '重要');
            const hasDistinctBody = rawDetail.length > 0 && rawDetail !== fullTitle.trim();
            const rawFullDetail = enriched?.detail || currentNotice.detail || '';
            const cleanedShuttleDetail = isShuttleNotice
              ? rawFullDetail
                  .split(/\r?\n/)
                  .filter((line: string) => !/^本日の運行区分目安\s*[:：]/.test(line.trim()))
                  .join('\n')
                  .trim()
              : rawFullDetail;
            const excerptDetail = hasStructuredCafeteriaMenus || isGenericCafeteriaFallback
              ? ''
              : isUniversityOrAcademic
                ? hasDistinctBody
                  ? rawDetail.length > 100
                    ? `${rawDetail.slice(0, 100)}…`
                    : rawDetail
                  : ''
                : cleanedShuttleDetail;
            const isLoadingDetail = Boolean(
              currentNotice.sourceUrl && noticeDetailLoadingUrl === currentNotice.sourceUrl
            );
            if (isShuttleNotice && !currentNotice.important) {
              return null;
            }
            return (
              <div className={inline ? 'rounded-[22px] bg-[#FFFFFF] border border-[#E8ECF2] p-5 flex items-start gap-3.5 shadow-[0_2px_12px_rgba(17,24,39,0.03)] kn-tablet-fade-up' : ''}>
                {inline && (
                  <span className="w-11 h-11 rounded-[14px] bg-[#EBF4FF] flex items-center justify-center shrink-0 text-[20px] kn-tablet-kpi-pop" aria-hidden="true">
                    <span className="native-emoji">{resolveNoticeSpotEmoji(currentNotice.tag, currentNotice.title)}</span>
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <h3 className={inline ? 'kn-readable whitespace-pre-line text-[18px] font-extrabold tracking-[-0.02em] leading-[1.4]' : 'kn-readable whitespace-pre-line text-[16px] font-bold leading-[1.4]'}>
                    {fullTitle}
                  </h3>
                  {isLoadingDetail ? (
                    <SkeletonLoader variant="noticeDetail" />
                  ) : excerptDetail ? (
                    <p className={`text-[var(--kn-text-secondary)] mt-2 whitespace-pre-line ${inline ? 'text-[13.5px] leading-[1.7]' : 'text-[13px] leading-[1.65]'}`}>
                      {excerptDetail}
                    </p>
                  ) : null}
                </div>
              </div>
            );
          })()}

          {(currentNotice.noticeKind === 'cafeteria' || currentNotice.tag === '学食') && (
            <div className={inline ? 'rounded-[24px] bg-[#FFFFFF] border border-[#E8ECF2] p-5 shadow-[0_2px_12px_rgba(17,24,39,0.03)] kn-tablet-fade-up' : ''}>
              <CafeteriaNoticeInteractivePanel
                uni={props.uni}
                userId={props.userId}
                assignedCampus={props.assignedCampus}
                isGuest={props.isGuest}
                notice={currentNotice}
                cafeteriaPrefs={props.cafeteriaPrefs ?? DEFAULT_CAFETERIA_USER_PREFS}
                onChangeCafeteriaPrefs={props.onChangeCafeteriaPrefs}
                onRequireAuthGate={props.onRequireAuthGate}
                onToast={props.onToast}
              />
            </div>
          )}

          {(currentNotice.noticeKind === 'shuttle' ||
            currentNotice.tag.includes('バス') ||
            /シャトル|連絡バス|学内バス/.test(currentNotice.title)) && (
            <div className={inline ? 'rounded-[22px] bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] p-4 shadow-[0_2px_10px_rgba(17,24,39,0.03)]' : ''}>
              <ShuttleTimetablePanel
                uni={props.uni}
                campusName={props.assignedCampus}
              />
            </div>
          )}

          {(currentNotice.category === 'transit' || currentNotice.tag.includes('交通')) && (
            (() => {
              const uniMeta = getUniversityMeta(props.uni);
              const focusCamp =
                (props.assignedCampus && uniMeta.campuses.find((c) => c.name === props.assignedCampus)) ??
                uniMeta.campuses[0];
              if (!focusCamp) return null;
              const campStations = Array.from(
                new Set([focusCamp.station, ...(focusCamp.nearbyStations ?? [])].filter(Boolean))
              );
              const campLines = Array.from(new Set((focusCamp.railLines ?? []).filter(Boolean)));
              const favStations = props.favoriteStations ?? [];
              const favLines = props.favoriteLines ?? [];
              const totalFavs = favStations.length + favLines.length;
              return (
                <div className={inline ? 'rounded-[22px] bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] p-5 shadow-[0_2px_10px_rgba(17,24,39,0.03)] space-y-3.5' : 'kn-card-subtle p-4 space-y-3'}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[14px] font-bold text-[var(--kn-text-primary)]">
                          お気に入り駅・路線
                        </span>
                        <span className="crayon-yellow-badge px-2 py-0.5 kn-tag">
                          {focusCamp.name}
                        </span>
                        {totalFavs > 0 && (
                          <span className="font-num px-2 py-0.5 kn-tag kn-transit-star">
                            ★ {totalFavs}件
                          </span>
                        )}
                      </div>
                    </div>
                    {props.onRefreshTransit && (
                      <button
                        type="button"
                        disabled={transitRefreshing}
                        onClick={() => {
                          setTransitRefreshing(true);
                          Promise.resolve(props.onRefreshTransit?.()).finally(() => {
                            setTransitRefreshing(false);
                          });
                        }}
                        className={`px-3 py-1.5 kn-control text-[11px] font-bold text-[var(--kn-text-primary)] shrink-0 kn-press ${
                          inline
                            ? 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)]'
                            : 'bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] hover:bg-[var(--kn-surface-hover)] shadow-[0_1px_2px_rgba(25,31,40,0.04)]'
                        }`}
                      >
                        {transitRefreshing ? '更新中...' : '更新'}
                      </button>
                    )}
                  </div>

                  <div className="space-y-2 pt-2.5 border-t border-[var(--kn-border-subtle)]">
                    <div className="text-[11px] font-bold text-[var(--kn-text-secondary)] flex items-center gap-1">
                      <AppIcon name="pinOutline" className="w-3.5 h-3.5 text-[var(--kn-text-primary)]" />
                      <span>利用駅</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {campStations.map((st) => {
                        const activeFav = favStations.includes(st);
                        return (
                          <button
                            key={`${focusCamp.code}_st_${st}`}
                            type="button"
                            onClick={() => {
                              if (activeFav) {
                                props.onToggleFavoriteStation?.(st);
                              } else {
                                setPendingTransitAdd({ kind: 'station', value: st });
                              }
                            }}
                            className={`px-3 py-1.5 kn-control text-[12px] font-semibold kn-press inline-flex items-center gap-1 transition-colors ${
                              activeFav
                                ? 'kn-transit-star'
                                : inline
                                  ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                                  : 'bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] shadow-[0_1px_2px_rgba(25,31,40,0.04)]'
                            }`}
                          >
                            <AppIcon name="star" className={`w-3 h-3 ${activeFav ? '' : 'text-[var(--kn-text-muted)]'}`} />
                            <span>{st}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2 pt-2.5 border-t border-[var(--kn-border-subtle)]">
                    <div className="text-[11px] font-bold text-[var(--kn-text-secondary)] flex items-center gap-1">
                      <AppIcon name="train" className="w-3.5 h-3.5 text-[var(--kn-text-primary)]" />
                      <span>対象路線</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {campLines.map((ln) => {
                        const activeFav = favLines.includes(ln);
                        return (
                          <button
                            key={`${focusCamp.code}_ln_${ln}`}
                            type="button"
                            onClick={() => {
                              if (activeFav) {
                                props.onToggleFavoriteLine?.(ln);
                              } else {
                                setPendingTransitAdd({ kind: 'line', value: ln });
                              }
                            }}
                            className={`px-3 py-1.5 kn-control text-[12px] font-semibold kn-press inline-flex items-center gap-1 transition-colors ${
                              activeFav
                                ? 'kn-transit-star'
                                : inline
                                  ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                                  : 'bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] shadow-[0_1px_2px_rgba(25,31,40,0.04)]'
                            }`}
                          >
                            <AppIcon name="star" className={`w-3 h-3 ${activeFav ? '' : 'text-[var(--kn-text-muted)]'}`} />
                            <span>{ln}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {props.onAddCustomTransitFavorite && (
                    <div className="pt-2.5 border-t border-[var(--kn-border-subtle)] flex items-center gap-2">
                      <input
                        type="text"
                        value={customTransitInput}
                        onChange={(e) => setCustomTransitInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter') return;
                          e.preventDefault();
                          const clean = customTransitInput.trim();
                          if (!clean) return;
                          setPendingTransitAdd({
                            kind: clean.endsWith('駅') ? 'station' : 'line',
                            value: clean,
                          });
                        }}
                        placeholder="駅・路線を追加"
                        className={`flex-1 min-w-0 kn-control px-3.5 py-2 text-[12px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--kn-border-focus)] ${
                          inline
                            ? 'bg-[var(--kn-surface-subtle)]'
                            : 'bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)]'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const clean = customTransitInput.trim();
                          if (!clean) return;
                          setPendingTransitAdd({
                            kind: clean.endsWith('駅') ? 'station' : 'line',
                            value: clean,
                          });
                        }}
                        className="px-4 py-2 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 kn-press"
                      >
                        追加
                      </button>
                    </div>
                  )}
                </div>
              );
            })()
          )}

          {(() => {
            const rawPortalUrl = currentNotice.sourceUrl?.trim();
            const fallbackUniUrl =
              currentNotice.category === 'university' || currentNotice.tag.includes('大学')
                ? getUniversityMeta(props.uni).syllabusUrl
                : null;
            const targetUrl =
              rawPortalUrl && /^https?:\/\//i.test(rawPortalUrl)
                ? rawPortalUrl
                : fallbackUniUrl && /^https?:\/\//i.test(fallbackUniUrl)
                  ? fallbackUniUrl
                  : null;
            const hasCourseAction = Boolean(
              props.onApplyNoticeCourseStatus &&
                ((currentNotice.matchedCourseId && currentNotice.noticeAction) ||
                  (currentNotice.category === 'course' &&
                    !currentNotice.id.startsWith('fallback_course_summary_') &&
                    !currentNotice.id.startsWith('local_course_absence_')) ||
                  (currentNotice.category === 'university' &&
                    /(?:休講|補講|教室変更|講義室変更)/.test(`${currentNotice.title} ${currentNotice.detail}`)))
            );
            if (!targetUrl && !hasCourseAction) return null;
            return (
              <div className="flex flex-wrap gap-2.5 pt-1">
                {hasCourseAction && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = currentNotice;
                      setActiveNotice(null);
                      props.onApplyNoticeCourseStatus?.(target);
                    }}
                    className="flex-1 min-w-[160px] h-11 px-4 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors kn-press"
                  >
                    {currentNotice.noticeAction === 'cancelled'
                      ? '時間割に休講を反映'
                      : currentNotice.noticeAction === 'makeup'
                        ? '時間割に補講を反映'
                        : currentNotice.noticeAction === 'room_change'
                          ? '教室変更を時間割に反映'
                          : '時間割に反映'}
                  </button>
                )}
                {targetUrl && (
                  <a
                    href={targetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`flex-1 min-w-[160px] h-11 px-4 rounded-[var(--kn-radius-md)] text-[13px] font-bold flex items-center justify-center transition-colors kn-press ${
                      hasCourseAction
                        ? 'bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)]'
                        : 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] shadow-[0_6px_16px_rgba(49,130,246,0.28)]'
                    }`}
                  >
                    {currentNotice.category === 'transit'
                      ? '運行情報サイトを見る ↗'
                      : currentNotice.noticeKind === 'cafeteria'
                        ? '生協・食堂ページを見る ↗'
                        : currentNotice.noticeKind === 'academic_calendar'
                          ? '公式学年暦を開く ↗'
                          : currentNotice.noticeKind === 'shuttle'
                            ? 'バス・アクセス案内を開く ↗'
                            : currentNotice.noticeKind === 'campus_life'
                              ? '公式ページを開く ↗'
                              : '大学サイトを開く ↗'}
                  </a>
                )}
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );

  if (inline) return panel;
  return (
    <ModalPortal>
      <div ref={noticeSheet.overlayRef} className={getExpandableSheetOverlayClass(noticeSheet.isFullscreen, 'z-50')}>
        <div onClick={noticeSheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        {panel}
      </div>
    </ModalPortal>
  );
}
