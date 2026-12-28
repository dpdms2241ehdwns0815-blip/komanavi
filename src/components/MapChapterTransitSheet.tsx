'use client';

import type { Dispatch, SetStateAction } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import type { PendingTransitFavoriteDraft } from '@/components/TransitFavoriteConfirmModal';
import type { useExpandableSheet } from '@/lib/useSwipeToClose';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass } from '@/lib/useSwipeToClose';
import {
  normalizeTransitLineKey,
  openOfficialYahooTransitUrl,
  type TransitDelayReportStatus,
  type TransitDelaySummaryStatus,
  type TransitLineDelaySummary,
} from '@/lib/transitDelayReport';
import type { CampusMapData, CampusName, UniversityName } from '@/types/komanavi';
import type { ExternalTravelMode } from '@/lib/externalMapLinks';

type TransitSheetChapterProps = {
  uni: UniversityName;
  favoriteStations?: string[];
  favoriteLines?: string[];
  onToggleFavoriteStation?: (station: string) => void;
  onToggleFavoriteLine?: (line: string) => void;
  onAddCustomTransitFavorite?: (kind: 'station' | 'line', value: string) => void;
};

interface MapChapterTransitSheetProps {
  stationModalOpen: boolean;
  stationSheet: ReturnType<typeof useExpandableSheet>;
  cInfo: CampusMapData | undefined;
  props: TransitSheetChapterProps;
  activeKey: CampusName | string;
  cInfoStations: string[];
  cInfoLines: string[];
  externalTravelMode: ExternalTravelMode;
  setExternalTravelMode: (mode: ExternalTravelMode) => void;
  openGoogleMapsDirections: (target: {
    lat?: number | null;
    lng?: number | null;
    label?: string | null;
    placeId?: string | null;
    travelMode?: ExternalTravelMode;
  }) => void;
  yahooAreaCode: number;
  delaySummaries: Record<string, TransitLineDelaySummary>;
  delaySummaryStatus: TransitDelaySummaryStatus;
  refreshDelaySummaries: () => void;
  reportingLineKey: string | null;
  handleReportLineStatus: (lineName: string, status: TransitDelayReportStatus) => Promise<void>;
  customLineInput: string;
  setCustomLineInput: Dispatch<SetStateAction<string>>;
  setPendingTransitAdd: Dispatch<SetStateAction<PendingTransitFavoriteDraft | null>>;
  onRequestStationFavorite: (station: string) => void;
  onRequestLineFavorite: (line: string) => void;
}

