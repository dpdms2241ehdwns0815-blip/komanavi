'use client';

import React from 'react';
import { AppIcon } from '@/components/AppIcon';
import { getCampusConvenienceSource } from '@/data/campusConvenienceSources';
import {
  formatShuttleCountdown,
  getNextShuttleDeparturesForUniversity,
} from '@/lib/campusShuttleTimetable';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { formatHomeNoticeSummaryCard, resolveNoticeCardLineBudget } from '@/lib/noticeEngine';
import type { NoticeItem, UniversityName } from '@/types/komanavi';

interface HomeNoticeStripProps {
  uni: UniversityName;
  notices: NoticeItem[];
  assignedCampus?: string;
  liveNowMs: number;
  noticeScrollRef: React.RefObject<HTMLDivElement | null>;
  hStripDidDragRef: { current: boolean };
  startHScrollDrag: React.PointerEventHandler<HTMLDivElement>;
  moveHScrollDrag: React.PointerEventHandler<HTMLDivElement>;
  endHScrollDrag: React.PointerEventHandler<HTMLDivElement>;
  setActiveNotice: (notice: NoticeItem) => void;
  setNoticeFilterTab: (tab: 'all') => void;
  setAllNoticesOpen: (open: boolean) => void;
  getHomeNoticeDisplayRank: (notice: NoticeItem) => number;
  resolveNoticeSpotEmoji: (tag?: string | null, title?: string | null) => string;
}

function isDisruptionNotice(notice: NoticeItem): boolean {
  const tagAndTitle = `${notice.tag ?? ''} ${notice.title ?? ''}`;
  if (tagAndTitle.includes('履修中') || tagAndTitle.includes('登録中の時間割')) {
    return false;
  }
  const fullText = `${tagAndTitle} ${notice.detail ?? ''}`;
  return /遅延|運休|見合わせ|運転見合わせ|大幅遅れ|休講|教室変更|出席注意|緊急|臨時休校|台風|警報/.test(fullText);
}

