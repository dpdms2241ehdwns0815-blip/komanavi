'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import {
  normalizeActivityScore,
  type CampusGroupRoom,
  type ClubBoardPost,
  type ClubMeetupSchedule,
} from '@/lib/campusGroups';
import { AppIcon } from '@/components/AppIcon';
import { UserAvatar } from '@/components/UserAvatar';
import { resolveKomaMemberAvatar } from '@/components/koma/komaShared';

interface ClubDetailViewProps {
  room: CampusGroupRoom;
  myName: string;
  myFaculty: string;
  myYear: string;
  myDoodleIdx: number;
  myAvatarUrl?: string | null;
  isManager: boolean;
  hasPendingRequest?: boolean;
  canShare?: boolean;
  onBack: () => void;
  onOpenChat: () => void;
  onRequestJoin: () => void;
  onLeaveClub: () => void;
  onOpenManager: () => void;
  onToggleInterest: () => void;
  onShareClub?: () => void;
  onCreateSchedule: (input: {
    title: string;
    dateMonth: string;
    dateDay: string;
    dateWeekday: string;
    timeLabel: string;
    location: string;
    maxParticipants: number;
    kind: 'schedule' | 'lightning';
  }) => void;
  onToggleJoinSchedule: (scheduleId: string) => void;
  onToggleEndSchedule: (scheduleId: string) => void;
  onCreateBoardPost: (input: {
    category: '自由掲示板' | '参加あいさつ';
    body: string;
    questionPrompt?: string;
  }) => void;
  onToggleLikeBoardPost: (postId: string) => void;
  onAddBoardComment: (postId: string, body: string) => void;
}