export function MapChapterTransitSheet({
  stationModalOpen,
  stationSheet,
  cInfo,
  props,
  activeKey,
  cInfoStations,
  cInfoLines,
  externalTravelMode,
  setExternalTravelMode,
  openGoogleMapsDirections,
  yahooAreaCode,
  delaySummaries,
  delaySummaryStatus,
  refreshDelaySummaries,
  reportingLineKey,
  handleReportLineStatus,
  customLineInput,
  setCustomLineInput,
  setPendingTransitAdd,
  onRequestStationFavorite,
  onRequestLineFavorite,
}: MapChapterTransitSheetProps) {
  const loadingDelaySummaries = delaySummaryStatus === 'loading';
  const hasDelaySummaries = Object.keys(delaySummaries).length > 0;
  return (
    <>
      {/* Campus Stations & Favorite Lines Expandable Sheet */}
      {stationModalOpen && cInfo && (
        <ModalPortal>
          <div ref={stationSheet.overlayRef} className={getExpandableSheetOverlayClass(stationSheet.isFullscreen, 'z-50')}>
            <div onClick={stationSheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
            <div
              ref={stationSheet.sheetRef}
              {...stationSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(stationSheet.isFullscreen, stationSheet.hasSheetInteracted, 'h-[76dvh]')}
            >
              <div
                ref={stationSheet.headerDragZoneRef}
                {...stationSheet.headerHandlers}
                className="px-4 pt-3 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={stationSheet.grabberProps} isFullscreen={stationSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <h3 className="kn-title [overflow-wrap:anywhere]">
                      {activeKey}の利用駅・路線
                    </h3>
                    <p className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5">
                      ★登録で遅延時に通知
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={stationSheet.animateClose}
                    aria-label="閉じる"
                    className="w-10 h-10 min-w-[36px] min-h-[36px] rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors kn-press"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div ref={stationSheet.scrollRef} className="flex-1 min-h-0 min-w-0 overflow-x-hidden overflow-y-auto no-scrollbar p-4 safe-sheet-pb space-y-4">
                <div className="kn-card-subtle p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate">
                        {props.uni} {activeKey}
                      </div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">
                        最寄り: {cInfo.station}
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 bg-[var(--kn-surface)] p-0.5 rounded-[var(--kn-radius-sm)] shadow-[var(--kn-shadow-xs)] shrink-0">
                      {(['walking', 'transit'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setExternalTravelMode(mode)}
                          className={`px-2.5 py-1 rounded-[10px] text-[11px] font-bold transition-colors kn-press ${
                            externalTravelMode === mode
                              ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                              : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                          }`}
                        >
                          {mode === 'walking' ? '徒歩' : '電車'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        openGoogleMapsDirections({
                          lat: cInfo.center[0],
                          lng: cInfo.center[1],
                          label: `${props.uni} ${activeKey}`,
                          travelMode: externalTravelMode,
                        })
                      }
                      className="min-h-[44px] min-w-[44px] py-2 px-2.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors kn-press"
                    >
                      <AppIcon name="externalLink" className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">キャンパス経路案内</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openGoogleMapsDirections({
                          label: cInfo.station.endsWith('駅') ? cInfo.station : `${cInfo.station}駅`,
                          travelMode: externalTravelMode,
                        })
                      }
                      className="min-h-[44px] min-w-[44px] py-2 px-2.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors kn-press"
                    >
                      <AppIcon name="train" className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">駅へ経路案内</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[12px] font-bold text-[var(--kn-text-primary)] flex items-center gap-1">
                    <AppIcon name="pin" className="w-3.5 h-3.5 text-[var(--kn-text-primary)]" />
                    <span className="font-num tabular-nums">利用駅（全{cInfoStations.length}駅）</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {cInfoStations.map((st) => {
                      const isFav = props.favoriteStations?.includes(st) ?? false;
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => {
                            if (isFav) {
                              props.onToggleFavoriteStation?.(st);
                            } else {
                              onRequestStationFavorite(st);
                            }
                          }}
                          className={`max-w-full px-3 py-1.5 kn-control text-[12px] font-semibold transition-colors kn-press inline-flex items-center gap-1 ${
                            isFav
                              ? 'kn-transit-star'
                              : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)]'
                          }`}
                        >
                          <AppIcon name="star" className={`w-3 h-3 ${isFav ? 'text-current' : 'text-[var(--kn-text-muted)]'}`} />
                          <span className="min-w-0 [overflow-wrap:anywhere]">{st}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[12px] font-bold text-[var(--kn-text-primary)] flex items-center gap-1 min-w-0">
                      <AppIcon name="train" className="w-3.5 h-3.5 text-[var(--kn-text-primary)] shrink-0" />
                      <span className="truncate">対象路線 · 遅延報告</span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        openOfficialYahooTransitUrl(
                          props.favoriteLines?.[0] ?? cInfoLines[0] ?? null,
                          yahooAreaCode
                        )
                      }
                      className="px-2.5 py-1 kn-control bg-[var(--kn-text-primary)] text-[var(--kn-surface)] text-[11px] font-bold shrink-0 transition-opacity hover:opacity-90 kn-press whitespace-nowrap"
                    >
                      運行状況を見る ↗
                    </button>
                  </div>

                  {delaySummaryStatus !== 'ready' && (
                    <div className="kn-card-subtle flex items-center gap-3 p-3">
                      <p role="status" className="min-w-0 flex-1 text-[12px] text-[var(--kn-text-secondary)]">
                        {loadingDelaySummaries
                          ? '遅延情報を確認しています…'
                          : delaySummaryStatus === 'offline'
                            ? 'オフラインです。接続を確認してください。'
                            : '遅延情報を取得できませんでした。'}
                        {!loadingDelaySummaries && hasDelaySummaries && (
                          <span className="block">取得済みの情報を表示しています。</span>
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={refreshDelaySummaries}
                        disabled={loadingDelaySummaries}
                        className="kn-btn-secondary kn-press min-h-[36px] shrink-0 px-3 text-[12px] font-bold disabled:opacity-50"
                      >
                        再試行
                      </button>
                    </div>
                  )}


                  <div className="rounded-[18px] bg-[var(--kn-surface-subtle)] divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                    {Array.from(new Set([...(props.favoriteLines ?? []), ...cInfoLines])).map((line) => {
                      const isFav = props.favoriteLines?.includes(line) ?? false;
                      const lineKey = normalizeTransitLineKey(line);
                      const summary = delaySummaries[lineKey];
                      const isDelayed = Boolean(summary?.isDelayed);
                      const isBusy = reportingLineKey === lineKey;
                      return (
                        <div
                          key={line}
                          className="px-3.5 py-2.5 min-w-0 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => {
                                if (isFav) {
                                  props.onToggleFavoriteLine?.(line);
                                } else {
                                  onRequestLineFavorite(line);
                                }
                              }}
                              className="min-h-[34px] min-w-0 flex-1 flex items-center gap-1.5 text-left kn-press"
                            >
                              <AppIcon
                                name="star"
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isFav ? 'text-[var(--kn-status-warning)]' : 'text-[var(--kn-text-muted)]'
                                }`}
                              />
                              <span className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
                                {line}
                              </span>
                            </button>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => openOfficialYahooTransitUrl(line, yahooAreaCode)}
                                className="px-2.5 py-1.5 rounded-full bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-primary)] transition-colors kn-press whitespace-nowrap"
                              >
                                状況 ↗
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleReportLineStatus(line, 'delayed')}
                                className="px-2.5 py-1.5 rounded-full bg-[var(--kn-text-primary)] text-[var(--kn-surface)] text-[11px] font-bold disabled:opacity-50 transition-opacity hover:opacity-90 kn-press whitespace-nowrap"
                              >
                                {isBusy ? '送信中...' : '遅延報告'}
                              </button>
                            </div>
                          </div>
                          {isDelayed && (
                            <div className="flex items-center justify-between gap-2 pl-5">
                              {summary?.badgeLabel && (
                                <span className="px-2 py-0.5 kn-tag bg-[var(--kn-status-danger)] text-[var(--kn-brand-ink)] font-num tabular-nums shrink-0 whitespace-nowrap">
                                  {summary.badgeLabel}
                                </span>
                              )}
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleReportLineStatus(line, 'resumed')}
                                className="px-2.5 py-1 rounded-full bg-[var(--kn-badge-green-bg)] text-[var(--kn-badge-green-ink)] text-[11px] font-bold disabled:opacity-50 transition-opacity hover:opacity-90 kn-press whitespace-nowrap"
                              >
                                運転再開を報告
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {props.onAddCustomTransitFavorite && (
                  <div className="pt-2.5 border-t border-[var(--kn-border-subtle)] space-y-1.5">
                    <div className="text-[12px] font-bold text-[var(--kn-text-primary)]">お気に入りの駅・路線を追加</div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={customLineInput}
                        onChange={(e) => setCustomLineInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter') return;
                          e.preventDefault();
                          const clean = customLineInput.trim();
                          if (!clean) return;
                          setPendingTransitAdd({
                            kind: clean.endsWith('駅') ? 'station' : 'line',
                            value: clean,
                          });
                        }}
                        placeholder="駅・路線名"
                        className="kn-input min-h-[44px] min-w-0 flex-1 rounded-full px-3.5 py-2 text-[13px]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const clean = customLineInput.trim();
                          if (!clean) return;
                          setPendingTransitAdd({
                            kind: clean.endsWith('駅') ? 'station' : 'line',
                            value: clean,
                          });
                        }}
                        className="px-4 py-2 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 transition-colors kn-press"
                      >
                        追加
                      </button>
                    </div>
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
