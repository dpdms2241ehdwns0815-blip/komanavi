import React from 'react';
import NextImage from 'next/image';
import { showAppToast } from '@/lib/appToast';
import { ModalPortal } from '@/components/ModalPortal';
import { UserAvatar } from '@/components/UserAvatar';
import { AppIcon } from '@/components/AppIcon';
import { isAndroidNativeApp, saveMediaUrlFile, shareDataUrlNative } from '@/lib/nativeFileSaver';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import type { UniversityName } from '@/types/komanavi';

interface FriendInfo {
  name: string;
  doodleIdx?: number;
  uni?: string;
  faculty?: string;
  uid?: string;
}

interface MyPageQrModalProps {
  open: boolean;
  qrCameraOn: boolean;
  setQrCameraOn: React.Dispatch<React.SetStateAction<boolean>>;
  qrVideoRef: React.RefObject<HTMLVideoElement | null>;
  qrDataUrl: string | null;
  qrScanStatus: string | null;
  setQrScanStatus: React.Dispatch<React.SetStateAction<string | null>>;
  qrLinkBoxOpen: boolean;
  setQrLinkBoxOpen: React.Dispatch<React.SetStateAction<boolean>>;
  qrLinkInput: string;
  setQrLinkInput: React.Dispatch<React.SetStateAction<string>>;
  setShowQrModal: React.Dispatch<React.SetStateAction<boolean>>;
  inviteUrl: string;
  profile: {
    nickname: string;
    doodleIdx: number;
    customPhotoUrl: string | null;
    uni: UniversityName;
    faculty: string;
    year: string;
    onQrFriendAdded: (friendInfo?: FriendInfo) => void;
  };
  buildMyQrCardPngDataUrl: (params: {
    qrDataUrl: string;
    nickname: string;
    uni: string;
    faculty: string;
    year: string;
  }) => Promise<string | null>;
  parseFriendInvitePayload: (rawText: string) => FriendInfo | null;
  handleDecodeQrImageFile: (file: File, fromCamera: boolean) => Promise<void>;
}

