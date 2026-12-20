'use client';

import React from 'react';
import { AppIcon } from '@/components/AppIcon';
import { MapCanvas, type SelectedMapPoint } from '@/components/map/MapCanvas';
import { MapChapterTransitSheet } from '@/components/MapChapterTransitSheet';
import {
  TimedLocationControlPopup,
  TimedLocationShareModal,
} from '@/components/map/TimedLocationShareModal';
import {
  TransitFavoriteConfirmModal,
  type PendingTransitFavoriteDraft,
} from '@/components/TransitFavoriteConfirmModal';
import {
  CAMPUS_QUICK_CATEGORIES,
  type CampusQuickCategory,
} from '@/lib/campusPlaceSearch';
import {
  formatTimedLocationRemaining,
  type TimedLocationDurationMinutes,
} from '@/lib/timedLocationShare';
import { formatLocationRadiusLabel as formatRadiusLabel } from '@/hooks/useTimedLocationShareController';
import type {
  TransitDelayReportStatus,
  TransitLineDelaySummary,
} from '@/lib/transitDelayReport';
import type { useExpandableSheet } from '@/lib/useSwipeToClose';
interface MapChapterViewProps extends React.ComponentProps<typeof MapCanvas> {
  sharingDisplay: boolean;
  timedStarting: boolean;
  visibleCampusKeys: string[];
  stationModalOpen: boolean;
  setStationModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  stationSheet: ReturnType<typeof useExpandableSheet>;
  cInfoStations: string[];
  cInfoLines: string[];
  stationViewportRef: React.RefObject<HTMLDivElement | null>;
  stationMeasureRef: React.RefObject<HTMLDivElement | null>;
  isMarqueeActive: boolean;
  renderStationLineCopy: (ariaHidden?: boolean) => React.ReactNode;
  mapSearchQuery: string;
  setMapSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  mapSearchOpen: boolean;
  handleRunCampusSearch: () => Promise<void>;
  handleSelectQuickCategory: (category: CampusQuickCategory) => Promise<void>;
  yahooAreaCode: number;
  delayFeedback: string | null;
  delaySummaries: Record<string, TransitLineDelaySummary>;
  reportingLineKey: string | null;
  handleReportLineStatus: (
    lineName: string,
    status: TransitDelayReportStatus
  ) => Promise<void>;
  customLineInput: string;
  setCustomLineInput: React.Dispatch<React.SetStateAction<string>>;
  pendingTransitAdd: PendingTransitFavoriteDraft | null;
  setPendingTransitAdd: React.Dispatch<
    React.SetStateAction<PendingTransitFavoriteDraft | null>
  >;
  timedControlOpen: boolean;
  timedPickerOpen: boolean;
  setTimedPickerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  selectedDuration: TimedLocationDurationMinutes;
  setSelectedDuration: React.Dispatch<
    React.SetStateAction<TimedLocationDurationMinutes>
  >;
  handleConfirmTimedShareStart: (
    duration: TimedLocationDurationMinutes
  ) => Promise<void>;
  handleExtendTimedShare: (
    duration: TimedLocationDurationMinutes
  ) => Promise<void>;
  handleStopTimedShare: () => Promise<void>;
}

