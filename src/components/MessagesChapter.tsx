'use client';

import React, { useEffect, useState } from 'react';
import { UNIVERSAL_STATUS_NOTE_PRESETS } from '@/data/constants';
import { ContextualTipBanner } from '@/components/ContextualTipBanner';
import { ModalPortal } from '@/components/ModalPortal';
import { RichChatThreadView, type UnifiedChatMessage } from '@/components/RichChatThreadView';
import { UniversityLogo } from '@/components/UniversityLogo';
import { UserAvatar } from '@/components/UserAvatar';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { formatMeetupPreview } from '@/lib/meetupMessage';
import { useSwipeToClose } from '@/lib/useSwipeToClose';
import type { ChatMessage, DmThread, FriendNote, KomaProfile, MsgFilter, UniversityName } from '@/types/komanavi';

interface MessagesChapterProps {
  uni: UniversityName;
  userId?: string | null;
  myDoodleIdx: number;
  myCustomPhotoUrl: string | null;
  myNote: string;
  myNoteRemaining: number;
  friendNotes: FriendNote[];
  dmThreads: DmThread[];
  komaProfiles?: KomaProfile[];
  myCourseNames?: string[];
  mapCenter?: [number, number];
  activeThreadId: string | null;
  officialAccountVerified?: boolean;
  showDelayedTip?: boolean;
  onDismissTip?: () => void;
  onUpdateMyNote: (text: string) => void;
  onMarkNoteRead: (noteId: string) => void;
  onOpenThread: (id: string | null) => void;
  onSendDm: (threadId: string, text: string, extra?: Partial<ChatMessage>) => void;
  onApplyOfficialAccount?: (payload: {
    organizationName: string;
    departmentRole: string;
    officialEmail: string;
  }) => void;
  onApplyCancelNoticeToTimetable?: (noticeText: string) => void;
  onJumpToMap: () => void;
}

/**
 * Monochrome Obsidian Black countdown gauge for <=10 minute expiring notes.
 * Sparkle white halo is turned off cleanly once <=10m so the black gauge stands out crisply.
 */
function getExpiringGaugeStroke(remaining: number): string {
  if (remaining <= 3) return '#111111';
  if (remaining <= 6) return '#27272A';
  return '#3F3F46';
}

function AvatarWithCountdownRing({
  remaining,
  unread,
  children,
}: {
  remaining: number;
  unread: boolean;
  children: React.ReactNode;
}) {
  const isExpiringSoon = remaining > 0 && remaining <= 10;
  // Disable sparkle ring once remaining <= 10m; show refined Obsidian Black countdown ring instead
  const showSparkle = unread && !isExpiringSoon;
  const radius = 29;
  const circumference = 2 * Math.PI * radius;
  const ratio = Math.max(0.06, Math.min(1, remaining / 10));
  const strokeOffset = circumference * (1 - ratio);
  const strokeColor = getExpiringGaugeStroke(remaining);

  return (
    <div className="relative w-[62px] h-[62px] flex items-center justify-center">
      {isExpiringSoon && (
        <svg
          className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none z-10"
          viewBox="0 0 64 64"
          aria-label={`残り${remaining}分で消滅`}
        >
          <circle
            cx="32"
            cy="32"
            r={radius}
            fill="none"
            stroke="#E4E4E7"
            strokeWidth="2.4"
          />
          <circle
            cx="32"
            cy="32"
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth="3.1"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeOffset}
            style={{ transition: 'stroke-dashoffset 0.75s cubic-bezier(0.22, 1, 0.36, 1), stroke 0.35s ease' }}
          />
        </svg>
      )}

      <div
        className={`relative w-14 h-14 rounded-full p-[3.5px] transition-all ${
          showSparkle ? 'note-ring-sparkle' : isExpiringSoon ? 'bg-[#FFFFFF]' : 'border border-[#E4E4E7] bg-[#FFFFFF]'
        }`}
      >
        {children}
      </div>

      {showSparkle && (
        <>
          <svg
            className="note-twinkle-1 absolute -top-0.5 right-0 w-4 h-4 text-[#FFFFFF] drop-shadow-[0_1px_3px_rgba(17,17,17,0.55)] pointer-events-none z-20"
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z" />
          </svg>
          <svg
            className="note-twinkle-2 absolute bottom-0 left-0 w-3 h-3 text-[#FFFFFF] drop-shadow-[0_1px_3px_rgba(17,17,17,0.55)] pointer-events-none z-20"
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z" />
          </svg>
        </>
      )}
    </div>
  );
}

