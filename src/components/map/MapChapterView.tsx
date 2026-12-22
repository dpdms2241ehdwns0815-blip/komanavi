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
  formatTimedLocationRemaining,
  type TimedLocationDurationMinutes,
} from '@/lib/timedLocationShare';
import { formatLocationRadiusLabel as formatRadiusLabel } from '@/hooks/useTimedLocationShareController';
import type {
  TransitDelayReportStatus,
  TransitDelaySummaryStatus,
  TransitLineDelaySummary,
} from '@/lib/transitDelayReport';
import type { useExpandableSheet } from '@/lib/useSwipeToClose';
interface MapChapterViewProps extends React.ComponentProps<typeof MapCanvas> {
  sharingDisplay: boolean;
  timedStarting: boolean;
  visibleCampusKeys: string[];
  stationModalOpen: boolean;
  openTransitSheet: () => void;
  stationSheet: ReturnType<typeof useExpandableSheet>;
  cInfoStations: string[];
  cInfoLines: string[];
  stationViewportRef: React.RefObject<HTMLDivElement | null>;
  stationMeasureRef: React.RefObject<HTMLDivElement | null>;
  isMarqueeActive: boolean;
  renderStationLineCopy: (ariaHidden?: boolean) => React.ReactNode;
  yahooAreaCode: number;
  delaySummaries: Record<string, TransitLineDelaySummary>;
  delaySummaryStatus: TransitDelaySummaryStatus;
  refreshDelaySummaries: () => void;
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
  openTransitSheet,
  stationSheet,
  cInfoStations,
  cInfoLines,
  stationViewportRef,
  stationMeasureRef,
  isMarqueeActive,
  renderStationLineCopy,
  delaySummaries,
  delaySummaryStatus,
  refreshDelaySummaries,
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
      className={`h-full w-full max-w-full overflow-x-hidden flex flex-col lg:flex-row ${
        mapEngine === 'google-native' ? 'bg-transparent' : 'bg-[var(--kn-surface)]'
      }`}
    >
      <div className="w-full shrink-0 flex flex-col bg-[var(--kn-surface)] lg:w-[360px] lg:h-full lg:shrink-0 lg:border-r lg:border-[var(--kn-border-subtle)] lg:overflow-y-auto lg:no-scrollbar">
      <header
        data-allow-chapter-swipe="true"
        style={{ touchAction: 'pan-y' }}
        className="px-4 pt-1.5 pb-1 bg-[var(--kn-surface)] flex items-center justify-between gap-2 min-w-0 shrink-0"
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
          className="min-h-[38px] min-w-0 max-w-full inline-flex items-center gap-2 kn-press shrink-0"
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

