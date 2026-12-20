'use client';

import Image from 'next/image';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { InlineBodyComposer } from '@/components/InlineBodyComposer';
import { ModalPortal } from '@/components/ModalPortal';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import { UserAvatar } from '@/components/UserAvatar';
import { remapInlineBodyMarkers, stripInlineImageMarkers } from '@/lib/inlineBodyImages';

export interface CampusInstagramPostOverlayProps {
  values: Record<
    'FILTER_CSS'
    | 'composerOpen'
    | 'composerSheet'
    | 'setComposerOpen'
    | 'setComposeTool'
    | 'myDoodleIdx'
    | 'myAvatarUrl'
    | 'myName'
    | 'currentFreePeriod'
    | 'shareFreePeriod'
    | 'setShareFreePeriod'
    | 'sharedGroupDraft'
    | 'setSharedGroupDraft'
    | 'feedInlineComposerRef'
    | 'newCaption'
    | 'setComposerError'
    | 'setNewCaption'
    | 'newPhotos'
    | 'newFilter'
    | 'newPhotosRef'
    | 'setNewPhotos'
    | 'photoInput'
    | 'handleComposerPhotos'
    | 'setNewFilter'
    | 'composeTool'
    | 'newSpot'
    | 'spotInput'
    | 'setNewSpot'
    | 'newTagsText'
    | 'tagsInput'
    | 'setNewTagsText'
    | 'eligibleGroupRooms'
    | 'composerError'
    | 'photosUploading'
    | 'publishing'
    | 'handlePublishPost',
    any
  >;
}