export function MessagesChapter(props: MessagesChapterProps) {
  const [filter, setFilter] = useState<MsgFilter>('すべて');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const prefsKey = `komanavi_dm_prefs_v1_${(props.userId || 'local').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const [threadPrefs, setThreadPrefs] = useState<{ pinned: string[]; muted: string[] }>(() => {
    if (typeof window === 'undefined') return { pinned: [], muted: [] };
    try {
      const raw = window.localStorage.getItem(prefsKey);
      return raw ? (JSON.parse(raw) as { pinned: string[]; muted: string[] }) : { pinned: [], muted: [] };
    } catch {
      return { pinned: [], muted: [] };
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(prefsKey);
      setThreadPrefs(raw ? (JSON.parse(raw) as { pinned: string[]; muted: string[] }) : { pinned: [], muted: [] });
    } catch {
      setThreadPrefs({ pinned: [], muted: [] });
    }
  }, [prefsKey]);

  const togglePinThread = (threadId: string) => {
    setThreadPrefs((prev) => {
      const nextPinned = prev.pinned.includes(threadId)
        ? prev.pinned.filter((x) => x !== threadId)
        : [threadId, ...prev.pinned];
      const next = { ...prev, pinned: nextPinned };
      if (typeof window !== 'undefined') window.localStorage.setItem(prefsKey, JSON.stringify(next));
      return next;
    });
  };

  const toggleMuteThread = (threadId: string) => {
    setThreadPrefs((prev) => {
      const nextMuted = prev.muted.includes(threadId)
        ? prev.muted.filter((x) => x !== threadId)
        : [...prev.muted, threadId];
      const next = { ...prev, muted: nextMuted };
      if (typeof window !== 'undefined') window.localStorage.setItem(prefsKey, JSON.stringify(next));
      return next;
    });
  };

  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(props.myNote);
  const [viewingNote, setViewingNote] = useState<FriendNote | null>(null);
  const [noteReply, setNoteReply] = useState('');
  const [chatInput, setChatInput] = useState('');

  // Official university portal onboarding modal
  const [officialPortalOpen, setOfficialPortalOpen] = useState(false);
  const [partnerProfileOpen, setPartnerProfileOpen] = useState(false);
  const [orgName, setOrgName] = useState(`${props.uni} 教務課`);
  const [deptRole, setDeptRole] = useState('教務・学事課');
  const [officialEmail, setOfficialEmail] = useState('');

  const editNoteSwipe = useSwipeToClose({ onClose: () => setEditingNote(false) });
  const portalSwipe = useSwipeToClose({ onClose: () => setOfficialPortalOpen(false) });
  const viewNoteSwipe = useSwipeToClose({ onClose: () => setViewingNote(null) });

  useOverlayLock(editingNote, () => setEditingNote(false));
  useOverlayLock(officialPortalOpen, () => setOfficialPortalOpen(false));
  useOverlayLock(Boolean(viewingNote), () => setViewingNote(null));

  useEffect(() => {
    const onRecover = (ev: Event) => {
      const stepId = (ev as CustomEvent<{ stepId?: string }>).detail?.stepId;
      if (stepId === 'messages_meetup_pin' && props.dmThreads[0]) {
        props.onOpenThread(props.dmThreads[0].id);
      }
    };
    window.addEventListener('komanavi-tutorial-recover', onRecover);
    return () => window.removeEventListener('komanavi-tutorial-recover', onRecover);
  }, [props]);

  const filters: MsgFilter[] = ['すべて', '友だち', 'サークル', '公式・通知'];
  const filtered = props.dmThreads
    .filter((t) => (filter === 'すべて' || t.category === filter) && (!unreadOnly || t.unread))
    .sort((a, b) => {
      const aPin = threadPrefs.pinned.includes(a.id) ? 1 : 0;
      const bPin = threadPrefs.pinned.includes(b.id) ? 1 : 0;
      return bPin - aPin;
    });
  const unreadCount = props.dmThreads.filter((t) => t.unread).length;
  const activeThread = props.activeThreadId
    ? props.dmThreads.find((t) => t.id === props.activeThreadId) ?? null
    : null;

  // Scope: only mutual / DM friends' notes are displayed
  const visibleFriendNotes = props.friendNotes.filter((n) => n.friendsOnly !== false);

  const isThreadVerified = (th: DmThread) =>
    th.officialTier === 'official_verified' ||
    (th.category === '公式・通知' && Boolean(props.officialAccountVerified));

  return (
    <div className="pb-16">
      <header className="sticky top-0 z-20 glass-bar px-4 pt-3 pb-2.5 border-b border-[#E4E4E7] flex items-center justify-between gap-2">
        <h1 className="text-[16px] font-bold tracking-tight text-[#111111]">メッセージ</h1>
      </header>

      {props.showDelayedTip && props.onDismissTip && (
        <ContextualTipBanner
          doodleIdx={props.myDoodleIdx}
          customPhotoUrl={props.myCustomPhotoUrl}
          badge="メッセージガイド"
          text="ひと言ノートの共有や、休講通知の時間割反映ができます。"
          onDismiss={props.onDismissTip}
        />
      )}

      {/* Notes Tray with Unread White Sparkle + <=10m Shrinking Countdown Gauge */}
      <div
        data-no-chapter-swipe="strict"
        className="px-4 pt-3.5 pb-3 border-b border-[#E4E4E7] flex items-start gap-3 overflow-x-auto no-scrollbar"
      >
        <button
          data-tutorial-target="tutorial-my-note"
          onClick={() => {
            setNoteDraft(props.myNote);
            setEditingNote(true);
          }}
          className="w-[74px] shrink-0 flex flex-col items-center text-center smooth-tap"
        >
          <div className="px-2 py-1 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-medium text-[#111111] truncate max-w-[74px] mb-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
            {props.myNote || '+ メモ'}
          </div>
          <AvatarWithCountdownRing remaining={props.myNote ? props.myNoteRemaining : 0} unread={false}>
            <div className="relative w-full h-full">
              <UserAvatar doodleIdx={props.myDoodleIdx} customPhotoUrl={props.myCustomPhotoUrl} sizeClass="w-full h-full" />
              <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold flex items-center justify-center border-2 border-[#FFFFFF]">
                +
              </span>
            </div>
          </AvatarWithCountdownRing>
          <span className="text-[11px] font-bold text-[#111111] mt-1.5 truncate w-full">自分のメモ</span>
          <span
            className="font-num text-[9.5px] font-semibold"
            style={{
              color: props.myNote && props.myNoteRemaining <= 10 ? '#111111' : '#71717A',
            }}
          >
            {props.myNote ? `残り${props.myNoteRemaining}m` : 'メモを追加'}
          </span>
        </button>

        {visibleFriendNotes.map((fn) => {
          const isSoon = fn.remaining > 0 && fn.remaining <= 10;
          return (
            <button
              key={fn.id}
              onClick={() => {
                if (fn.unread) props.onMarkNoteRead(fn.id);
                setViewingNote({ ...fn, unread: false });
                setNoteReply('');
              }}
              className="w-[74px] shrink-0 flex flex-col items-center text-center smooth-tap"
            >
              <div
                className={`px-2 py-1 rounded-2xl border text-[10px] truncate max-w-[74px] mb-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] ${
                  fn.unread && !isSoon
                    ? 'bg-[#FFFFFF] border-[#111111]/25 font-semibold text-[#111111]'
                    : 'bg-[#FAFAFA] border-[#E4E4E7] font-medium text-[#71717A]'
                }`}
              >
                {fn.text}
              </div>
              <AvatarWithCountdownRing remaining={fn.remaining} unread={fn.unread}>
                <UserAvatar doodleIdx={fn.doodleIdx} sizeClass="w-full h-full" />
              </AvatarWithCountdownRing>
              <span className={`text-[11px] mt-1.5 truncate w-full ${fn.unread && !isSoon ? 'font-bold text-[#111111]' : 'font-medium text-[#71717A]'}`}>
                {fn.name}
              </span>
              <span
                className={`font-num text-[9.5px] ${
                  isSoon ? 'px-1.5 py-0.2 rounded-full bg-[#111111] text-[#FFFFFF] font-bold mt-0.5' : 'text-[#71717A]'
                }`}
              >
                {isSoon ? `残${fn.remaining}m` : `残り${fn.remaining}m`}
              </span>
            </button>
          );
        })}
      </div>

      {/* Category Filters */}
      <div data-no-chapter-swipe className="px-4 py-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {filters.map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-full text-[11.5px] font-semibold shrink-0 smooth-tap ${
              filter === f
                ? 'bg-[#111111] text-[#FFFFFF]'
                : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] hover:text-[#111111]'
            }`}
          >
            {f}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setUnreadOnly((v) => !v)}
          className={`px-2.5 py-1.5 rounded-full text-[11px] font-semibold shrink-0 border smooth-tap inline-flex items-center gap-1 ${
            unreadOnly
              ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
              : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
          }`}
        >
          <span>未読</span>
          {unreadCount > 0 && (
            <span className="font-num px-1.5 py-0.2 rounded-full bg-[#EF4444] text-[#FFFFFF] text-[9.5px] font-bold">
              {unreadCount}
            </span>
          )}
        </button>
      </div>

      {/* DM Thread List */}
      <div className="divide-y divide-[#E4E4E7]">
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-[12px] text-[#71717A]">
            {unreadOnly ? '未読メッセージはありません' : '該当するメッセージがありません'}
          </div>
        ) : (
        filtered.map((th, idx) => {
          const lastMsg = th.messages[th.messages.length - 1];
          const isUniOfficial = th.category === '公式・通知';
          const verified = isThreadVerified(th);
          const displayName = isUniOfficial ? `${props.uni} 教務・学事通知` : th.name;
          const isPinned = threadPrefs.pinned.includes(th.id);
          const isMuted = threadPrefs.muted.includes(th.id);
          return (
            <div
              key={th.id}
              data-tutorial-target={idx === 0 ? 'tutorial-dm-first-thread' : undefined}
              onClick={() => props.onOpenThread(th.id)}
              className={`px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-[#FAFAFA] transition ${
                isPinned ? 'bg-[#FAFAFA]/70' : ''
              }`}
            >
              {isUniOfficial ? (
                <UniversityLogo uni={props.uni} sizeClass="w-12 h-12 rounded-full" />
              ) : (
                <UserAvatar doodleIdx={th.doodleIdx} sizeClass="w-12 h-12" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {isPinned && <span className="text-[11px] shrink-0" title="固定表示中">📌</span>}
                    <span className={`text-[13.5px] truncate ${th.unread ? 'font-bold text-[#111111]' : 'font-semibold text-[#111111]'}`}>
                      {displayName}
                    </span>
                    {isMuted && <span className="text-[10px] text-[#71717A] shrink-0" title="通知オフ">🔕</span>}
                    {isUniOfficial ? (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 ${
                          verified
                            ? 'bg-[#10B981]/12 border border-[#10B981]/35 text-[#065F46]'
                            : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]'
                        }`}
                      >
                        {verified ? '公式認証 ✓' : '非公式・参考要約'}
                      </span>
                    ) : (
                      th.category !== '友だち' && (
                        <span className="px-1.5 py-0.5 rounded bg-[#F4F4F5] border border-[#E4E4E7] text-[9px] font-semibold text-[#71717A] shrink-0">
                          {th.category}
                        </span>
                      )
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label="ピン留め"
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePinThread(th.id);
                      }}
                      className={`px-1.5 py-0.5 rounded text-[10px] border ${
                        isPinned ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A]'
                      }`}
                    >
                      📌
                    </button>
                    <button
                      type="button"
                      aria-label="ミュート"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleMuteThread(th.id);
                      }}
                      className={`px-1.5 py-0.5 rounded text-[10px] border ${
                        isMuted ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A]'
                      }`}
                    >
                      🔕
                    </button>
                    <span className="font-num text-[10px] text-[#71717A]">{th.time}</span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 mt-0.5">
                  <p className={`text-[12px] truncate ${th.unread && !isMuted ? 'font-semibold text-[#111111]' : 'text-[#71717A]'}`}>
                    {lastMsg ? formatMeetupPreview(lastMsg.text) : ''}
                  </p>
                  {th.unread && !isMuted && <span className="w-2 h-2 rounded-full bg-[#EF4444] shrink-0" aria-label="未読" />}
                </div>
              </div>
            </div>
          );
        })
        )}
      </div>

      {/* My 60m Note Editor Modal */}
      {editingNote && (
        <ModalPortal>
          <div className="absolute inset-0 z-40 flex items-end justify-center sm:p-4">
            <div onClick={() => setEditingNote(false)} className="absolute inset-0 bg-[#111111]/25 backdrop-blur-[1px] anim-fade" />
            <div ref={editNoteSwipe.sheetRef} {...editNoteSwipe.sheetHandlers} className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 anim-up will-change-transform">
              <div {...editNoteSwipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-3 cursor-grab" />
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-[15px] font-bold text-[#111111]">自分のメモ</h3>
                  <p className="text-[11px] text-[#71717A]"></p>
                </div>
                <button onClick={() => setEditingNote(false)} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]">
                  ✕
                </button>
              </div>
              <input
                type="text"
                maxLength={20}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="今の気分や居場所をひとこと · 20文字以内"
                className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2.5 text-[13px] font-semibold focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111]"
              />
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {UNIVERSAL_STATUS_NOTE_PRESETS.map((pr) => (
                  <button
                    key={pr}
                    type="button"
                    onClick={() => setNoteDraft(pr)}
                    className="px-2.5 py-1 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] font-medium text-[#111111] hover:border-[#111111] smooth-tap"
                  >
                    {pr}
                  </button>
                ))}
              </div>
              <div className="mt-4 flex items-center gap-2">
                {props.myNote && (
                  <button
                    onClick={() => {
                      props.onUpdateMyNote('');
                      setEditingNote(false);
                    }}
                    className="px-4 py-3 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[12px] font-semibold text-[#71717A] smooth-tap"
                  >
                    削除
                  </button>
                )}
                <button
                  onClick={() => {
                    props.onUpdateMyNote(noteDraft.trim());
                    setEditingNote(false);
                  }}
                  className="flex-1 py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold smooth-tap"
                >
                  メモをシェアする
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Fullscreen DM Thread Modal (Instagram + Telegram Hybrid) */}
      {activeThread && (
        <ModalPortal>
          <div className="absolute inset-0 z-40 flex items-center justify-center">
            <div className="relative w-full h-full bg-[#FFFFFF] overflow-hidden flex flex-col anim-slide">
              <RichChatThreadView
                threadId={activeThread.id}
                userId={props.userId}
                mapCenter={props.mapCenter}
                partnerName={
                  activeThread.category === '公式・通知'
                    ? `${props.uni} 教務・学事通知`
                    : activeThread.name
                }
                partnerSub={
                  activeThread.category === '公式・通知'
                    ? isThreadVerified(activeThread)
                      ? '公式認証アカウント · 大学教務課直接連携'
                      : '参考要約'
                    : activeThread.sub
                }
                partnerAvatar={
                  activeThread.category === '公式・通知' ? (
                    <UniversityLogo uni={props.uni} sizeClass="w-8 h-8 rounded-full" />
                  ) : (
                    <UserAvatar doodleIdx={activeThread.doodleIdx} sizeClass="w-8 h-8" />
                  )
                }
                onBack={() => {
                  setPartnerProfileOpen(false);
                  props.onOpenThread(null);
                }}
                onOpenPartnerProfile={
                  activeThread.category !== '公式・通知'
                    ? () => setPartnerProfileOpen(true)
                    : undefined
                }
                headerRight={
                  <button
                    onClick={() => {
                      props.onOpenThread(null);
                      props.onJumpToMap();
                    }}
                    className="px-2.5 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[10.5px] font-semibold text-[#111111] shrink-0 smooth-tap"
                  >
                    マップを見る
                  </button>
                }
                subBanner={
                  activeThread.category === '公式・通知' ? (
                    <div className="px-4 py-2 bg-[#FAFAFA] border-b border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0">
                      <span className="text-[10.5px] text-[#71717A] truncate">
                        {isThreadVerified(activeThread)
                          ? `✓ ${props.uni} 公式組織として認証・直接運用中`
                          : '自動要約'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setOfficialPortalOpen(true)}
                        className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-bold text-[#111111] hover:border-[#111111] shrink-0 smooth-tap"
                      >
                        {isThreadVerified(activeThread) ? '公式管理' : '大学公式認証 ›'}
                      </button>
                    </div>
                  ) : undefined
                }
                messages={activeThread.messages.map((m, idx): UnifiedChatMessage => ({
                  id: m.id ?? `${activeThread.id}_${idx}`,
                  from: m.from,
                  text: m.text,
                  time: m.time,
                  mediaType: m.mediaType,
                  mediaUrl: m.mediaUrl,
                  scene: m.scene,
                  fileName: m.fileName,
                  fileSize: m.fileSize,
                  voiceDurationSec: m.voiceDurationSec,
                  viewMode: m.viewMode,
                  maxViews: m.maxViews,
                  viewCount: m.viewCount,
                  replyToId: m.replyToId,
                  replyPreview: m.replyPreview,
                  reactions: m.reactions,
                }))}
                onSendMessage={(msg) => {
                  props.onSendDm(activeThread.id, msg.text || 'メディアを送信しました', {
                    mediaType: msg.mediaType,
                    mediaUrl: msg.mediaUrl,
                    scene: msg.scene,
                    fileName: msg.fileName,
                    fileSize: msg.fileSize,
                    voiceDurationSec: msg.voiceDurationSec,
                    viewMode: msg.viewMode,
                    maxViews: msg.maxViews,
                    viewCount: msg.viewCount,
                    replyToId: msg.replyToId,
                    replyPreview: msg.replyPreview,
                  });
                }}
              />
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Partner Detail Profile Modal from Chat Header Avatar */}
      {partnerProfileOpen && activeThread && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
            <div onClick={() => setPartnerProfileOpen(false)} className="absolute inset-0 bg-[#111111]/35 backdrop-blur-[1px] anim-fade" />
            <div className="relative w-full max-w-[430px] max-h-[82dvh] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 anim-up space-y-3.5 overflow-y-auto no-scrollbar">
              {(() => {
                const matchedProf = (props.komaProfiles ?? []).find(
                  (p) => p.name === activeThread.name || p.doodleIdx === activeThread.doodleIdx
                );
                return (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar doodleIdx={activeThread.doodleIdx} sizeClass="w-12 h-12" />
                        <div className="min-w-0">
                          <h3 className="text-[15.5px] font-bold text-[#111111] truncate">{activeThread.name}</h3>
                          <p className="text-[11px] text-[#71717A] truncate">
                            {matchedProf ? `${matchedProf.faculty ?? '学部'} · ${matchedProf.ageOrYear}` : activeThread.sub}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPartnerProfileOpen(false)}
                        className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]"
                      >
                        ✕
                      </button>
                    </div>
                    {matchedProf ? (
                      <>
                        <p className="text-[12.5px] text-[#111111] leading-relaxed">{matchedProf.specs.bio}</p>
                        {(() => {
                          const partnerCourses = matchedProf.commonCourses ?? [];
                          const sharedClasses = (props.myCourseNames ?? []).filter((c) =>
                            partnerCourses.some((pc) => c.includes(pc) || pc.includes(c))
                          );
                          const displayClasses = sharedClasses.length > 0 ? sharedClasses : partnerCourses;
                          if (displayClasses.length === 0) return null;
                          return (
                            <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
                              <div className="text-[10.5px] font-bold text-[#71717A]">共通の履修授業</div>
                              <div className="flex flex-wrap gap-1">
                                {displayClasses.map((cls) => (
                                  <span key={cls} className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-semibold">
                                    {cls}
                                  </span>
                                ))}
                              </div>
                            </div>
                          );
                        })()}
                        {matchedProf.freeMatch.length > 0 && (
                          <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
                            <div className="text-[10.5px] font-bold text-[#71717A]">共通の空きコマ</div>
                            <div className="flex flex-wrap gap-1">
                              {matchedProf.freeMatch.map((slot) => (
                                <span key={slot} className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10.5px] font-semibold">
                                  {slot}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                        {matchedProf.konomiCards.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-[10.5px] font-bold text-[#71717A]">好み・趣味カード</div>
                            <div className="flex flex-wrap gap-1.5">
                              {matchedProf.konomiCards.map((card) => (
                                <span key={card} className="px-2.5 py-1 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] font-semibold text-[#111111]">
                                  {card}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-[12px] text-[#71717A]">
                        {activeThread.sub}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Official Campus Portal Direct Onboarding Modal */}
      {officialPortalOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
            <div onClick={() => setOfficialPortalOpen(false)} className="absolute inset-0 bg-[#111111]/35 backdrop-blur-[1px] anim-fade" />
            <div ref={portalSwipe.sheetRef} {...portalSwipe.sheetHandlers} className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 anim-up space-y-3 will-change-transform">
              <div {...portalSwipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto cursor-grab" />
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <UniversityLogo uni={props.uni} sizeClass="w-8 h-8" />
                  <div>
                    <h3 className="text-[14.5px] font-bold text-[#111111]">大学公式アカウント連携申請</h3>
                    <p className="text-[10.5px] text-[#71717A]">{props.uni} 教務・学生支援・広報室向け</p>
                  </div>
                </div>
                <button
                  onClick={() => setOfficialPortalOpen(false)}
                  className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]"
                >
                  ✕
                </button>
              </div>
              <p className="text-[11.5px] text-[#71717A] leading-relaxed">
                大学法人が直接参加・認証されると、「公式認証 ✓」バッジへ切り替わり、ロゴ管理や休講・履修通知の一斉配信がご利用いただけます。
              </p>
              <input
                type="text"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="組織名 例: 立命館大学 教務課"
                className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2 text-[12px] font-semibold"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={deptRole}
                  onChange={(e) => setDeptRole(e.target.value)}
                  className="bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3 py-2 text-[11.5px] font-semibold"
                >
                  <option value="教務・学事課">教務・学事課</option>
                  <option value="学生部・キャリア">学生部・キャリア</option>
                  <option value="広報室・大学法人">広報室・大学法人</option>
                  <option value="公認学生団体・自治会">公認学生団体</option>
                </select>
                <input
                  type="email"
                  value={officialEmail}
                  onChange={(e) => setOfficialEmail(e.target.value)}
                  placeholder="office@university.ac.jp"
                  className="bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3 py-2 text-[11.5px] font-num"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  props.onApplyOfficialAccount?.({
                    organizationName: orgName.trim() || `${props.uni} 教務課`,
                    departmentRole: deptRole,
                    officialEmail: officialEmail.trim() || 'office@university.ac.jp',
                  });
                  setOfficialPortalOpen(false);
                }}
                className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold smooth-tap"
              >
                公式アカウント認証を申請
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Friend Note Viewer Modal */}
      {viewingNote && (
        <ModalPortal>
          <div className="absolute inset-0 z-40 flex items-end justify-center sm:p-4">
            <div onClick={() => setViewingNote(null)} className="absolute inset-0 bg-[#111111]/25 backdrop-blur-[1px] anim-fade" />
            <div ref={viewNoteSwipe.sheetRef} {...viewNoteSwipe.sheetHandlers} className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 anim-up will-change-transform">
              <div {...viewNoteSwipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-3 cursor-grab" />
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2.5">
                  <UserAvatar doodleIdx={viewingNote.doodleIdx} sizeClass="w-10 h-10" />
                  <div>
                    <div className="text-[14px] font-bold text-[#111111]">{viewingNote.name}のメモ</div>
                    <div className="font-num text-[10px] text-[#71717A]">
                      残り {viewingNote.remaining}分 · 既読
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => setViewingNote(null)}
                  className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]"
                >
                  ✕
                </button>
              </div>
              <div className="p-4 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-[13.5px] font-semibold text-[#111111] text-center">
                “{viewingNote.text}”
              </div>
              <div className="mt-3.5 flex items-center gap-2">
                <input
                  type="text"
                  value={noteReply}
                  onChange={(e) => setNoteReply(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && noteReply.trim()) {
                      props.onSendDm(viewingNote.threadId, `メモ「${viewingNote.text}」へ返信: ${noteReply.trim()}`);
                      const tid = viewingNote.threadId;
                      setViewingNote(null);
                      props.onOpenThread(tid);
                    }
                  }}
                  placeholder={`${viewingNote.name}にメモへ返信...`}
                  className="flex-1 bg-[#F4F4F5] border border-[#E4E4E7] rounded-full px-3.5 py-2 text-[12.5px] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111]"
                />
                <button
                  onClick={() => {
                    const tid = viewingNote.threadId;
                    if (noteReply.trim()) {
                      props.onSendDm(tid, `メモ「${viewingNote.text}」へ返信: ${noteReply.trim()}`);
                    }
                    setViewingNote(null);
                    props.onOpenThread(tid);
                  }}
                  className="px-4 py-2 rounded-full bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold shrink-0 smooth-tap"
                >
                  {noteReply.trim() ? '返信' : 'DM開く'}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