      {/* Slim Campus Tabs + Radius Segment */}
      <div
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
                className={`min-w-[40px] shrink-0 h-10 px-2 text-[13px] kn-press inline-flex items-center justify-center border-b-2 transition-colors ${
                  isSelected
                    ? 'border-[var(--kn-text-primary)] font-extrabold text-[var(--kn-text-primary)]'
                    : 'border-transparent font-medium text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                {camp}
              </button>
            );
          })}
        </div>

        <div
          data-tutorial-target="tutorial-map-radius"
          className="flex items-center gap-0.5 bg-[#F2F4F6] p-0.5 rounded-full shrink-0 my-1"
        >
          {([500, 1000, 1500] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => props.onChangeRadius(r)}
              aria-pressed={props.radiusMeters === r}
              aria-label={`半径${formatRadiusLabel(r)}`}
              className={`px-2 py-1 rounded-full font-num text-[11px] text-center whitespace-nowrap kn-press transition-colors ${
                props.radiusMeters === r
                  ? 'bg-white font-bold text-[#191F28] shadow-[0_1px_3px_rgba(25,31,40,0.1)]'
                  : 'font-semibold text-[#8B95A1] hover:text-[#4E5968]'
              }`}
            >
              {formatRadiusLabel(r)}
            </button>
          ))}
        </div>
      </div>

      {/* Slim Transit Strip (34px, paused during native map for 60/120fps) */}
      {cInfo && (
        <button
          type="button"
          data-allow-chapter-swipe="true"
          style={{ touchAction: 'pan-y' }}
          onClick={openTransitSheet}
          className="w-full px-4 h-[36px] bg-[#F7F8FA] hover:bg-[#EFF1F4] border-b border-[var(--kn-border-subtle)] flex items-center gap-2 text-left shrink-0 smooth-tap"
          title="タップして利用駅・お気に入り路線を管理"
        >
          <span className="text-[11px] font-bold text-[#4E5968] shrink-0">
            利用駅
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
          <AppIcon name="chevronRight" className="w-3.5 h-3.5 shrink-0 text-[var(--kn-text-muted)]" />
        </button>
      )}

      {/* Tablet Landscape Sidebar: Campus pins / nearby spots list */}
      <div className="hidden lg:flex lg:flex-col lg:flex-1 lg:min-h-0 px-4 py-3.5 gap-2.5 bg-[var(--kn-bg)]">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <span className="text-[13px] font-bold tracking-[-0.015em] text-[var(--kn-text-primary)]">
            周辺のピン・スポット
          </span>
          <span className="font-num text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)]">
            {visiblePins.length}件
          </span>
        </div>
        {visiblePins.length === 0 ? (
          <div className="rounded-[18px] bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] py-8 px-4 text-center text-[12px] font-medium text-[var(--kn-text-secondary)]">
            このエリアに表示できるピンはありません
          </div>
        ) : (
          <div className="kn-tablet-panel-stagger space-y-2">
            {visiblePins.map((pin) => {
              const isSelected = activePin?.id === pin.id;
              return (
                <button
                  key={pin.id}
                  type="button"
                  onClick={() => {
                    setSelectedMapPoint(null);
                    setSelectedPinId(pin.id);
                  }}
                  className={`kn-tablet-card-hover w-full text-left px-3.5 py-3 rounded-[16px] border flex items-center gap-3 kn-press ${
                    isSelected
                      ? 'bg-[#EBF4FF] border-[var(--kn-brand)] text-[var(--kn-text-primary)]'
                      : 'bg-[var(--kn-surface)] border-[var(--kn-border-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)]'
                  }`}
                >
                  <span
                    className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 ${
                      isSelected
                        ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                        : 'bg-[var(--kn-bg)] text-[var(--kn-text-secondary)]'
                    }`}
                  >
                    <AppIcon name="pinOutline" className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-bold truncate">{pin.name}</div>
                    {(pin.zoneLabel || pin.sub) && (
                      <p className="text-[12px] text-[var(--kn-text-secondary)] truncate mt-0.5">
                        {[pin.zoneLabel, pin.sub].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </div>
                  <AppIcon name="chevronRight" className="w-3.5 h-3.5 text-[var(--kn-text-muted)] shrink-0" />
                </button>
              );
            })}
          </div>
        )}
      </div>
      </div>

      <div className="relative flex-1 min-w-0 min-h-0 flex flex-col">
      <MapCanvas
        {...{
          props, cInfo, outerCircle, mapEngine, configuredProvider, mapAdapterRef,
          visiblePins, activePin, selectedMapPoint, isMapOverlayOpen, setSelectedPinId,
          spotResolveSeqRef, setSelectedMapPoint, setOutOfRadiusNotice, computeSpotDistanceMeta,
          mapSearchQuery, setMapSearchQuery, mapSearchOpen, handleRunCampusSearch,
          handleSelectQuickCategory, hasMapSearchDropdown, mapSearching, activeQuickCategory,
          radiusLabel, mapSearchResults, mapSearchEmpty, setMapSearchOpen, setActiveQuickCategory,
          setMapSearchResults, setMapSearchEmpty, selectMapPlaceResult, outOfRadiusNotice,
          locatingMyPos, handleLocateMeOrCampus, livePings, activeKey, setExternalTravelMode,
          externalTravelMode, openGoogleMapsDirections, handleLocationSwitchPress,
          timedShareActive, timedStatus, timedTickNow, setTimedControlOpen, setMapEngine,
        }}
      />
      </div>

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
        delaySummaries={delaySummaries}
        delaySummaryStatus={delaySummaryStatus}
        refreshDelaySummaries={refreshDelaySummaries}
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