export function CampusInstagramPostOverlay({ values }: CampusInstagramPostOverlayProps) {
  const {
    FILTER_CSS,
    composerOpen,
    composerSheet,
    setComposerOpen,
    setComposeTool,
    myDoodleIdx,
    myAvatarUrl,
    myName,
    currentFreePeriod,
    shareFreePeriod,
    setShareFreePeriod,
    sharedGroupDraft,
    setSharedGroupDraft,
    feedInlineComposerRef,
    newCaption,
    setComposerError,
    setNewCaption,
    newPhotos,
    newFilter,
    newPhotosRef,
    setNewPhotos,
    photoInput,
    handleComposerPhotos,
    setNewFilter,
    composeTool,
    newSpot,
    spotInput,
    setNewSpot,
    newTagsText,
    tagsInput,
    setNewTagsText,
    eligibleGroupRooms,
    composerError,
    photosUploading,
    publishing,
    handlePublishPost,
  } = values;

  return (
    <>
      {composerOpen && (
        <ModalPortal>
          <div ref={composerSheet.overlayRef} className="fixed inset-0 z-[100] bg-[var(--kn-surface)]">
            <div
              ref={composerSheet.sheetRef}
              data-editor="feed"
              {...composerSheet.bodyHandlers}
              className="absolute inset-0 flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden rounded-none bg-[var(--kn-surface)] pb-[var(--sab)]"
            >
              <header
                data-app-header
                ref={composerSheet.headerDragZoneRef}
                {...composerSheet.headerHandlers}
                className="grid shrink-0 grid-cols-[5.5rem_minmax(0,1fr)_5.5rem] items-center gap-2 border-b border-[var(--kn-border-subtle)] px-4 pb-2 pt-[calc(var(--sat)+6px)] select-none"
              >
                <button
                  type="button"
                  aria-label="投稿を閉じる"
                  onClick={() => { setComposerOpen(false); setComposeTool(null); }}
                  className="flex h-11 w-11 items-center justify-center justify-self-start rounded-full text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] kn-press smooth-tap"
                >
                  <CampusIcon name="close" className="w-5 h-5" />
                </button>
                <h3 className="text-center text-[15px] font-bold text-[var(--kn-text-primary)] truncate">新規投稿</h3>
                <button
                  type="button"
                  disabled={photosUploading || publishing}
                  onClick={() => void handlePublishPost()}
                  className="justify-self-end whitespace-nowrap min-h-[36px] rounded-full bg-[var(--kn-brand)] px-3.5 py-1.5 text-[13px] font-bold text-[var(--kn-brand-ink)] enabled:hover:bg-[var(--kn-brand-hover)] disabled:opacity-45 kn-press smooth-tap"
                >
                  {photosUploading ? '準備中…' : publishing ? '投稿中…' : '投稿する'}
                </button>
              </header>
              <div ref={composerSheet.scrollRef} className="kn-feed-paper flex flex-col flex-1 min-h-0 overflow-y-auto no-scrollbar">
                <div className="kn-byline">
                  <UserAvatar doodleIdx={myDoodleIdx} customPhotoUrl={myAvatarUrl} sizeClass="h-8 w-8 shrink-0" />
                  <span className="truncate">{myName || 'あなた'}</span>
                  {currentFreePeriod && (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={shareFreePeriod}
                      onClick={() => setShareFreePeriod((v: any) => !v)}
                      className={`ml-auto inline-flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 kn-control text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors kn-press smooth-tap ${
                        shareFreePeriod
                          ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                      }`}
                    >
                      <span>{currentFreePeriod.label}</span>
                      <span className="text-[11px] opacity-85">{shareFreePeriod ? 'ON' : 'OFF'}</span>
                    </button>
                  )}
                </div>
              {/* Attached Group Recruitment Card Badge */}
              {sharedGroupDraft && (
                <div className="px-3.5 py-2.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface)] text-[var(--kn-text-primary)] flex items-center justify-center shrink-0">
                      <CampusIcon name="users" className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">募集を添付中</div>
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">{sharedGroupDraft.title}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="グループの添付を外す"
                    onClick={() => setSharedGroupDraft(null)}
                    className="w-9 h-9 -mr-1 rounded-full flex items-center justify-center shrink-0 kn-press smooth-tap"
                  >
                    <span className="w-8 h-8 rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] flex items-center justify-center">
                      <CampusIcon name="close" className="w-3.5 h-3.5" />
                    </span>
                  </button>
                </div>
              )}
                <div className="kn-feed-writing">
                  <InlineBodyComposer
                    composerRef={feedInlineComposerRef}
                    value={newCaption}
                    onChange={(nextVal: any) => {
                      setComposerError(null);
                      setNewCaption(nextVal);
                    }}
                    images={newPhotos.map((src: any) => ({
                      key: src,
                      url: src,
                      filterClassName: FILTER_CSS[newFilter],
                    }))}
                    maxImages={4}
                    ariaLabel="投稿本文"
                    minRows={4}
                    maxVisibleChars={140}
                    textareaClassName="text-[16px] leading-[1.7]"
                    placeholder="本文を入力（カーソル位置に画像を挿入できます）"
                    onRemoveImage={(key: any) => {
                      const prevPhotos = newPhotosRef.current;
                      const nextPhotos = prevPhotos.filter((p: any) => p !== key);
                      setNewPhotos(nextPhotos);
                      setNewCaption((cap: any) => remapInlineBodyMarkers(cap, prevPhotos, nextPhotos));
                    }}
                    onRequestPickInlineImage={() => photoInput.current?.click()}
                  />
                </div>
                {newPhotos.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-4 gap-2">
                      {newPhotos.map((src: any,i: any) => (
                        <div key={i} className="relative aspect-square rounded-[var(--kn-radius-xs)] overflow-hidden bg-[var(--kn-surface-subtle)]">
                          <Image src={src} alt="" fill sizes="100px" className={`object-cover ${FILTER_CSS[newFilter]}`} />
                          <button
                            type="button"
                            onClick={() => {
                              const prevPhotos = newPhotosRef.current;
                              const nextPhotos = prevPhotos.filter((_: any,idx: any) => idx !== i);
                              setNewPhotos(nextPhotos);
                              setNewCaption((cap: any) => remapInlineBodyMarkers(cap, prevPhotos, nextPhotos));
                            }}
                            aria-label="写真を削除"
                            className="absolute top-0 right-0 w-9 h-9 flex items-center justify-center kn-press smooth-tap"
                          >
                            <span className="w-6 h-6 rounded-full bg-black/75 text-[var(--kn-brand-ink)] flex items-center justify-center">
                              <CampusIcon name="close" className="w-3 h-3" />
                            </span>
                          </button>
                        </div>
                      ))}
                      {newPhotos.length < 4 && (
                        <label className="aspect-square rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] flex flex-col items-center justify-center text-[20px] text-[var(--kn-text-secondary)] cursor-pointer transition kn-press">
                          +
                          <input type="file" accept={UNIVERSAL_IMAGE_ACCEPT} multiple className="hidden" onChange={(e: any) => handleComposerPhotos(e)} />
                        </label>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {(
                        [
                          { id: 'none', label: 'オリジナル' },
                          { id: 'film', label: 'フィルム風' },
                          { id: 'mono', label: 'モノクロ' },
                          { id: 'vivid', label: '鮮やか' },
                        ] as const
                      ).map((f: any) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setNewFilter(f.id)}
                          className={`min-h-[36px] px-3 py-1.5 kn-control text-[12px] font-semibold whitespace-nowrap transition kn-press smooth-tap ${
                            newFilter === f.id
                              ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                              : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <div className="kn-write-tools">
                {composerError && <p role="alert" className="px-5 text-[13px] text-[var(--kn-status-danger)]">{composerError}</p>}
                {(composeTool === 'spot' || newSpot) && <label>
                  <CampusIcon name="pin" className="w-4 h-4" />
                  <input ref={spotInput} type="text" maxLength={32} value={newSpot} aria-label="場所" placeholder="場所を入力"
                    onChange={e => setNewSpot(e.target.value)} />
                  <button type="button" aria-label="場所を削除" className="kn-press" onClick={() => { setNewSpot(''); setComposeTool(null); }}>×</button>
                </label>}
                {(composeTool === 'tags' || newTagsText) && <label>
                  <span className="text-[var(--kn-brand)]">#</span>
                  <input ref={tagsInput} type="text" maxLength={60} value={newTagsText} aria-label="タグ" placeholder="スペースで区切って入力"
                    onChange={e => setNewTagsText(e.target.value)} />
                  <button type="button" aria-label="タグを削除" className="kn-press" onClick={() => { setNewTagsText(''); setComposeTool(null); }}>×</button>
                </label>}
                <div className="kn-write-meta">
                  <span className="tabular-nums">{newPhotos.length ? '写真 ' + newPhotos.length + '/4 · 位置情報は自動削除' : ''}</span>
                  <span className="kn-count tabular-nums">{Math.max(0, 140 - stripInlineImageMarkers(newCaption).length)}</span>
                </div>
                {composeTool === 'group' && eligibleGroupRooms.length > 0 && (
                  <div className="px-4 pb-2 space-y-1.5">
                    <div className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                      参加中・作成した募集を添付（1件）
                    </div>
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                      {eligibleGroupRooms.map((room: any) => {
                        const selected = sharedGroupDraft?.id === room.id;
                        return (
                          <button
                            key={room.id}
                            type="button"
                            onClick={() => {
                              setSharedGroupDraft(
                                selected ? null : { id: room.id, title: room.title, category: room.category }
                              );
                              setComposeTool(null);
                            }}
                            className={`min-h-[36px] px-3 py-1.5 kn-control text-[12px] font-semibold shrink-0 max-w-[200px] truncate transition-colors kn-press smooth-tap ${
                              selected
                                ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                                : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
                            }`}
                          >
                            {room.title}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="kn-tool-row">
                  <input ref={photoInput} type="file" accept={UNIVERSAL_IMAGE_ACCEPT} multiple hidden onChange={e => handleComposerPhotos(e)} />
                  <button type="button" className="kn-press" disabled={newPhotos.length >= 4 || photosUploading} onClick={() => photoInput.current?.click()}>
                    <CampusIcon name="camera" className="w-5 h-5" />写真
                  </button>
                  <button type="button" className="kn-press" aria-pressed={!!newSpot || composeTool === 'spot'} onClick={() => {
                    setComposeTool('spot'); requestAnimationFrame(() => spotInput.current?.focus());
                  }}><CampusIcon name="pin" className="w-5 h-5" />場所</button>
                  <button type="button" className="kn-press" aria-pressed={!!newTagsText || composeTool === 'tags'} onClick={() => {
                    setComposeTool('tags'); requestAnimationFrame(() => tagsInput.current?.focus());
                  }}><b className="text-[19px]">#</b>タグ</button>
                  {eligibleGroupRooms.length > 0 && (
                    <button
                      type="button"
                      className="kn-press"
                      aria-pressed={Boolean(sharedGroupDraft) || composeTool === 'group'}
                      onClick={() => setComposeTool((cur: any) => (cur === 'group' ? null : 'group'))}
                    >
                      <CampusIcon name="users" className="w-5 h-5" />募集
                    </button>
                  )}
                  <button type="button" aria-label="キーボードを閉じる" className="ml-auto kn-press" onClick={e => {
                    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
                    e.currentTarget.blur(); setComposeTool(null);
                  }}><CampusIcon name="chevronDown" className="w-5 h-5" /></button>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
}
