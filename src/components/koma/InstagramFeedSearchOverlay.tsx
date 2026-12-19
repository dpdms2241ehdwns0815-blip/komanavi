'use client';

import { KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { ModalPortal } from '@/components/ModalPortal';
import { UserAvatar } from '@/components/UserAvatar';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';

interface InstagramFeedSearchOverlayProps {
  values: Record<
    'activeFollowingIds' |
    'blockedUserIds' |
    'blockedUserSet' |
    'followingSet' |
    'handleToggleFollowUser' |
    'myPageSwipe' |
    'onBlockUser' |
    'onOpenProfileSettings' |
    'onToast' |
    'onUnblockUser' |
    'openTalkRequestModal' |
    'posts' |
    'profileFollowSummary' |
    'profileGridPosts' |
    'profileQuery' |
    'profileSearchOpen' |
    'profileTab' |
    'profileVoicePlaying' |
    'renderFeedTimelinePost' |
    'renderMyChrome' |
    'requests' |
    'resolvedProfileTarget' |
    'setBlockedListOpen' |
    'setComposerOpen' |
    'setFollowSheetState' |
    'setPendingConfirm' |
    'setProfileAvatarPhotoIdx' |
    'setProfileAvatarPreviewOpen' |
    'setProfileQuery' |
    'setProfileTab' |
    'setProfileTarget' |
    'toggleProfileVoice' |
  'uni',
    any
  >;
}

export function InstagramFeedSearchOverlay({ values }: InstagramFeedSearchOverlayProps) {
  const {
    activeFollowingIds,
    blockedUserIds,
    blockedUserSet,
    followingSet,
    handleToggleFollowUser,
    myPageSwipe,
    onBlockUser,
    onOpenProfileSettings,
    onToast,
    onUnblockUser,
    openTalkRequestModal,
    posts,
    profileFollowSummary,
    profileGridPosts,
    profileQuery,
    profileSearchOpen,
    profileTab,
    profileVoicePlaying,
    renderFeedTimelinePost,
    renderMyChrome,
    requests,
    resolvedProfileTarget,
    setBlockedListOpen,
    setComposerOpen,
    setFollowSheetState,
    setPendingConfirm,
    setProfileAvatarPhotoIdx,
    setProfileAvatarPreviewOpen,
    setProfileQuery,
    setProfileTab,
    setProfileTarget,
    toggleProfileVoice,
    uni
  } = values;
  return (
    <>
      {/* Editorial Minimalist Profile Sheet */}
      {resolvedProfileTarget && (
        <ModalPortal>
          <div
            {...(resolvedProfileTarget.isMe ? myPageSwipe : {})}
            role="dialog"
            aria-modal="true"
            aria-label={resolvedProfileTarget.isMe ? 'マイページ' : `${resolvedProfileTarget.name}のプロフィール`}
            tabIndex={-1}
            className={`absolute inset-0 z-50 bg-[var(--kn-surface)] flex flex-col overflow-hidden outline-none focus:outline-none ${resolvedProfileTarget.isMe ? '' : 'anim-slide'}`}
          >
            {resolvedProfileTarget.isMe ? renderMyChrome(() => setProfileTarget(null)) : (
            <header className="px-4 h-12 flex items-center justify-between gap-2 shrink-0 bg-[var(--kn-surface)]">
              <button
                type="button"
                aria-label="戻る"
                onClick={() => setProfileTarget(null)}
                className="w-8 h-8 -ml-1 rounded-full hover:bg-[var(--kn-surface)] text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
              >
                <CampusIcon name="chevronLeft" className="h-5 w-5" />
              </button>
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[16px] font-bold tracking-tight text-[var(--kn-text-primary)] truncate">
                  {resolvedProfileTarget.name}
                </span>
                <span role="img" aria-label=".ac.jp認証済み" className="inline-flex text-[var(--kn-link)]"><CampusIcon name="check" /></span>
              </div>
              <div className="w-8 shrink-0" aria-hidden="true" />
            </header>
            )}

            <div
              data-community-panel={resolvedProfileTarget.isMe || undefined}
              className={`flex-1 min-h-0 overflow-y-auto no-scrollbar px-3.5 pb-[calc(7rem+var(--sab))] ${resolvedProfileTarget.isMe ? 'space-y-[14px] koma-subtab-enter-right' : 'pt-1 space-y-3.5'}`}
            >
              {resolvedProfileTarget.isMe && profileSearchOpen ? (
                <input type="search" name="komanavi-profile-search" autoComplete="off" autoFocus value={profileQuery} onChange={(e: any) => setProfileQuery(e.target.value)}
                  aria-label="投稿を検索" placeholder="投稿・タグを検索"
                  className="block w-full min-w-0 min-h-[44px] rounded-2xl bg-white px-3 text-[16px] text-ink-primary" />
              ) : (() => {
                const profilePhotos = resolvedProfileTarget.photos ?? [];
                const visibleFaculty =
                  resolvedProfileTarget.showFaculty === false
                    ? resolvedProfileTarget.isMe
                      ? `${resolvedProfileTarget.faculty}（非公開）`
                      : null
                    : resolvedProfileTarget.faculty;
                const visibleYear =
                  resolvedProfileTarget.showGrade === false
                    ? resolvedProfileTarget.isMe
                      ? `${resolvedProfileTarget.year}（非公開）`
                      : null
                    : resolvedProfileTarget.year;
                const cleanAge =
                  resolvedProfileTarget.age &&
                  resolvedProfileTarget.age !== '非公開' &&
                  resolvedProfileTarget.age !== '未設定'
                    ? resolvedProfileTarget.age
                    : null;
                const cleanBirthplace =
                  resolvedProfileTarget.birthplace &&
                  resolvedProfileTarget.birthplace !== '非公開' &&
                  resolvedProfileTarget.birthplace !== '未設定'
                    ? resolvedProfileTarget.birthplace
                    : null;
                const subtitleParts = [
                  [visibleFaculty, visibleYear].filter(Boolean).join(' '),
                  uni,
                  cleanAge,
                ].filter(Boolean);
                const subtitleText = subtitleParts.join(' · ');
                const photoCaptions = profilePhotos
                  .map((p: any,i: any) => ({ idx: i + 1, caption: (p.caption ?? '').trim() }))
                  .filter((p: any) => p.caption.length > 0);
                const visibleFocusAreas =
                  resolvedProfileTarget.focusAreas && resolvedProfileTarget.focusAreas.length > 0
                    ? resolvedProfileTarget.focusAreas
                    : resolvedProfileTarget.tags;
                const hashtagItems = Array.from(
                  new Set(
                    [resolvedProfileTarget.lifeStyle, ...visibleFocusAreas]
                      .map((v: any) => (v ?? '').trim().replace(/^#+/, ''))
                      .filter(Boolean)
                  )
                );

                return (() => {
                  const hasLeadingRep =
                    profilePhotos.length > 0 &&
                    !profilePhotos[0]?.customUrl &&
                    !resolvedProfileTarget.avatarUrl;
                  const extraStartIdx = hasLeadingRep ? 0 : 1;
                  const extraCandidates = profilePhotos.slice(extraStartIdx);
                  const preferredOffset = extraCandidates.findIndex((p: any) => Boolean(p.customUrl));
                  const pickedPhotoIdx =
                    profilePhotos.length > 1
                      ? extraStartIdx + (preferredOffset >= 0 ? preferredOffset : 0)
                      : -1;
                  const badgePhoto = pickedPhotoIdx >= 0 ? profilePhotos[pickedPhotoIdx] : null;
                  const badgeSlideIdx =
                    pickedPhotoIdx >= 0 ? (hasLeadingRep ? pickedPhotoIdx + 1 : pickedPhotoIdx) : 0;
                  const remainingMoreCount = Math.max(0, profilePhotos.length - 2);

                  return (
                    <div className="bg-[#FFFFFF] rounded-[18px] p-4 space-y-4">
                      <div className="flex items-start gap-3">
                        <div className="relative shrink-0">
                          <button
                            type="button"
                            aria-label={`${resolvedProfileTarget.name}のプロフィール写真を見る`}
                            onClick={() => {
                              setProfileAvatarPhotoIdx(0);
                              setProfileAvatarPreviewOpen(true);
                            }}
                            className="rounded-full cursor-pointer ring-1 ring-black/[0.06] smooth-tap focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--kn-border-focus)] block"
                          >
                            <UserAvatar
                              doodleIdx={resolvedProfileTarget.doodleIdx}
                              customPhotoUrl={resolvedProfileTarget.avatarUrl}
                              sizeClass="w-[64px] h-[64px]"
                            />
                          </button>
                          {badgePhoto && (
                            <button
                              type="button"
                              aria-label={`登録写真（全${profilePhotos.length}枚）をスワイプして見る`}
                              onClick={() => {
                                setProfileAvatarPhotoIdx(badgeSlideIdx);
                                setProfileAvatarPreviewOpen(true);
                              }}
                              className="absolute -top-0.5 -right-1 z-10 w-7 h-7 rounded-full overflow-hidden ring-[2.5px] ring-[var(--kn-surface)] bg-[var(--kn-surface-subtle)] shadow-[var(--kn-shadow-xs)] smooth-tap"
                            >
                              <KomaPhotoAvatar photo={badgePhoto} sizeClass="w-7 h-7" />
                              {remainingMoreCount > 0 && (
                                <span className="absolute inset-0 bg-black/45 text-white text-[11px] font-bold font-num flex items-center justify-center">
                                  +{remainingMoreCount}
                                </span>
                              )}
                            </button>
                          )}
                        </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2 min-w-0">
                          <div className="min-w-0">
                            <div className="text-[18px] font-bold text-[var(--kn-text-primary)] tracking-tight truncate">
                              {resolvedProfileTarget.name}
                            </div>
                            {subtitleText && (
                              <div className="text-[13px] text-[var(--kn-text-secondary)] mt-0.5 leading-snug [overflow-wrap:anywhere]">
                                {subtitleText}
                              </div>
                            )}
                          </div>
                          {!resolvedProfileTarget.isMe && resolvedProfileTarget.userId && (
                            <button
                              type="button"
                              onClick={() => void handleToggleFollowUser(resolvedProfileTarget.userId)}
                              className={`px-3 py-1.5 rounded-[12px] text-[12px] font-bold shrink-0 transition-colors smooth-tap ${
                                followingSet.has(resolvedProfileTarget.userId)
                                  ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                                  : 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                              }`}
                            >
                              {followingSet.has(resolvedProfileTarget.userId) ? 'フォロー中' : 'フォロー'}
                            </button>
                          )}
                        </div>
                        <div className="mt-1.5 flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[12px] text-[var(--kn-text-muted)] min-w-0">
                          <span className="font-medium text-[var(--kn-text-secondary)]">
                            {resolvedProfileTarget.purposeBadge || '学内交流'}
                          </span>
                          {cleanBirthplace && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{cleanBirthplace}出身</span>
                            </>
                          )}
                          {profilePhotos.length > 1 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setProfileAvatarPhotoIdx(0);
                                  setProfileAvatarPreviewOpen(true);
                                }}
                                className="font-num font-semibold text-[var(--kn-brand)] smooth-tap"
                              >
                                写真{profilePhotos.length}枚
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 pt-3 border-t border-[var(--kn-border-subtle)] text-center">
                      <div className="py-0.5">
                        <div className="font-num text-[15px] font-bold text-[var(--kn-text-primary)] leading-tight">
                          {posts.filter((p: any) => p.authorId === resolvedProfileTarget.userId && !p.hiddenByMe).length}
                        </div>
                        <div className="text-[11px] text-[var(--kn-text-muted)] mt-0.5">投稿</div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setFollowSheetState({
                            open: true,
                            targetUserId: resolvedProfileTarget.userId,
                            targetName: resolvedProfileTarget.name,
                            kind: 'following',
                          })
                        }
                        className="py-0.5 rounded-xl hover:bg-[var(--kn-surface-subtle)] transition-colors smooth-tap"
                      >
                        <div className="font-num text-[15px] font-bold text-[var(--kn-text-primary)] leading-tight">
                          {profileFollowSummary?.targetUserId === resolvedProfileTarget.userId
                            ? profileFollowSummary.followingCount
                            : resolvedProfileTarget.isMe
                              ? activeFollowingIds.length
                              : 0}
                        </div>
                        <div className="text-[11px] text-[var(--kn-text-muted)] mt-0.5">フォロー</div>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setFollowSheetState({
                            open: true,
                            targetUserId: resolvedProfileTarget.userId,
                            targetName: resolvedProfileTarget.name,
                            kind: 'followers',
                          })
                        }
                        className="py-0.5 rounded-xl hover:bg-[var(--kn-surface-subtle)] transition-colors smooth-tap"
                      >
                        <div className="font-num text-[15px] font-bold text-[var(--kn-text-primary)] leading-tight">
                          {profileFollowSummary?.targetUserId === resolvedProfileTarget.userId
                            ? profileFollowSummary.followerCount
                            : 0}
                        </div>
                        <div className="text-[11px] text-[var(--kn-text-muted)] mt-0.5">フォロワー</div>
                      </button>
                    </div>

                    {photoCaptions.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {photoCaptions.map((item: any) => {
                          const hasLeadingRep =
                            profilePhotos.length > 0 &&
                            !profilePhotos[0]?.customUrl &&
                            !resolvedProfileTarget.avatarUrl;
                          return (
                            <button
                              key={item.idx}
                              type="button"
                              onClick={() => {
                                setProfileAvatarPhotoIdx(hasLeadingRep ? item.idx : item.idx - 1);
                                setProfileAvatarPreviewOpen(true);
                              }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[var(--kn-surface-subtle)] text-[12px] text-[var(--kn-text-primary)] max-w-full smooth-tap"
                            >
                              <CampusIcon name="camera" className="w-3 h-3 text-[var(--kn-text-secondary)] shrink-0" />
                              <span className="truncate">{item.caption}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {(hashtagItems.length > 0 || resolvedProfileTarget.voiceIntroUrl) && (
                      <div className="pt-2.5 border-t border-[var(--kn-border-subtle)] space-y-2.5">
                        {hashtagItems.length > 0 && (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            {hashtagItems.map((tag: any) => (
                              <span
                                key={tag}
                                className="max-w-full [overflow-wrap:anywhere] text-[12px] font-semibold text-brand leading-relaxed"
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}

                        {resolvedProfileTarget.voiceIntroUrl && (
                          <button
                            type="button"
                            onClick={() => toggleProfileVoice(resolvedProfileTarget.voiceIntroUrl)}
                            className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-between gap-3 transition-colors smooth-tap"
                          >
                            <span className="inline-flex items-center gap-2.5 min-w-0">
                              <span className="w-7 h-7 rounded-full bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] flex items-center justify-center shrink-0">
                                {profileVoicePlaying ? (
                                  <span aria-hidden="true" className="w-2.5 h-3 border-x-[3px] border-current" />
                                ) : (
                                  <span aria-hidden="true" className="ml-0.5 text-xs">▶</span>
                                )}
                              </span>
                              <span className="text-[13px] font-semibold text-[var(--kn-text-primary)] truncate">
                                音声プロフィールを聴く
                              </span>
                            </span>
                            <span className="font-num text-[12px] font-semibold text-[var(--kn-text-secondary)] shrink-0">
                              {profileVoicePlaying
                                ? '再生中'
                                : resolvedProfileTarget.voiceIntroDurationSec
                                  ? `${resolvedProfileTarget.voiceIntroDurationSec}秒`
                                  : '再生'}
                            </span>
                          </button>
                        )}
                      </div>
                    )}

                    {/* Slim iOS Action Row */}
                    {resolvedProfileTarget.isMe ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              onOpenProfileSettings?.();
                            }}
                            className="min-h-[44px] rounded-[12px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[13px] font-bold text-[var(--kn-text-primary)] transition-colors kn-press"
                          >
                            プロフィール編集
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setProfileTarget(null);
                              setComposerOpen(true);
                            }}
                            className="min-h-[44px] rounded-[12px] bg-brand hover:bg-[var(--kn-brand-hover)] text-white text-[13px] font-bold transition-colors kn-press"
                          >
                            写真を投稿
                          </button>
                        </div>
                        {blockedUserIds.length > 0 && onUnblockUser && (
                          <button
                            type="button"
                            onClick={() => setBlockedListOpen(true)}
                            className="w-full min-h-[40px] rounded-[12px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-bold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] transition-colors smooth-tap"
                          >
                            ブロック中のユーザー ({blockedUserIds.length}) を解除
                          </button>
                        )}
                      </div>
                    ) : !FIRST_RELEASE_FEATURE_FLAGS.enableKomaPersonalRequests ? null : (() => {
                      const nowMs = Date.now();
                      const declReq = requests.find((r: any) => {
                        if (r.targetAuthorId !== resolvedProfileTarget.userId || r.status !== 'declined') return false;
                        const ts = Date.parse(r.declinedAt || r.createdAt || '');
                        return !Number.isFinite(ts) || nowMs - ts < 30 * 24 * 60 * 60 * 1000;
                      });
                      const hasPendingReq = requests.some((r: any) => {
                        if (r.targetAuthorId !== resolvedProfileTarget.userId || r.status !== 'pending') return false;
                        const ts = Date.parse(r.createdAt || '');
                        return !Number.isFinite(ts) || nowMs - ts < 3 * 24 * 60 * 60 * 1000;
                      });
                      const blocked = Boolean(declReq || hasPendingReq);
                      return (
                        <button
                          type="button"
                          disabled={blocked}
                          onClick={() => openTalkRequestModal(resolvedProfileTarget.userId, resolvedProfileTarget.name)}
                          className={`w-full h-11 rounded-[12px] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors smooth-tap ${
                            blocked
                              ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] cursor-not-allowed'
                              : 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                          }`}
                        >
                          <CampusIcon name="mail" className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            {declReq
                              ? '辞退済み（1ヶ月制限中）'
                              : hasPendingReq
                                ? 'リクエスト済み（3日間有効）'
                                : 'トークリクエストを送る'}
                          </span>
                        </button>
                      );
                    })()}
                    {!resolvedProfileTarget.isMe &&
                      resolvedProfileTarget.userId &&
                      (onBlockUser || onUnblockUser) &&
                      (() => {
                        const isPeerBlocked = blockedUserSet.has(resolvedProfileTarget.userId);
                        if (isPeerBlocked && !onUnblockUser) return null;
                        if (!isPeerBlocked && !onBlockUser) return null;
                        return (
                          <button
                            type="button"
                            onClick={() => {
                              if (isPeerBlocked) {
                                void Promise.resolve(onUnblockUser?.(resolvedProfileTarget.userId)).then((ok: any) => {
                                  if (ok !== false) {
                                    onToast?.(`${resolvedProfileTarget.name}さんのブロックを解除しました`);
                                  }
                                });
                                return;
                              }
                              setPendingConfirm({
                                title: `${resolvedProfileTarget.name}さんをブロックしますか？`,
                                message: '今後このユーザーの投稿がフィードに表示されなくなります。',
                                confirmLabel: 'ブロックする',
                                danger: true,
                                onConfirm: () => {
                                  setPendingConfirm(null);
                                  const targetId = resolvedProfileTarget.userId;
                                  const targetName = resolvedProfileTarget.name;
                                  setProfileTarget(null);
                                  void Promise.resolve(onBlockUser?.(targetId, targetName))
                                    .then(() => {
                                      onToast?.(`${targetName}さんをブロックしました`);
                                    })
                                    .catch((error: any) => {
                                      onToast?.(error instanceof Error ? error.message : 'ブロックを保存できませんでした');
                                    });
                                },
                              });
                            }}
                            className={`w-full min-h-[38px] rounded-[12px] text-[12px] font-bold transition-colors smooth-tap ${
                              isPeerBlocked
                                ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)]'
                                : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-status-danger)] hover:bg-[var(--kn-surface-hover)]'
                            }`}
                          >
                            {isPeerBlocked ? 'ブロックを解除する' : 'このユーザーをブロック'}
                          </button>
                        );
                      })()}
                  </div>
                  );
                })();
              })()}


              <div className="rounded-[18px] bg-[var(--kn-surface)] overflow-hidden">
                {resolvedProfileTarget.isMe ? (
                  <div className="p-2.5">
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-[12px] bg-[var(--kn-surface-subtle)]">
                      <button
                        type="button"
                        aria-pressed={profileTab === 'grid'}
                        onClick={() => setProfileTab('grid')}
                        className={`min-h-[36px] rounded-[12px] text-[12px] font-bold transition-colors smooth-tap ${
                          profileTab === 'grid'
                            ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                            : 'text-[var(--kn-text-secondary)]'
                        }`}
                      >
                        投稿一覧
                      </button>
                      <button
                        type="button"
                        aria-pressed={profileTab === 'saved'}
                        onClick={() => setProfileTab('saved')}
                        className={`min-h-[36px] rounded-[12px] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors smooth-tap ${
                          profileTab === 'saved'
                            ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                            : 'text-[var(--kn-text-secondary)]'
                        }`}
                      >
                        <CampusIcon name="bookmark" className="w-3.5 h-3.5" />
                        <span>保存済み</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="px-4 py-3 flex items-center justify-between">
                    <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">投稿一覧</span>
                    <span className="font-num text-[12px] font-semibold text-[var(--kn-text-secondary)]">
                      {profileGridPosts.length}件
                    </span>
                  </div>
                )}

                {profileGridPosts.length === 0 ? (
                  <div className="py-12 px-4 border-t border-[var(--kn-border-subtle)] flex flex-col items-center justify-center gap-2 text-center">
                    <CampusIcon name="camera" className="w-5 h-5 text-[var(--kn-text-muted)]" />
                    <span className="text-[12px] text-[var(--kn-text-secondary)]">{profileSearchOpen && profileQuery.trim() ? '該当する投稿がありません' : 'まだ投稿がありません'}</span>
                  </div>
                ) : (
                  <div className="border-t border-[var(--kn-border-subtle)]">
                    {profileGridPosts.map((gp: any,idx: any) => renderFeedTimelinePost(gp, idx))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

    </>
  );
}