export function ClubDetailView({
  room,
  myName,
  myDoodleIdx,
  myAvatarUrl,
  isManager,
  hasPendingRequest = false,
  canShare = false,
  onBack,
  onOpenChat,
  onRequestJoin,
  onLeaveClub,
  onOpenManager,
  onToggleInterest,
  onShareClub,
  onCreateSchedule,
  onToggleJoinSchedule,
  onToggleEndSchedule,
  onCreateBoardPost,
  onToggleLikeBoardPost,
  onAddBoardComment,
}: ClubDetailViewProps) {
  const [boardFilter, setBoardFilter] = useState<'すべて' | '自由掲示板' | '参加あいさつ'>('すべて');
  const [allMembersOpen, setAllMembersOpen] = useState(false);
  const [createScheduleOpen, setCreateScheduleOpen] = useState(false);
  const [schTitle, setSchTitle] = useState('');
  const [schMonth, setSchMonth] = useState('12月');
  const [schDay, setSchDay] = useState('12');
  const [schWeekday, setSchWeekday] = useState('土');
  const [schTime, setSchTime] = useState('13:00〜14:30');
  const [schLoc, setSchLoc] = useState(room.campusSpot || 'キャンパス内');
  const [schMax, setSchMax] = useState(6);
  const [schKind, setSchKind] = useState<'schedule' | 'lightning'>('schedule');

  const [createPostOpen, setCreatePostOpen] = useState(false);
  const [postCat, setPostCat] = useState<'自由掲示板' | '参加あいさつ'>('自由掲示板');
  const [postBody, setPostBody] = useState('');
  const [activeCommentPostId, setActiveCommentPostId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');

  const members = room.members ?? [];
  const schedules = room.schedules ?? [];
  const boardPosts = room.boardPosts ?? [];
  const visibleBoardPosts =
    boardFilter === 'すべて'
      ? boardPosts
      : boardPosts.filter((p) => p.category === boardFilter);
  const interestCount = room.interestCount ?? 0;
  const hostAv = resolveKomaMemberAvatar(room.hostName, myName, myDoodleIdx, myAvatarUrl);
  const myCleanName = (room.myClubProfile?.nickname || myName || 'あなた').trim();

  const submitSchedule = () => {
    if (!schTitle.trim()) return;
    onCreateSchedule({
      title: schTitle.trim(),
      dateMonth: schMonth,
      dateDay: schDay,
      dateWeekday: schWeekday,
      timeLabel: schTime.trim() || '時間相談',
      location: schLoc.trim() || room.campusSpot || 'キャンパス内',
      maxParticipants: Math.max(3, schMax),
      kind: schKind,
    });
    setSchTitle('');
    setCreateScheduleOpen(false);
  };

  const submitBoardPost = () => {
    if (!postBody.trim()) return;
    onCreateBoardPost({
      category: postCat,
      body: postBody.trim(),
      ...(postCat === '参加あいさつ' ? { questionPrompt: 'Q. 参加のきっかけ・やってみたい活動は？' } : {}),
    });
    setPostBody('');
    setCreatePostOpen(false);
  };

  const activeCommentPost: ClubBoardPost | null = activeCommentPostId
    ? boardPosts.find((p) => p.id === activeCommentPostId) ?? null
    : null;

  return (
    <div className="absolute inset-0 z-50 bg-[#FFFFFF] flex flex-col anim-slide">
      {/* Top Sticky Navigation Bar */}
      <header className="px-4 py-3 border-b border-[#EFEFEF] bg-[#FFFFFF] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="一覧へ戻る"
            className="w-8 h-8 rounded-full bg-[#F4F4F5] text-[#111111] flex items-center justify-center shrink-0 smooth-tap"
          >
            <AppIcon name="chevronLeft" className="w-4 h-4" />
          </button>
          <span className="text-[13.5px] font-bold text-[#111111] truncate">{room.title}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {canShare && onShareClub && (
            <button
              type="button"
              onClick={onShareClub}
              aria-label="グループを共有"
              className="w-8 h-8 rounded-full bg-[#F4F4F5] text-[#111111] flex items-center justify-center smooth-tap"
            >
              <AppIcon name="externalLink" className="w-4 h-4" />
            </button>
          )}
          {isManager && (
            <button
              type="button"
              onClick={onOpenManager}
              className="relative px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold smooth-tap"
            >
              <span>管理</span>
              {(room.pendingRequests?.length ?? 0) > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#EF4444] ring-2 ring-[#FFFFFF]" />
              )}
            </button>
          )}
          {room.joined && !isManager && (
            <button
              type="button"
              onClick={onLeaveClub}
              className="px-2.5 py-1.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[11px] font-semibold text-[#71717A] hover:text-[#111111]"
            >
              退出
            </button>
          )}
        </div>
      </header>

      {/* Main Scroll Body */}
      <div className="flex-1 overflow-y-auto no-scrollbar pb-24 divide-y divide-[#F4F4F5]">
        {/* Section 1: Hero & Conditions */}
        <section className="p-4 space-y-3.5">
          <div className="flex items-start gap-3.5">
            <div className="relative w-16 h-16 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] overflow-hidden shrink-0 flex items-center justify-center">
              {room.coverImageUrl ? (
                <Image
                  src={room.coverImageUrl}
                  alt={room.title}
                  fill
                  sizes="64px"
                  className="object-cover"
                />
              ) : (
                <UserAvatar
                  doodleIdx={hostAv.doodleIdx}
                  customPhotoUrl={hostAv.photoUrl}
                  sizeClass="w-11 h-11"
                />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h1 className="text-[17px] font-bold text-[#111111] leading-snug">{room.title}</h1>
                {room.recruitmentClosed && (
                  <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[10px] font-bold text-[#71717A]">
                    新規募集終了
                  </span>
                )}
              </div>
              <div className="text-[12px] text-[#71717A] mt-0.5 font-medium">
                {room.universityName} · メンバー {members.length}名
                {!room.isUnlimited && room.maxMembers > 0 ? ` / 定員${room.maxMembers}名` : ''}
              </div>
            </div>
          </div>

          <div className="space-y-1.5 text-[12px] text-[#3F3F46]">
            <div className="flex items-center gap-2">
              <AppIcon name="calendar" className="w-4 h-4 text-[#71717A] shrink-0" />
              <span>{room.establishedLabel || '2026年 開設'}</span>
            </div>
            <div className="flex items-center gap-2">
              <AppIcon name="users" className="w-4 h-4 text-[#71717A] shrink-0" />
              <span>{room.targetConditionLabel || '全学部歓迎'}</span>
            </div>
            <div className="flex items-center gap-2">
              <AppIcon name="shield" className="w-4 h-4 text-[#71717A] shrink-0" />
              <span>
                在学メール認証必須 · {room.genderPolicy === 'mixed_3plus' ? '男女混合(3名以上)' : '同性限定'}
                {room.joinApprovalRequired ? ' · マネージャー承認制' : ''}
              </span>
            </div>
          </div>

          <p className="text-[13px] text-[#111111] leading-relaxed">{room.description}</p>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="px-2.5 py-1 rounded-lg bg-[#F4F4F5] text-[11px] font-semibold text-[#52525B]">
              {room.category}
            </span>
            <span className="font-num text-[11px] text-[#71717A]">
              投稿 {boardPosts.length} · 日程 {schedules.length} · 関心 {interestCount}
            </span>
          </div>

          {room.pinnedAnnouncement && (
            <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-start gap-2">
              <AppIcon name="bell" className="w-4 h-4 text-[#111111] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-[10.5px] font-bold text-[#71717A]">マネージャーお知らせ</div>
                <p className="text-[12px] font-medium text-[#111111] leading-relaxed mt-0.5">
                  {room.pinnedAnnouncement}
                </p>
              </div>
            </div>
          )}

          {/* AI Group Summary Card */}
          <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#EBEBEF] space-y-1.5">
            <div className="text-[11px] font-bold text-[#71717A]">AI グループ要約</div>
            <div className="text-[13px] font-bold text-[#111111] flex items-center gap-1.5">
              <AppIcon name="sparkles" className="w-3.5 h-3.5 text-[#111111] shrink-0" />
              <span>{room.aiSummaryHeadline}</span>
            </div>
            <p className="text-[12px] text-[#52525B] leading-relaxed">{room.aiSummaryBody}</p>
          </div>
        </section>

        {/* Section 2: Manager Introduction */}
        <section className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[14.5px] font-bold text-[#111111]">マネージャー紹介</h2>
            {isManager && (
              <button
                type="button"
                onClick={onOpenManager}
                className="text-[11px] font-bold text-[#2563EB] hover:underline"
              >
                設定・メンバー管理 ›
              </button>
            )}
          </div>
          <div className="flex items-center gap-3">
            <UserAvatar
              doodleIdx={hostAv.doodleIdx}
              customPhotoUrl={hostAv.photoUrl}
              sizeClass="w-12 h-12"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[13.5px] font-bold text-[#111111]">{room.hostName}</span>
                <span className="font-num px-2 py-0.5 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] font-bold text-[#111111]">
                  活性度 {normalizeActivityScore(room.hostTrustTemp)}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9.5px] font-bold">
                  マネージャー
                </span>
              </div>
              <div className="text-[11px] text-[#71717A] mt-0.5">
                常設グループ運営 · メンバー相談窓口
              </div>
            </div>
          </div>
          <p className="text-[12.5px] text-[#111111] leading-relaxed">{room.hostIntro}</p>
          <div className="space-y-1 text-[11.5px] text-[#52525B]">
            <div className="flex items-center gap-1.5">
              <span className="w-4 h-4 rounded-full bg-[#10B981]/15 text-[#059669] flex items-center justify-center shrink-0">
                <AppIcon name="check" className="w-3 h-3" />
              </span>
              <span>大学メール認証・在学確認済み</span>
            </div>
            <div className="flex items-center gap-1.5">
              <AppIcon name="pin" className="w-4 h-4 text-[#71717A] shrink-0" />
              <span>主な活動場所：{room.campusSpot}</span>
            </div>
          </div>
        </section>

        {/* Section 3: Members Preview */}
        <section className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[14.5px] font-bold text-[#111111]">
              メンバー <span className="font-num text-[#71717A] ml-0.5">{members.length}</span>
            </h2>
            {isManager && (
              <button
                type="button"
                onClick={onOpenManager}
                className="text-[11px] font-semibold text-[#52525B] hover:text-[#111111]"
              >
                メンバー管理 ›
              </button>
            )}
          </div>
          <div className="space-y-2.5">
            {members.slice(0, 5).map((m) => {
              const av = resolveKomaMemberAvatar(m.name, myName, myDoodleIdx, myAvatarUrl);
              return (
                <div key={m.id} className="flex items-start gap-2.5">
                  <UserAvatar doodleIdx={av.doodleIdx} customPhotoUrl={av.photoUrl} sizeClass="w-9 h-9 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[12.5px] font-bold text-[#111111]">{m.name}</span>
                      <span className="text-[11px] text-[#71717A]">{m.campusMeta}</span>
                      {m.role === 'manager' && (
                        <span className="px-1.5 py-[1px] rounded bg-[#111111] text-[#FFFFFF] text-[9px] font-bold">
                          マネージャー
                        </span>
                      )}
                      {m.role === 'sub_manager' && (
                        <span className="px-1.5 py-[1px] rounded bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] text-[9px] font-bold">
                          副マネージャー
                        </span>
                      )}
                    </div>
                    {m.intro && (
                      <p className="text-[11.5px] text-[#52525B] line-clamp-1 mt-0.5">{m.intro}</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {members.length > 5 && (
            <button
              type="button"
              onClick={() => setAllMembersOpen(true)}
              className="w-full py-2.5 rounded-xl bg-[#F4F4F5] text-[12px] font-bold text-[#111111] hover:bg-[#EBEBEF] smooth-tap"
            >
              すべて見る ({members.length}名) ›
            </button>
          )}
        </section>

        {/* Section 4: Member-Driven Meetup Schedules */}
        <section className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[14.5px] font-bold text-[#111111]">
              日程・集合予定 <span className="font-num text-[#71717A] ml-0.5">{schedules.length}</span>
            </h2>
            {(room.joined || isManager) && (
              <button
                type="button"
                onClick={() => setCreateScheduleOpen(true)}
                className="px-3 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold smooth-tap"
              >
                ＋ 日程を作る
              </button>
            )}
          </div>

          {schedules.length === 0 ? (
            <div className="p-4 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-center space-y-1.5">
              <div className="text-[12px] font-bold text-[#111111]">まだ予定がありません</div>
              <p className="text-[11px] text-[#71717A]">
                空きコマや放課後に会いたい日時を「＋ 日程を作る」から自由に提案できます。
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {schedules.map((sch: ClubMeetupSchedule) => {
                const isJoinedSch = sch.participants.includes(myCleanName) || sch.participants.includes(myName);
                const isFull = sch.participants.length >= sch.maxParticipants && !isJoinedSch;
                const isEnded = sch.status === 'ended';
                return (
                  <div
                    key={sch.id}
                    className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center gap-3"
                  >
                    <div className="w-12 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-center shrink-0">
                      <div className="text-[9px] font-bold text-[#71717A]">{sch.dateMonth}</div>
                      <div className="font-num text-[15px] font-extrabold text-[#111111] leading-tight">
                        {sch.dateDay}
                      </div>
                      <div className="text-[9px] font-semibold text-[#71717A]">{sch.dateWeekday}</div>
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {sch.kind === 'lightning' && (
                          <span className="px-1.5 py-[1px] rounded bg-[#111111] text-[#FFFFFF] text-[9px] font-bold">
                            突発集合
                          </span>
                        )}
                        <span className="text-[13px] font-bold text-[#111111] truncate">{sch.title}</span>
                      </div>
                      <div className="text-[11px] text-[#71717A] flex items-center gap-2 flex-wrap">
                        <span>{sch.timeLabel}</span>
                        <span>·</span>
                        <span className="truncate">{sch.location}</span>
                        <span>·</span>
                        <span className="font-num font-semibold text-[#111111]">
                          {sch.participants.length}/{sch.maxParticipants}名
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 pt-0.5">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            isEnded
                              ? 'bg-[#E4E4E7] text-[#52525B]'
                              : isFull
                                ? 'bg-[#F4F4F5] text-[#71717A]'
                                : 'bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111]'
                          }`}
                        >
                          {isEnded ? '終了' : isFull ? '満員' : '参加募集中'}
                        </span>
                        {isManager && (
                          <button
                            type="button"
                            onClick={() => onToggleEndSchedule(sch.id)}
                            className="text-[10px] font-semibold text-[#71717A] underline hover:text-[#111111]"
                          >
                            {isEnded ? '再開' : '終了にする'}
                          </button>
                        )}
                      </div>
                    </div>
                    {!isEnded && (room.joined || isManager) && (
                      <button
                        type="button"
                        disabled={isFull}
                        onClick={() => onToggleJoinSchedule(sch.id)}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-bold shrink-0 disabled:opacity-40 smooth-tap ${
                          isJoinedSch
                            ? 'bg-[#FFFFFF] border border-[#111111] text-[#111111]'
                            : 'bg-[#111111] text-[#FFFFFF]'
                        }`}
                      >
                        {isJoinedSch ? '参加中' : '参加'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 5: Club Board (すべて · 自由掲示板 · 参加あいさつ) */}
        <section className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[14.5px] font-bold text-[#111111]">
              掲示板 <span className="font-num text-[#71717A] ml-0.5">{boardPosts.length}</span>
            </h2>
            {(room.joined || isManager) && (
              <button
                type="button"
                onClick={() => setCreatePostOpen(true)}
                className="px-3 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[11px] font-bold text-[#111111] hover:border-[#111111] smooth-tap"
              >
                ＋ 投稿する
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {(['すべて', '自由掲示板', '参加あいさつ'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setBoardFilter(tab)}
                className={`px-3 py-1 rounded-full text-[11px] font-bold border smooth-tap ${
                  boardFilter === tab
                    ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                    : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          {visibleBoardPosts.length === 0 ? (
            <div className="py-8 text-center text-[12px] text-[#71717A]">
              まだ投稿がありません。参加あいさつや質問を書いてみましょう！
            </div>
          ) : (
            <div className="divide-y divide-[#F4F4F5]">
              {visibleBoardPosts.map((post) => {
                const av = resolveKomaMemberAvatar(post.authorName, myName, myDoodleIdx, myAvatarUrl);
                return (
                  <article key={post.id} className="py-3 space-y-2">
                    <div className="flex items-center gap-2.5">
                      <UserAvatar doodleIdx={av.doodleIdx} customPhotoUrl={av.photoUrl} sizeClass="w-8 h-8" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-bold text-[#111111] truncate">{post.authorName}</div>
                        <div className="text-[10.5px] text-[#71717A]">
                          {post.timeLabel} · {post.category}
                          {post.authorMeta ? ` · ${post.authorMeta}` : ''}
                        </div>
                      </div>
                    </div>
                    {post.questionPrompt && (
                      <div className="text-[12px] font-bold text-[#111111]">{post.questionPrompt}</div>
                    )}
                    <p className="text-[12.5px] text-[#111111] leading-relaxed whitespace-pre-line">{post.body}</p>
                    <div className="flex items-center justify-between text-[11px] text-[#71717A] pt-1">
                      <div className="flex items-center gap-3.5">
                        <button
                          type="button"
                          onClick={() => onToggleLikeBoardPost(post.id)}
                          className={`inline-flex items-center gap-1 font-semibold ${
                            post.likedByMe ? 'text-[#111111]' : 'text-[#71717A]'
                          }`}
                        >
                          <AppIcon name="check" className="w-3.5 h-3.5" />
                          <span>いいね {post.likes}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCommentDraft('');
                            setActiveCommentPostId(post.id);
                          }}
                          className="inline-flex items-center gap-1 font-semibold hover:text-[#111111]"
                        >
                          <AppIcon name="message" className="w-3.5 h-3.5" />
                          <span>コメント {post.comments.length}</span>
                        </button>
                      </div>
                      <span className="font-num text-[10.5px]">閲覧 {post.views}</span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Fixed Bottom Bar (Karrot Bottom Bar adapted to KomaNavi monochrome) */}
      <div className="p-3.5 border-t border-[#E4E4E7] bg-[#FFFFFF] flex items-center gap-3 shrink-0 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))]">
        <button
          type="button"
          onClick={onToggleInterest}
          aria-label="関心グループに追加"
          className={`px-3 py-2.5 rounded-2xl border flex flex-col items-center justify-center min-w-[56px] smooth-tap ${
            room.interestedByMe
              ? 'bg-[#FAFAFA] border-[#111111] text-[#111111]'
              : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A]'
          }`}
        >
          <AppIcon name="bookmark" className="w-4 h-4" />
          <span className="font-num text-[10px] font-bold mt-0.5">{interestCount}</span>
        </button>

        {room.joined ? (
          <button
            type="button"
            onClick={onOpenChat}
            className="flex-1 py-3.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13.5px] font-bold shadow-sm smooth-tap"
          >
            全体トークルームへ ({room.messages.length})
          </button>
        ) : room.recruitmentClosed ? (
          <button
            type="button"
            disabled
            className="flex-1 py-3.5 rounded-2xl bg-[#F4F4F5] text-[#71717A] text-[13px] font-bold"
          >
            マネージャーにより新規募集終了
          </button>
        ) : hasPendingRequest ? (
          <button
            type="button"
            disabled
            className="flex-1 py-3.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[#52525B] text-[13px] font-bold"
          >
            参加申請中（マネージャー承認待ち）
          </button>
        ) : (
          <button
            type="button"
            onClick={onRequestJoin}
            className="flex-1 py-3.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13.5px] font-bold shadow-sm smooth-tap"
          >
            参加する
          </button>
        )}
      </div>

      {/* Sub-modal: All Members Sheet */}
      {allMembersOpen && (
        <div className="absolute inset-0 z-20 flex items-end justify-center">
          <div onClick={() => setAllMembersOpen(false)} className="absolute inset-0 bg-[#111111]/40 anim-fade" />
          <div className="relative w-full max-w-[430px] max-h-[75dvh] bg-[#FFFFFF] rounded-t-3xl flex flex-col overflow-hidden anim-up">
            <div className="px-5 py-3.5 border-b border-[#E4E4E7] flex items-center justify-between">
              <h3 className="text-[14.5px] font-bold text-[#111111]">メンバー ({members.length}名)</h3>
              <button
                type="button"
                onClick={() => setAllMembersOpen(false)}
                className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[12px] text-[#52525B]"
              >
                ✕
              </button>
            </div>
            <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-3">
              {members.map((m) => {
                const av = resolveKomaMemberAvatar(m.name, myName, myDoodleIdx, myAvatarUrl);
                return (
                  <div key={m.id} className="flex items-start gap-2.5">
                    <UserAvatar doodleIdx={av.doodleIdx} customPhotoUrl={av.photoUrl} sizeClass="w-9 h-9" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[12.5px] font-bold text-[#111111]">{m.name}</span>
                        <span className="text-[11px] text-[#71717A]">{m.campusMeta}</span>
                        {m.role === 'manager' && (
                          <span className="px-1.5 py-[1px] rounded bg-[#111111] text-[#FFFFFF] text-[9px] font-bold">
                            マネージャー
                          </span>
                        )}
                        {m.role === 'sub_manager' && (
                          <span className="px-1.5 py-[1px] rounded bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] text-[9px] font-bold">
                            副マネージャー
                          </span>
                        )}
                      </div>
                      {m.intro && <p className="text-[11.5px] text-[#52525B] mt-0.5">{m.intro}</p>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Sub-modal: Create Schedule / Meetup */}
      {createScheduleOpen && (
        <div className="absolute inset-0 z-20 flex items-end justify-center">
          <div onClick={() => setCreateScheduleOpen(false)} className="absolute inset-0 bg-[#111111]/40 anim-fade" />
          <div className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] space-y-3 anim-up">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[#111111]">日程・集合予定を作る</h3>
              <button
                type="button"
                onClick={() => setCreateScheduleOpen(false)}
                className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[12px] text-[#52525B]"
              >
                ✕
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {([
                { id: 'schedule' as const, label: '日程を決めて集まる' },
                { id: 'lightning' as const, label: '突発・空きコマ集合' },
              ]).map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => setSchKind(k.id)}
                  className={`py-2 rounded-xl text-[11.5px] font-bold border ${
                    schKind === k.id
                      ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                      : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B]'
                  }`}
                >
                  {k.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              maxLength={40}
              value={schTitle}
              onChange={(e) => setSchTitle(e.target.value)}
              placeholder="予定タイトル（例: 図書館2F テスト対策会）"
              className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-3 py-2 text-[12.5px]"
            />
            <div className="grid grid-cols-3 gap-1.5">
              <input
                type="text"
                value={schMonth}
                onChange={(e) => setSchMonth(e.target.value)}
                placeholder="12月"
                className="rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-2.5 py-1.5 text-[11.5px] text-center"
              />
              <input
                type="text"
                value={schDay}
                onChange={(e) => setSchDay(e.target.value)}
                placeholder="12"
                className="rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-2.5 py-1.5 text-[11.5px] text-center"
              />
              <input
                type="text"
                value={schWeekday}
                onChange={(e) => setSchWeekday(e.target.value)}
                placeholder="土"
                className="rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-2.5 py-1.5 text-[11.5px] text-center"
              />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                value={schTime}
                onChange={(e) => setSchTime(e.target.value)}
                placeholder="13:00〜14:30"
                className="rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-2.5 py-1.5 text-[11.5px]"
              />
              <input
                type="number"
                min={3}
                max={50}
                value={schMax}
                onChange={(e) => setSchMax(Math.max(3, parseInt(e.target.value, 10) || 6))}
                placeholder="定員(名)"
                className="rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-2.5 py-1.5 text-[11.5px]"
              />
            </div>
            <input
              type="text"
              value={schLoc}
              onChange={(e) => setSchLoc(e.target.value)}
              placeholder="集合場所"
              className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-3 py-2 text-[12px]"
            />
            <button
              type="button"
              disabled={!schTitle.trim()}
              onClick={submitSchedule}
              className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold disabled:opacity-45"
            >
              日程を公開してトークに共有
            </button>
          </div>
        </div>
      )}

      {/* Sub-modal: Create Board Post */}
      {createPostOpen && (
        <div className="absolute inset-0 z-20 flex items-end justify-center">
          <div onClick={() => setCreatePostOpen(false)} className="absolute inset-0 bg-[#111111]/40 anim-fade" />
          <div className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] space-y-3 anim-up">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[#111111]">掲示板に投稿</h3>
              <button
                type="button"
                onClick={() => setCreatePostOpen(false)}
                className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[12px] text-[#52525B]"
              >
                ✕
              </button>
            </div>
            <div className="flex gap-1.5">
              {(['自由掲示板', '参加あいさつ'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setPostCat(cat)}
                  className={`px-3 py-1.5 rounded-full text-[11.5px] font-bold border ${
                    postCat === cat
                      ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                      : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            {postCat === '参加あいさつ' && (
              <div className="px-3 py-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11.5px] font-bold text-[#111111]">
                Q. 参加のきっかけ・やってみたい活動は？
              </div>
            )}
            <textarea
              rows={4}
              maxLength={400}
              value={postBody}
              onChange={(e) => setPostBody(e.target.value)}
              placeholder="メンバーに共有したいことや自己紹介を入力してください"
              className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] p-3 text-[12.5px] resize-none outline-none focus:border-[#111111]"
            />
            <button
              type="button"
              disabled={!postBody.trim()}
              onClick={submitBoardPost}
              className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold disabled:opacity-45"
            >
              投稿する
            </button>
          </div>
        </div>
      )}

      {/* Sub-modal: Post Comments */}
      {activeCommentPost && (
        <div className="absolute inset-0 z-20 flex items-end justify-center">
          <div onClick={() => setActiveCommentPostId(null)} className="absolute inset-0 bg-[#111111]/40 anim-fade" />
          <div className="relative w-full max-w-[430px] max-h-[75dvh] bg-[#FFFFFF] rounded-t-3xl flex flex-col overflow-hidden anim-up">
            <div className="px-5 py-3.5 border-b border-[#E4E4E7] flex items-center justify-between">
              <h3 className="text-[14px] font-bold text-[#111111]">
                {activeCommentPost.authorName}さんの投稿コメント
              </h3>
              <button
                type="button"
                onClick={() => setActiveCommentPostId(null)}
                className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[12px] text-[#52525B]"
              >
                ✕
              </button>
            </div>
            <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-3">
              <p className="text-[12.5px] text-[#111111] pb-2 border-b border-[#F4F4F5]">
                {activeCommentPost.body}
              </p>
              {activeCommentPost.comments.length === 0 ? (
                <p className="text-[11.5px] text-[#71717A] text-center py-4">まだコメントがありません</p>
              ) : (
                activeCommentPost.comments.map((cm) => (
                  <div key={cm.id} className="p-2.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-0.5">
                    <div className="flex items-center justify-between text-[10.5px]">
                      <span className="font-bold text-[#111111]">{cm.authorName}</span>
                      <span className="text-[#71717A]">{cm.timeLabel}</span>
                    </div>
                    <p className="text-[12px] text-[#111111]">{cm.body}</p>
                  </div>
                ))
              )}
            </div>
            {(room.joined || isManager) && (
              <div className="p-3 border-t border-[#E4E4E7] flex items-center gap-2 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
                <input
                  type="text"
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  placeholder="コメントを入力..."
                  className="flex-1 rounded-full bg-[#F4F4F5] px-3.5 py-2 text-[12px] outline-none"
                />
                <button
                  type="button"
                  disabled={!commentDraft.trim()}
                  onClick={() => {
                    onAddBoardComment(activeCommentPost.id, commentDraft.trim());
                    setCommentDraft('');
                  }}
                  className="px-3.5 py-2 rounded-full bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold disabled:opacity-40"
                >
                  送信
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