export function MapChapterView({
  props,
  sharingDisplay,
  timedShareActive,
  timedStatus,
  timedTickNow,
  timedStarting,
  setTimedControlOpen,
  handleLocationSwitchPress,
  visibleCampusKeys,
  activeKey,
  setSelectedPinId,
  selectedMapPoint,
  setSelectedMapPoint,
  cInfo,
  stationModalOpen,
  setStationModalOpen,
  stationSheet,
  cInfoStations,
  cInfoLines,
  stationViewportRef,
  stationMeasureRef,
  isMarqueeActive,
  renderStationLineCopy,
  delaySummaries,
  outerCircle,
  mapSearchQuery,
  setMapSearchQuery,
  activeQuickCategory,
  mapSearchOpen,
  setMapSearchResults,
  setMapSearchEmpty,
  setActiveQuickCategory,
  handleRunCampusSearch,
  mapSearching,
  handleSelectQuickCategory,
  mapEngine,
  configuredProvider,
  mapAdapterRef,
  visiblePins,
  activePin,
  isMapOverlayOpen,
  spotResolveSeqRef,
  setOutOfRadiusNotice,
  computeSpotDistanceMeta,
  hasMapSearchDropdown,
  radiusLabel,
  mapSearchResults,
  mapSearchEmpty,
  setMapSearchOpen,
  selectMapPlaceResult,
  outOfRadiusNotice,
  locatingMyPos,
  handleLocateMeOrCampus,
  livePings,
  setExternalTravelMode,
  externalTravelMode,
  openGoogleMapsDirections,
  setMapEngine,
  yahooAreaCode,
  delayFeedback,
  reportingLineKey,
  handleReportLineStatus,
  customLineInput,
  setCustomLineInput,
  setPendingTransitAdd,
  pendingTransitAdd,
  timedControlOpen,
  timedPickerOpen,
  setTimedPickerOpen,
  selectedDuration,
  setSelectedDuration,
  handleConfirmTimedShareStart,
  handleExtendTimedShare,
  handleStopTimedShare,
}: MapChapterViewProps) {
  return (
    <div
      className={`h-full w-full max-w-full overflow-x-hidden flex flex-col ${
        mapEngine === 'google-native' ? 'bg-transparent' : 'bg-[var(--kn-surface)]'
      }`}
    >
      <header
        data-allow-chapter-swipe="true"
        style={{ touchAction: 'pan-y' }}
        className="px-4 pt-2 pb-1 bg-[var(--kn-surface)] flex items-center justify-between gap-2 min-w-0 shrink-0"
      >
        <div className="min-w-0 flex items-center gap-2">
          <h1 className="kn-chapter-title truncate">マップ</h1>
          {!props.isGuest && sharingDisplay && timedShareActive && timedStatus && (
            <button
              type="button"
              onClick={() => setTimedControlOpen(true)}
              className="px-2 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-primary)] inline-flex items-center gap-1 shrink-0 smooth-tap"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-status-success)] shrink-0" />
              <span className="font-num">{formatTimedLocationRemaining(timedStatus.expiresAtMs, timedTickNow)}</span>
            </button>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-busy={props.sharingPending || timedStarting}
          disabled={props.sharingPending || timedStarting}
          aria-checked={props.isGuest ? false : sharingDisplay}
          aria-label={`近くの友だち表示 ${props.isGuest ? 'OFF' : sharingDisplay ? 'ON' : 'OFF'}`}
          onClick={handleLocationSwitchPress}
          className="min-h-[44px] min-w-0 max-w-full inline-flex items-center gap-2 kn-press shrink-0"
        >
          <span
            className={`text-[12px] font-semibold truncate ${
              !props.isGuest && sharingDisplay
                ? 'text-[var(--kn-text-primary)]'
                : 'text-[var(--kn-text-secondary)]'
            }`}
          >
            近くの友だち {!props.isGuest && sharingDisplay ? 'ON' : 'OFF'}
          </span>
          <span
            className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full p-[2px] transition-colors duration-150 ${
              !props.isGuest && sharingDisplay ? 'bg-[var(--kn-status-success)]' : 'bg-[var(--kn-border-strong)]'
            }`}
          >
            <span
              className={`inline-block h-[18px] w-[18px] rounded-full bg-[#FFFFFF] shadow transition-transform duration-150 ease-out ${
                !props.isGuest && sharingDisplay ? 'translate-x-[16px]' : 'translate-x-0'
              }`}
            />
          </span>
        </button>
      </header>

      {/* Compact Campus Tabs + Radius Segment (Flat single-layer chrome) */}
      <div
        data-allow-chapter-swipe="true"
        style={{ touchAction: 'pan-y' }}
        className="px-4 bg-[var(--kn-surface)] border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 min-w-0 shrink-0"
      >
        <div className="min-w-0 flex-1 inline-flex items-center gap-1 overflow-x-auto no-scrollbar whitespace-nowrap select-none">
          {visibleCampusKeys.map((camp) => {
            const isSelected = activeKey === camp;
            return (
              <button
                key={camp}
                type="button"
                onClick={() => {
                  props.onSelectCampus(camp);
                  setSelectedPinId(null);
                  setSelectedMapPoint(null);
                }}
                title={camp}
                aria-pressed={isSelected}
                className={`shrink-0 min-h-[44px] px-2 text-[13px] kn-press inline-flex items-center justify-center border-b-2 transition-colors ${
                  isSelected
                    ? 'border-[var(--kn-text-primary)] font-bold text-[var(--kn-text-primary)]'
                    : 'border-transparent font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                {camp}
              </button>
            );
          })}
        </div>

        <div
          data-tutorial-target="tutorial-map-radius"
          className="flex items-center gap-0.5 bg-[var(--kn-surface-subtle)] p-0.5 rounded-full shrink-0 my-1.5"
        >
          {([500, 1000, 1500] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => props.onChangeRadius(r)}
              aria-pressed={props.radiusMeters === r}
              aria-label={`半径${formatRadiusLabel(r)}`}
              className={`min-h-[36px] px-2 kn-control font-num text-[11px] text-center whitespace-nowrap kn-press transition-colors ${
                props.radiusMeters === r
                  ? 'bg-[var(--kn-surface)] font-bold text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                  : 'font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              {formatRadiusLabel(r)}
            </button>
          ))}
        </div>
      </div>

      {/* Compact Campus Station (Max 3 + 他N駅) & Seamless GPU Marquee */}
      {cInfo && (
        <button
          type="button"
          data-allow-chapter-swipe="true"
          style={{ touchAction: 'pan-y' }}
          onClick={() => setStationModalOpen(true)}
          className="w-full px-4 min-h-[36px] bg-[var(--kn-bg)] hover:bg-[var(--kn-surface-hover)] flex items-center gap-2 text-left shrink-0 smooth-tap"
          title="タップして利用駅・お気に入り路線を管理"
        >
          <span className="text-[11px] font-bold text-[var(--kn-text-primary)] shrink-0">
            利用駅・路線
          </span>
          <div
            ref={stationViewportRef}
            className={`flex-1 min-w-0 overflow-hidden relative ${isMarqueeActive ? 'komanavi-marquee-mask' : ''}`}
          >
            {/* Hidden single-copy measurer so overflow check is exact */}
            <div
              ref={stationMeasureRef}
              aria-hidden="true"
              className="pointer-events-none absolute opacity-0 whitespace-nowrap text-[11px]"
            >
              {renderStationLineCopy(true)}
            </div>
            {isMarqueeActive ? (
              <div className="komanavi-marquee-loop text-[11px] text-ink-secondary">
                {renderStationLineCopy(false)}
                {renderStationLineCopy(true)}
              </div>
            ) : (
              <div className="truncate text-[11px] text-ink-secondary">
                <span>{cInfoStations.slice(0, 3).join(' · ')}</span>
                {cInfoStations.length > 3 && (
                  <span className="ml-1 font-bold text-ink-primary">他{cInfoStations.length - 3}駅</span>
                )}
                {cInfoLines.length > 0 && (
                  <span className="text-[var(--kn-text-muted)] ml-1">
                    （{cInfoLines.slice(0, 3).join(' / ')}
                    {cInfoLines.length > 3 && (
                      <span className="ml-1 font-bold text-ink-primary">他{cInfoLines.length - 3}路線</span>
                    )}
                    ）
                  </span>
                )}
              </div>
            )}
          </div>
          {(() => {
            const activeDelayedCount = Object.values(delaySummaries).filter((s) => s.isDelayed).length;
            if (activeDelayedCount <= 0) return null;
            return (
              <span className="px-2 py-0.5 kn-tag bg-[#F04452] text-[#FFFFFF] shrink-0 font-num">
                遅延報告 {activeDelayedCount}路線
              </span>
            );
          })()}
          {((props.favoriteStations?.length ?? 0) + (props.favoriteLines?.length ?? 0)) > 0 && (
            <span className="kn-transit-star px-2 py-0.5 kn-tag shrink-0">
              ★ {(props.favoriteStations?.length ?? 0) + (props.favoriteLines?.length ?? 0)}
            </span>
          )}
          <AppIcon name="chevronRight" className="w-3.5 h-3.5 shrink-0 text-[var(--kn-text-secondary)]" />
        </button>
      )}

      {/* Clean Single-Row Search Bar + Quick Category Pills (Toss-style, Swipe-friendly) */}
      {cInfo && outerCircle && (
        <div
          data-allow-chapter-swipe="true"
          style={{ touchAction: 'pan-y' }}
          className="px-4 py-2 bg-[var(--kn-surface)] border-b border-[var(--kn-border-subtle)] space-y-2 shrink-0"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="relative flex-1 min-w-0">
              <AppIcon
                name="search"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--kn-text-muted)]"
              />
              <input
                name="campus-map-search"
                type="text"
                autoComplete="off"
                value={mapSearchQuery}
                onChange={(e) => {
                  const v = e.target.value;
                  setMapSearchQuery(v);
                  if (!v.trim()) {
                    setMapSearchResults([]);
                    setMapSearchEmpty(false);
                    if (!activeQuickCategory) setMapSearchOpen(false);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void handleRunCampusSearch();
                  }
                }}
                placeholder={`${activeKey}周辺を検索`}
                className="w-full h-10 pl-9 pr-9 rounded-2xl bg-[var(--kn-surface-subtle)] border-0 text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:ring-2 focus:ring-[#3182F6]/30"
              />
              {mapSearchQuery ? (
                <button
                  type="button"
                  aria-label="検索クリア"
                  onClick={() => {
                    setMapSearchQuery('');
                    setMapSearchResults([]);
                    setMapSearchEmpty(false);
                    setActiveQuickCategory(null);
                    setMapSearchOpen(false);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-[var(--kn-border-strong)] text-[#FFFFFF] flex items-center justify-center smooth-tap"
                >
                  <AppIcon name="close" className="w-3 h-3" />
                </button>
              ) : null}
            </div>
            {mapSearchQuery.trim() && (
              <button
                type="button"
                disabled={mapSearching}
                onClick={() => void handleRunCampusSearch()}
                className="h-10 px-3.5 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 disabled:opacity-50 smooth-tap"
              >
                {mapSearching && !activeQuickCategory ? '検索中' : '検索'}
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {CAMPUS_QUICK_CATEGORIES.map((cat) => {
              const active = activeQuickCategory === cat.id && mapSearchOpen;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => void handleSelectQuickCategory(cat.id)}
                  aria-pressed={active}
                  className={`shrink-0 h-8 px-3 rounded-full text-[12px] font-semibold transition-colors smooth-tap ${
                    active
                      ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                      : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)]'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <MapCanvas
        {...{
          props, cInfo, outerCircle, mapEngine, configuredProvider, mapAdapterRef,
          visiblePins, activePin, selectedMapPoint, isMapOverlayOpen, setSelectedPinId,
          spotResolveSeqRef, setSelectedMapPoint, setOutOfRadiusNotice, computeSpotDistanceMeta,
          hasMapSearchDropdown, mapSearching, activeQuickCategory, radiusLabel, mapSearchResults,
          mapSearchEmpty, setMapSearchOpen, setActiveQuickCategory, setMapSearchResults,
          setMapSearchEmpty, selectMapPlaceResult, outOfRadiusNotice, locatingMyPos,
          handleLocateMeOrCampus, livePings, activeKey, setExternalTravelMode, externalTravelMode,
          openGoogleMapsDirections, handleLocationSwitchPress, timedShareActive, timedStatus,
          timedTickNow, setTimedControlOpen, setMapEngine,
        }}
      />

      <MapChapterTransitSheet
        stationModalOpen={stationModalOpen}
        stationSheet={stationSheet}
        cInfo={cInfo}
        props={props}
        activeKey={activeKey}
        cInfoStations={cInfoStations}
        cInfoLines={cInfoLines}
        externalTravelMode={externalTravelMode}
        setExternalTravelMode={setExternalTravelMode}
        openGoogleMapsDirections={openGoogleMapsDirections}
        yahooAreaCode={yahooAreaCode}
        delayFeedback={delayFeedback}
        delaySummaries={delaySummaries}
        reportingLineKey={reportingLineKey}
        handleReportLineStatus={handleReportLineStatus}
        customLineInput={customLineInput}
        setCustomLineInput={setCustomLineInput}
        setPendingTransitAdd={setPendingTransitAdd}
        onRequestStationFavorite={(st) => setPendingTransitAdd({ kind: 'station', value: st })}
        onRequestLineFavorite={(line) => setPendingTransitAdd({ kind: 'line', value: line })}
      />
      {/* Prominent Disclosure & Timed Foreground Location Share Popup (Google Play FGS compliant) */}
      <TimedLocationShareModal
        open={timedPickerOpen}
        campusLabel={activeKey || 'キャンパス'}
        radiusLabel={radiusLabel}
        selectedDuration={selectedDuration}
        onSelectDuration={setSelectedDuration}
        starting={timedStarting}
        onConfirm={(dur: TimedLocationDurationMinutes) => void handleConfirmTimedShareStart(dur)}
        onClose={() => setTimedPickerOpen(false)}
      />

      <TimedLocationControlPopup
        open={timedControlOpen}
        campusLabel={activeKey || 'キャンパス'}
        timedShareActive={timedShareActive}
        timedStatus={timedStatus}
        tickNow={timedTickNow}
        onExtend={(dur: TimedLocationDurationMinutes) => void handleExtendTimedShare(dur)}
        onStop={() => void handleStopTimedShare()}
        onClose={() => setTimedControlOpen(false)}
      />

      <TransitFavoriteConfirmModal
        draft={pendingTransitAdd}
        onCancel={() => setPendingTransitAdd(null)}
        onConfirm={() => {
          if (!pendingTransitAdd) return;
          props.onAddCustomTransitFavorite?.(pendingTransitAdd.kind, pendingTransitAdd.value);
          setCustomLineInput('');
          setPendingTransitAdd(null);
        }}
      />
    </div>
  );
}