export function HomeNoticeStrip({
  uni, notices, assignedCampus, liveNowMs, noticeScrollRef, hStripDidDragRef,
  startHScrollDrag, moveHScrollDrag, endHScrollDrag, setActiveNotice,
  setNoticeFilterTab, setAllNoticesOpen, getHomeNoticeDisplayRank, resolveNoticeSpotEmoji,
}: HomeNoticeStripProps) {
  const convenienceNoticeKinds = new Set([
    'cafeteria',
    'academic_calendar',
    'shuttle',
    'campus_life',
  ]);
  const stripNotices = [...notices]
    .filter((n) => {
      if (n.important) return true;
      if (n.noticeKind && convenienceNoticeKinds.has(n.noticeKind)) return false;
      return !/^【(?:学食|生協食堂|学年暦|学事予定|シャトルバス|連絡バス|学内バス|図書館|開館時間|学生生活|キャンパス案内)】/.test(
        n.title ?? ''
      );
    })
    .sort((a, b) => getHomeNoticeDisplayRank(a) - getHomeNoticeDisplayRank(b));

  const convSource = getCampusConvenienceSource(uni);
  const findShortcutNotice = (
    kind: 'cafeteria' | 'academic_calendar' | 'shuttle' | 'campus_life',
    fallbackRe: RegExp
  ) =>
    notices.find(
      (n) => n.noticeKind === kind || fallbackRe.test(`${n.tag ?? ''} ${n.title ?? ''}`)
    );

  const cafeteriaNotice = findShortcutNotice('cafeteria', /学食|食堂/);
  const calendarNotice = findShortcutNotice('academic_calendar', /学年暦|学事予定/);
  const shuttleNotice = findShortcutNotice('shuttle', /シャトルバス|連絡バス|学内バス/);
  const libraryNotice = findShortcutNotice('campus_life', /図書館|開館|学生生活|学内案内/);

  const openShortcut = (
    matched: NoticeItem | undefined,
    fallbackItem: NoticeItem
  ) => {
    setActiveNotice(matched ?? fallbackItem);
  };

  const convenienceShortcuts = [
    {
      id: 'cafeteria',
      emoji: '🍽️',
      label: '学食',
      urgent: false,
      onClick: () =>
        openShortcut(cafeteriaNotice, {
          id: `shortcut_cafeteria_${convSource.universityId}`,
          important: false,
          category: 'university',
          noticeKind: 'cafeteria',
          campusCode: 'cafeteria',
          tag: '学食',
          title: convSource.cafeteriaLabel,
          time: '本日の食堂',
          detail: '',
          sourceUrl: convSource.cafeteriaUrl,
        }),
    },
    {
      id: 'calendar',
      emoji: '📅',
      label: '学年暦',
      urgent: false,
      onClick: () =>
        openShortcut(calendarNotice, {
          id: `shortcut_calendar_${convSource.universityId}`,
          important: false,
          category: 'university',
          noticeKind: 'academic_calendar',
          campusCode: 'academic_calendar',
          tag: '学年暦',
          title: `${uni} 学年暦・学事日程`,
          time: '年間予定',
          detail: '授業開始日・定期試験・休業期間',
          sourceUrl: convSource.calendarUrl,
        }),
    },
    {
      id: 'shuttle',
      emoji: '🚌',
      label: 'バス',
      urgent: Boolean(shuttleNotice?.important),
      onClick: () =>
        openShortcut(shuttleNotice, {
          id: `shortcut_shuttle_${convSource.universityId}`,
          important: false,
          category: 'university',
          noticeKind: 'shuttle',
          campusCode: 'shuttle',
          tag: convSource.hasDedicatedShuttle ? 'シャトルバス' : '路線バス',
          title: convSource.shuttleLabel,
          time: 'アクセス案内',
          detail: convSource.shuttleSummary,
          sourceUrl: convSource.shuttleUrl,
        }),
    },
    {
      id: 'library',
      emoji: '📚',
      label: '図書館',
      urgent: false,
      onClick: () =>
        openShortcut(libraryNotice, {
          id: `shortcut_library_${convSource.universityId}`,
          important: false,
          category: 'university',
          noticeKind: 'campus_life',
          campusCode: 'campus_life',
          tag: '図書館',
          title: `${uni} 図書館・利用案内`,
          time: '施設案内',
          detail: '開館時間・休館日',
          sourceUrl: convSource.libraryUrl || convSource.officialRootUrl,
        }),
    },
  ];

  return (
    <>
      <div className="px-4 pt-1 pb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[15px] font-extrabold text-[var(--kn-text-primary)] tracking-[-0.02em]">キャンパスお知らせ</span>
          <span className="font-num tabular-nums text-[11px] font-bold px-1.5 py-0.5 rounded-full bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)] leading-none">
            {stripNotices.length}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            setNoticeFilterTab('all');
            setAllNoticesOpen(true);
          }}
          className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-[var(--kn-link)] hover:opacity-80 px-1.5 py-1 rounded-[var(--kn-radius-xs)] transition-opacity kn-press shrink-0"
        >
          <span>すべて見る</span>
          <AppIcon name="chevronRight" className="w-3.5 h-3.5" />
        </button>
      </div>
      <div
        ref={noticeScrollRef}
        data-no-chapter-swipe="edge"
        data-no-sheet-drag="true"
        onTouchStart={() => { hStripDidDragRef.current = false; }}
        onPointerDown={startHScrollDrag}
        onPointerMove={moveHScrollDrag}
        onPointerUp={endHScrollDrag}
        onPointerCancel={endHScrollDrag}
        onPointerLeave={endHScrollDrag}
        onLostPointerCapture={endHScrollDrag}
        onClickCapture={(e) => {
          if (hStripDidDragRef.current) {
            e.preventDefault();
            e.stopPropagation();
            hStripDidDragRef.current = false;
          }
        }}
        style={{ WebkitOverflowScrolling: 'touch' }}
        className="px-4 pb-2.5 flex items-stretch gap-2.5 overflow-x-auto no-scrollbar touch-pan-x touch-pan-y cursor-grab active:cursor-grabbing"
      >
        {stripNotices.map((n) => {
    const fallbackRight = formatNoticeRelativeDate(n.publishedAtIso || n.time, { now: liveNowMs });
    const card = formatHomeNoticeSummaryCard(n, fallbackRight);
    const isShuttleCard =
      n.noticeKind === 'shuttle' || (!n.tag.includes('交通') && /シャトル|連絡バス|学内バス/.test(`${n.tag} ${n.title}`));
    const nextShuttleDep = isShuttleCard
      ? getNextShuttleDeparturesForUniversity({
          uniOrId: uni,
          campusName: assignedCampus,
          nowMs: liveNowMs,
          limit: 1,
        })[0]
      : undefined;
    const liveShuttleSub =
      nextShuttleDep && !nextShuttleDep.isServiceEnded && nextShuttleDep.nextDepartures[0]
        ? `${nextShuttleDep.route.scheduleAccuracy === 'official' ? '次の発車' : '次の発車目安'} ${nextShuttleDep.nextDepartures[0].timeStr}（${formatShuttleCountdown(nextShuttleDep.nextDepartures[0].waitSeconds, { showSeconds: false })}）`
        : nextShuttleDep?.isServiceEnded
          ? '本日の運行は終了'
          : null;
    const cardSubtitleLines = liveShuttleSub ? [liveShuttleSub] : card.subtitleLines;
    const lineBudget = resolveNoticeCardLineBudget(card, 'strip');
    const isAlertNotice = isDisruptionNotice(n);
    const cleanTag = card.tag.replace(/^[★☆]\s*/, '');
    const isRedTag = isAlertNotice || cleanTag.includes('交通フォロー') || n.tag.includes('交通');
    return (
      <div
        key={n.id}
        onClick={() => setActiveNotice(n)}
        className="kn-toss-notice-card snap-start w-[272px] sm:w-[300px] shrink-0 px-4 py-3.5 cursor-pointer kn-press flex flex-col justify-between"
      >
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold tracking-[-0.01em] leading-none shrink-0 whitespace-nowrap ${
                isRedTag
                  ? 'bg-[var(--kn-badge-pink-bg)] text-[var(--kn-status-danger)]'
                  : 'bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)]'
              }`}
            >
              {isAlertNotice ? (
                <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[var(--kn-status-danger)] shrink-0" />
              ) : (
                <span aria-hidden="true" className="native-emoji text-[12px] leading-none">
                  {resolveNoticeSpotEmoji(n.tag, n.title)}
                </span>
              )}
              <span>{cleanTag}</span>
            </span>
            <span className="font-num tabular-nums text-[11px] font-medium text-[var(--kn-text-muted)] min-w-0 truncate text-right">
              {card.headerRight}
            </span>
          </div>
          <div
            className={`mt-2.5 text-[14px] font-extrabold tracking-[-0.02em] text-[var(--kn-text-primary)] leading-[1.36] [word-break:normal] [overflow-wrap:break-word] ${
              card.isSummaryLayout
                ? ''
                : lineBudget.titleMaxLines === 1
                  ? 'line-clamp-1'
                  : 'line-clamp-2'
            }`}
          >
            {card.titleLines.map((line, i) => (
              <span key={i} className={card.isSummaryLayout ? 'block truncate' : 'block'}>
                {line}
              </span>
            ))}
          </div>
          {cardSubtitleLines.length > 0 && (
            <p
              className={`mt-1 text-[12px] font-medium text-[var(--kn-text-secondary)] leading-[1.4] [word-break:normal] [overflow-wrap:break-word] ${
                card.isSummaryLayout
                  ? lineBudget.bodyMaxLines === 1
                    ? 'line-clamp-1'
                    : 'line-clamp-2'
                  : lineBudget.bodyMaxLines === 1
                    ? 'line-clamp-1'
                    : 'line-clamp-2'
              }`}
            >
              {cardSubtitleLines.map((line, i) => (
                <span
                  key={i}
                  className={cardSubtitleLines.length === 1 && (card.isSummaryLayout || Boolean(liveShuttleSub)) ? 'block truncate' : 'block'}
                >
                  {line}
                </span>
              ))}
            </p>
          )}
        </div>
        <div className="mt-2.5 text-[12px] leading-none font-semibold text-[var(--kn-text-muted)] flex items-center justify-end gap-0.5 shrink-0">
          <span>もっと見る</span>
          <AppIcon name="chevronRight" className="w-3.5 h-3.5 opacity-75" />
        </div>
      </div>
    );
  })}
      </div>
      <div className="px-4 pb-3 grid grid-cols-4 gap-1.5">
        {convenienceShortcuts.map((sc) => (
          <button
            key={sc.id}
            type="button"
            onClick={sc.onClick}
            className="min-h-[40px] rounded-[var(--kn-radius-md)] bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] py-2.5 px-1.5 flex items-center justify-center gap-1 text-[12px] font-semibold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] transition-colors kn-press truncate"
          >
            <span aria-hidden="true" className="native-emoji text-[13px] leading-none shrink-0">
              {sc.emoji}
            </span>
            <span className="truncate">{sc.label}</span>
            {sc.urgent && (
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-status-danger)] shrink-0" />
            )}
          </button>
        ))}
      </div>
    </>
  );
}