export function MyPageQrModal({
  open,
  qrCameraOn,
  setQrCameraOn,
  qrVideoRef,
  qrDataUrl,
  qrScanStatus,
  setQrScanStatus,
  qrLinkBoxOpen,
  setQrLinkBoxOpen,
  qrLinkInput,
  setQrLinkInput,
  setShowQrModal,
  inviteUrl,
  profile,
  buildMyQrCardPngDataUrl,
  parseFriendInvitePayload,
  handleDecodeQrImageFile,
}: MyPageQrModalProps) {
  if (!open) return null;

  return (
        <ModalPortal>
          <div className="absolute inset-0 lg:left-[82px] xl:left-[238px] z-[80] flex items-center justify-center overflow-hidden">
            {!qrCameraOn && (
              <div
                aria-hidden="true"
                onClick={() => {
                  setQrCameraOn(false);
                  setShowQrModal(false);
                }}
                className="hidden md:block kn-tablet-scrim-in absolute inset-0 bg-[#191F28]/5"
              />
            )}
            <div
              role="dialog"
              aria-modal="true"
              aria-label="マイQR"
              className={`relative w-full h-full flex flex-col overflow-hidden anim-fade ${
                qrCameraOn
                  ? 'bg-[#191F28] text-white'
                  : 'bg-[var(--kn-bg)] text-[var(--kn-text-primary)] md:max-w-[520px] md:h-[min(82dvh,760px)] md:rounded-[24px] md:border md:border-[var(--kn-border-subtle)] md:shadow-[0_24px_64px_rgba(17,24,39,0.22)] kn-tablet-modal-pop'
              }`}
            >
            {qrCameraOn ? (
              <div className="relative flex-1 flex flex-col overflow-hidden bg-[#191F28]">
                <video ref={qrVideoRef} playsInline muted className="absolute inset-0 w-full h-full object-cover" />
                <div className="relative z-10 px-4 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pb-2 flex items-center justify-between">
                  <button
                    type="button"
                    aria-label="マイQRへ戻る"
                    onClick={() => setQrCameraOn(false)}
                    className="w-[44px] h-[44px] rounded-full bg-[#191F28]/70 text-white flex items-center justify-center smooth-tap kn-press"
                  >
                    <AppIcon name="chevronLeft" className="w-5 h-5" />
                  </button>
                  <span className="text-[15px] font-bold text-white">
                    QRスキャン
                  </span>
                  <button
                    type="button"
                    aria-label="マイQRを表示"
                    onClick={() => setQrCameraOn(false)}
                    className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface)] p-2 flex items-center justify-center smooth-tap kn-press"
                  >
                    {qrDataUrl ? (
                      <NextImage src={qrDataUrl} alt="マイQR" width={26} height={26} className="w-full h-full object-contain" />
                    ) : (
                      <AppIcon name="link" className="w-4 h-4 text-[var(--kn-text-primary)]" />
                    )}
                  </button>
                </div>

                <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-8 pointer-events-none">
                  <div className="relative w-60 h-60">
                    <span className="absolute top-0 left-0 w-8 h-8 border-t-[3px] border-l-[3px] border-white rounded-tl-[12px]" />
                    <span className="absolute top-0 right-0 w-8 h-8 border-t-[3px] border-r-[3px] border-white rounded-tr-[12px]" />
                    <span className="absolute bottom-0 left-0 w-8 h-8 border-b-[3px] border-l-[3px] border-white rounded-bl-[12px]" />
                    <span className="absolute bottom-0 right-0 w-8 h-8 border-b-[3px] border-r-[3px] border-white rounded-br-[12px]" />
                  </div>
                  {qrScanStatus && (
                    <div className="mt-5 px-3.5 py-2 rounded-[12px] bg-[#191F28]/80 text-white text-[12px] font-medium text-center max-w-[260px]">
                      {qrScanStatus}
                    </div>
                  )}
                </div>

                <div className="relative z-10 px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] flex items-center justify-center">
                  <label className="min-w-[44px] h-[44px] px-5 rounded-[12px] bg-[var(--kn-surface)] text-[var(--kn-text-primary)] text-[13px] font-bold cursor-pointer inline-flex items-center gap-2 smooth-tap kn-press">
                    <AppIcon name="image" className="w-4 h-4" />
                    <span>画像から読み取る</span>
                    <input
                      type="file"
                      accept={UNIVERSAL_IMAGE_ACCEPT}
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) void handleDecodeQrImageFile(file, true);
                      }}
                    />
                  </label>
                </div>
              </div>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col">
                {/* Clean Fullscreen Native Header */}
                <div className="px-4 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pb-2 flex items-center justify-between shrink-0">
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={() => {
                      setQrCameraOn(false);
                      setQrLinkBoxOpen(false);
                      setShowQrModal(false);
                    }}
                    className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-primary)] flex items-center justify-center smooth-tap kn-press"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>

                  <h2 className="text-[16px] font-bold tracking-[-0.02em] text-[var(--kn-text-primary)]">
                    マイQR
                  </h2>

                  <button
                    type="button"
                    aria-label="QRコードをスキャン"
                    onClick={() => {
                      setQrScanStatus(null);
                      setQrCameraOn(true);
                    }}
                    className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-primary)] flex items-center justify-center smooth-tap kn-press"
                  >
                    <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
                      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
                      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
                      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
                      <rect x="7" y="7" width="4" height="4" rx="0.5" />
                      <rect x="13" y="7" width="4" height="4" rx="0.5" />
                      <rect x="7" y="13" width="4" height="4" rx="0.5" />
                      <path d="M13 13h4v4h-4z" />
                    </svg>
                  </button>
                </div>

                {/* Centered Clean Flat QR Stage */}
                <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 py-4 flex flex-col items-center justify-center">
                  <div className="w-full max-w-[336px] space-y-3">
                    <div className="rounded-[24px] bg-[var(--kn-surface)] px-6 pt-6 pb-7 flex flex-col items-center text-center">
                      <div className="flex items-center gap-2.5 mb-5 max-w-full">
                        <UserAvatar
                          doodleIdx={profile.doodleIdx}
                          customPhotoUrl={profile.customPhotoUrl}
                          sizeClass="w-10 h-10 shrink-0"
                        />
                        <div className="min-w-0 text-left">
                          <div className="text-[16px] font-bold tracking-[-0.02em] text-[var(--kn-text-primary)] truncate">
                            {(profile.nickname || 'guest').replace(/^@/, '')}
                          </div>
                          <div className="font-num text-[12px] text-[var(--kn-text-muted)] truncate">
                            {profile.uni}
                            {profile.faculty ? ` · ${profile.faculty}` : ''}
                            {profile.year ? ` ${profile.year}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="relative w-[224px] h-[224px] bg-[var(--kn-surface)] flex items-center justify-center">
                        {qrDataUrl ? (
                          <NextImage
                            src={qrDataUrl}
                            alt="マイQR"
                            width={224}
                            height={224}
                            unoptimized
                            className="w-full h-full object-contain block"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[12px] text-[var(--kn-text-muted)]">
                            読み込み中...
                          </div>
                        )}
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                          <div className="w-11 h-11 rounded-[12px] bg-[var(--kn-surface)] p-1 overflow-hidden flex items-center justify-center">
                            <NextImage
                              src="/assets/brand/komanavi-logo.png"
                              alt="コマナビ"
                              width={36}
                              height={36}
                              className="w-full h-full rounded-[8px] object-cover"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Flat 3-Action Row */}
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const pngUrl = qrDataUrl
                            ? await buildMyQrCardPngDataUrl({
                                qrDataUrl,
                                nickname: profile.nickname || 'コマナビ生',
                                uni: profile.uni,
                                faculty: profile.faculty,
                                year: profile.year,
                              })
                            : null;
                          if (pngUrl && isAndroidNativeApp()) {
                            await shareDataUrlNative({
                              dataUrl: pngUrl,
                              filename: 'komanavi_my_qr.png',
                              title: 'コマナビ マイQR',
                              text: inviteUrl,
                            });
                            setQrScanStatus('共有メニューを開きました');
                            return;
                          }
                          if (typeof navigator !== 'undefined' && navigator.share) {
                            try {
                              await navigator.share({
                                title: 'コマナビ マイQR',
                                text: `${profile.nickname || 'コマナビ生'}さんと友だちになろう`,
                                url: inviteUrl,
                              });
                              return;
                            } catch {
                              // fallback to clipboard below
                            }
                          }
                          await navigator.clipboard?.writeText(inviteUrl).catch(() => undefined);
                          showAppToast('招待リンクをコピーしました');
                        }}
                        className="min-h-[44px] min-w-[44px] rounded-[16px] bg-[var(--kn-surface)] py-3.5 px-2 flex flex-col items-center gap-1.5 text-[var(--kn-text-primary)] smooth-tap kn-press"
                      >
                        <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <circle cx="18" cy="5" r="3" />
                          <circle cx="6" cy="12" r="3" />
                          <circle cx="18" cy="19" r="3" />
                          <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                          <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                        </svg>
                        <span className="text-[12px] font-semibold">共有</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(inviteUrl);
                            showAppToast('招待リンクをコピーしました');
                          } catch {
                            setQrScanStatus('リンクのコピーに失敗しました');
                          }
                        }}
                        className="min-h-[44px] min-w-[44px] rounded-[16px] bg-[var(--kn-surface)] py-3.5 px-2 flex flex-col items-center gap-1.5 text-[var(--kn-text-primary)] smooth-tap kn-press"
                      >
                        <AppIcon name="link" className="w-[18px] h-[18px]" />
                        <span className="text-[12px] font-semibold">リンクコピー</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          if (!qrDataUrl) return;
                          const pngUrl = await buildMyQrCardPngDataUrl({
                            qrDataUrl,
                            nickname: profile.nickname || 'コマナビ生',
                            uni: profile.uni,
                            faculty: profile.faculty,
                            year: profile.year,
                          });
                          const outUrl = pngUrl || qrDataUrl;
                          await saveMediaUrlFile({
                            url: outUrl,
                            filename: `komanavi_my_qr_${Date.now()}.png`,
                            mimeType: 'image/png',
                            feedback: 'image',
                          });
                        }}
                        className="min-h-[44px] min-w-[44px] rounded-[16px] bg-[var(--kn-surface)] py-3.5 px-2 flex flex-col items-center gap-1.5 text-[var(--kn-text-primary)] smooth-tap kn-press"
                      >
                        <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                          <polyline points="7 10 12 15 17 10" />
                          <line x1="12" y1="15" x2="12" y2="3" />
                        </svg>
                        <span className="text-[12px] font-semibold">保存</span>
                      </button>
                    </div>

                    {qrLinkBoxOpen && (
                      <div className="rounded-[16px] bg-[var(--kn-surface)] p-2.5 flex items-center gap-2 anim-fade">
                        <input
                          type="url"
                          value={qrLinkInput}
                          onChange={(e) => setQrLinkInput(e.target.value)}
                          placeholder="招待リンクを貼り付け"
                          className="kn-input flex-1 min-w-0 h-[44px] px-3"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const parsed = parseFriendInvitePayload(qrLinkInput);
                            if (!parsed) {
                              setQrScanStatus('有効な招待リンクではありません');
                              return;
                            }
                            profile.onQrFriendAdded(parsed);
                            setQrLinkInput('');
                            setQrLinkBoxOpen(false);
                            setShowQrModal(false);
                          }}
                          className="min-w-[44px] h-[44px] px-4 rounded-[12px] bg-[var(--kn-text-primary)] text-[var(--kn-surface)] text-[13px] font-bold shrink-0 smooth-tap kn-press"
                        >
                          追加
                        </button>
                      </div>
                    )}

                    {qrScanStatus && (
                      <p role="status" aria-live="polite" className="text-[12px] font-medium text-[var(--kn-text-secondary)] text-center pt-0.5">
                        {qrScanStatus}
                      </p>
                    )}
                  </div>
                </div>

                {/* Bottom Anchored Primary Scan CTA + Subtle Secondary Actions */}
                <div className="shrink-0 px-5 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] flex flex-col items-center">
                  <div className="w-full max-w-[336px] space-y-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setQrScanStatus(null);
                        setQrCameraOn(true);
                      }}
                      className="kn-btn-primary w-full h-12 rounded-[16px] text-[15px] font-bold flex items-center justify-center gap-2 smooth-tap kn-press"
                    >
                      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M3 7V5a2 2 0 0 1 2-2h2" />
                        <path d="M17 3h2a2 2 0 0 1 2 2v2" />
                        <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
                        <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
                        <rect x="7" y="7" width="4" height="4" rx="0.5" />
                        <rect x="13" y="7" width="4" height="4" rx="0.5" />
                        <rect x="7" y="13" width="4" height="4" rx="0.5" />
                        <path d="M13 13h4v4h-4z" />
                      </svg>
                      <span>QRコードをスキャン</span>
                    </button>

                    <div className="flex items-center justify-center gap-5 text-[12px] font-medium text-[var(--kn-text-muted)]">
                      <label className="inline-flex items-center justify-center cursor-pointer py-1 hover:text-[var(--kn-text-primary)] transition-colors smooth-tap kn-press">
                        <span>画像から読み取る</span>
                        <input
                          type="file"
                          accept={UNIVERSAL_IMAGE_ACCEPT}
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (file) void handleDecodeQrImageFile(file, false);
                          }}
                        />
                      </label>
                      <span className="text-[var(--kn-border-strong)]">|</span>
                      <button
                        type="button"
                        onClick={() => {
                          setQrScanStatus(null);
                          setQrLinkBoxOpen((prev) => !prev);
                        }}
                        className="py-1 hover:text-[var(--kn-text-primary)] transition-colors smooth-tap kn-press"
                      >
                        {qrLinkBoxOpen ? 'リンク入力を閉じる' : '招待リンクを入力'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
            </div>
          </div>
        </ModalPortal>
  );
}
