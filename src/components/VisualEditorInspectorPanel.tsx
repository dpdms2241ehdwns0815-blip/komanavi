'use client';

import React from 'react';
import { getKoreanElementLabel, type TrackedElementRecord } from '@/lib/visualEditorDom';

type VisualEditorComputedValues = {
  label: string;
  text: string;
  width: number;
  height: number;
  widthIsAuto: boolean;
  heightIsAuto: boolean;
  paddingTop: number;
  paddingBottom: number;
  paddingLeft: number;
  paddingRight: number;
  marginTop: number;
  marginBottom: number;
  marginLeft: number;
  marginRight: number;
  fontSize: number;
  lineHeight: number;
  borderRadius: number;
  borderWidth: number;
  borderColor: string;
  whiteSpace: string;
  wordBreak: string;
};

interface VisualEditorInspectorPanelProps {
  editMode: boolean;
  selectedRecord: TrackedElementRecord | null;
  computedValues: VisualEditorComputedValues | null;
  viewportWidth: number;
  apiConnected: boolean | null;
  setSelectedUid: React.Dispatch<React.SetStateAction<string | null>>;
  handleDuplicateSelected: () => void;
  handleHideSelected: () => void;
  undoCount: number;
  handleUndo: () => void;
  saving: boolean;
  pendingOpsCount: number;
  handleSaveToSource: () => Promise<void>;
  statusMessage: { type: 'ok' | 'warn' | 'err'; text: string } | null;
  hiddenRecords: TrackedElementRecord[];
  setShowHiddenDrawer: React.Dispatch<React.SetStateAction<boolean>>;
  showHiddenDrawer: boolean;
  handleRestoreHidden: (uid: string) => void;
  handlePanelTextChange: (nextText: string) => void;
  beginDiscreteStyleChange: () => void;
  updateSelectedStyle: (patch: Record<string, string>, pushUndoIfNeeded?: boolean) => void;
  canRevertLastSave: boolean;
  handleRevertLastSave: () => Promise<void>;
}

interface StepperControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  isAuto?: boolean;
  onResetAuto?: () => void;
  onChangeStart: () => void;
  onChange: (nextVal: number) => void;
}

const BORDER_PRESET_COLORS = [
  { label: '黒', hex: '#191F28' },
  { label: '薄グレー', hex: '#E5E8EB' },
  { label: '濃グレー', hex: '#6B7684' },
  { label: '青', hex: '#3182F6' },
  { label: '赤', hex: '#F04452' },
  { label: '緑', hex: '#03B26C' },
  { label: 'オレンジ', hex: '#FE9800' },
];

/**
 * Reusable slider + 1px [-] [+] stepper row in Japanese.
 */
function PixelStepperControl({
  label,
  value,
  min,
  max,
  unit = 'px',
  isAuto = false,
  onResetAuto,
  onChangeStart,
  onChange,
}: StepperControlProps) {
  const clamped = Math.max(min, Math.min(max, Math.round(value)));
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-[12px]">
        <span className="text-[#E5E8EB] font-medium">{label}</span>
        <div className="flex items-center gap-1">
          {onResetAuto && !isAuto && (
            <button
              type="button"
              onClick={() => {
                onChangeStart();
                onResetAuto();
              }}
              className="px-1.5 py-0.5 text-[11px] rounded bg-[#191F28] hover:bg-[#333D4B] text-[#8B95A1] hover:text-white transition-colors"
            >
              自動
            </button>
          )}
          <button
            type="button"
            aria-label={`${label} 1px 減らす`}
            onClick={() => {
              onChangeStart();
              onChange(Math.max(min, clamped - 1));
            }}
            className="w-6 h-5 rounded bg-[#191F28] hover:bg-[#333D4B] active:scale-95 text-[#F2F4F6] font-bold text-[12px] flex items-center justify-center border border-[#333D4B]"
          >
            -
          </button>
          <span className="min-w-[46px] text-center font-mono text-[11px] text-[#F2F4F6] bg-[#191F28] px-1.5 py-0.5 rounded border border-[#191F28]">
            {isAuto ? `自動(${clamped})` : `${clamped}${unit}`}
          </span>
          <button
            type="button"
            aria-label={`${label} 1px 増やす`}
            onClick={() => {
              onChangeStart();
              onChange(Math.min(max, clamped + 1));
            }}
            className="w-6 h-5 rounded bg-[#191F28] hover:bg-[#333D4B] active:scale-95 text-[#F2F4F6] font-bold text-[12px] flex items-center justify-center border border-[#333D4B]"
          >
            +
          </button>
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={clamped}
        onPointerDown={onChangeStart}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-1.5 accent-brand bg-[#191F28] rounded-lg cursor-pointer"
      />
    </div>
  );
}


export function VisualEditorInspectorPanel({
  editMode,
  selectedRecord,
  computedValues,
  viewportWidth,
  apiConnected,
  setSelectedUid,
  handleDuplicateSelected,
  handleHideSelected,
  undoCount,
  handleUndo,
  saving,
  pendingOpsCount,
  handleSaveToSource,
  statusMessage,
  hiddenRecords,
  setShowHiddenDrawer,
  showHiddenDrawer,
  handleRestoreHidden,
  handlePanelTextChange,
  beginDiscreteStyleChange,
  updateSelectedStyle,
  canRevertLastSave,
  handleRevertLastSave,
}: VisualEditorInspectorPanelProps) {
  return (
    <>
      {/* Inspector Panel in Right Outer Margin */}
      {editMode && selectedRecord && computedValues && (
        <aside
          data-visual-editor-ui="true"
          style={{
            position: 'fixed',
            top: 16,
            right: 16,
            bottom: 70,
            width: viewportWidth >= 820 ? '340px' : 'calc(100vw - 32px)',
            maxWidth: '356px',
            pointerEvents: 'auto',
            zIndex: 2147483010,
          }}
          className="bg-[#191F28]/95 text-[#F2F4F6] border border-[#333D4B] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Panel Header */}
          <div className="px-3.5 py-2.5 border-b border-[#191F28] bg-[#191F28]/70 flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[13px] font-bold text-white">画面編集パネル</span>
                <span className="px-1.5 py-0.5 text-[11px] font-semibold rounded bg-brand/20 text-brand border border-brand/40">
                  {computedValues.label}
                </span>
                {selectedRecord.isClone && (
                  <span className="px-1.5 py-0.5 text-[11px] rounded bg-[#03B26C]/20 text-[#76E4B8]">
                    複製
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-[#8B95A1]">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    apiConnected === true
                      ? 'bg-[#03B26C]'
                      : apiConnected === false
                        ? 'bg-[#F04452]'
                        : 'bg-[#FE9800]'
                  }`}
                />
                <span>
                  {apiConnected === true
                    ? 'ローカル保存API接続済'
                    : apiConnected === false
                      ? '保存API未接続 (3210番ポート)'
                      : '接続確認中...'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedUid(null)}
              className="px-2 py-1 text-[11px] rounded-lg bg-[#191F28] hover:bg-[#333D4B] text-[#D1D6DB] shrink-0"
            >
              閉じる
            </button>
          </div>

          {/* Primary Action Bar */}
          <div className="px-3 py-2 border-b border-[#191F28] bg-[#191F28] flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleDuplicateSelected}
              className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-[#191F28] hover:bg-[#333D4B] text-white border border-[#333D4B]"
            >
              複製
            </button>
            <button
              type="button"
              onClick={handleHideSelected}
              className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-[#191F28] hover:bg-[#A51926] text-white border border-[#333D4B]"
            >
              非表示
            </button>
            <button
              type="button"
              disabled={undoCount === 0}
              onClick={handleUndo}
              className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border ${
                undoCount > 0
                  ? 'bg-[#191F28] hover:bg-[#333D4B] text-white border-[#333D4B]'
                  : 'bg-[#191F28] text-ink-secondary border-[#191F28] cursor-not-allowed'
              }`}
            >
              元に戻す (Ctrl+Z){undoCount > 0 ? ` · ${undoCount}` : ''}
            </button>
            <button
              type="button"
              disabled={saving || pendingOpsCount === 0}
              onClick={handleSaveToSource}
              className={`ml-auto px-3 py-1.5 text-[12px] font-bold rounded-lg transition-colors ${
                pendingOpsCount > 0 && !saving
                  ? 'bg-brand hover:bg-brand text-white shadow'
                  : 'bg-[#191F28] text-[var(--kn-text-muted)] cursor-not-allowed'
              }`}
            >
              {saving ? '保存中...' : `保存${pendingOpsCount > 0 ? ` (${pendingOpsCount})` : ''}`}
            </button>
          </div>

          {/* Status Banner */}
          {statusMessage && (
            <div
              className={`px-3 py-2 text-[11px] leading-snug border-b shrink-0 ${
                statusMessage.type === 'ok'
                  ? 'bg-[#027648]/50 border-[#03B26C]/40 text-[#AEEFD5]'
                  : statusMessage.type === 'warn'
                    ? 'bg-[#333D4B]/40 border-[#FE9800]/40 text-[#FFEFBF]'
                    : 'bg-[#A51926]/50 border-[#F04452]/40 text-[#FFD4D6]'
              }`}
            >
              {statusMessage.text}
            </div>
          )}

          {/* Hidden Elements Recovery Bar */}
          {hiddenRecords.length > 0 && (
            <div className="px-3 py-1.5 bg-[#191F28]/60 border-b border-[#191F28] text-[11px] shrink-0">
              <button
                type="button"
                onClick={() => setShowHiddenDrawer((v) => !v)}
                className="w-full flex items-center justify-between text-[#FFEFBF]"
              >
                <span>非表示要素 {hiddenRecords.length}件</span>
                <span>{showHiddenDrawer ? '閉じる' : '一覧を見る'}</span>
              </button>
              {showHiddenDrawer && (
                <div className="mt-1.5 space-y-1 max-h-24 overflow-y-auto">
                  {hiddenRecords.map((hr) => (
                    <div key={hr.uid} className="flex items-center justify-between gap-2 bg-[#191F28] px-2 py-1 rounded">
                      <span className="truncate text-[#E5E8EB]">
                        {getKoreanElementLabel(hr.el)} · {(hr.baseline.initialText || '要素').slice(0, 16)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRestoreHidden(hr.uid)}
                        className="px-1.5 py-0.5 text-[11px] rounded bg-brand text-white shrink-0"
                      >
                        再表示
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Scrollable Property Sections */}
          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-4">
            {/* Section 1: Text & Line Breaks */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-[12px] font-bold text-brand">テキスト · 改行</h4>
                <span className="text-[11px] text-[#8B95A1]">画面ダブルクリック可</span>
              </div>
              <textarea
                value={computedValues.text}
                onChange={(e) => handlePanelTextChange(e.target.value)}
                rows={Math.max(2, Math.min(5, computedValues.text.split('\n').length))}
                placeholder="テキストを入力してEnterで改行"
                className="w-full rounded-lg bg-[#191F28] border border-[#333D4B] px-2.5 py-1.5 text-[12px] text-white focus:border-brand outline-none resize-y"
              />
              <PixelStepperControl
                label="文字サイズ"
                value={computedValues.fontSize}
                min={10}
                max={42}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ fontSize: `${v}px` })}
              />
              <PixelStepperControl
                label="行間"
                value={computedValues.lineHeight}
                min={12}
                max={64}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ lineHeight: `${v}px` })}
              />
              <div className="space-y-1">
                <span className="text-[11px] text-[#D1D6DB]">改行モード</span>
                <div className="grid grid-cols-3 gap-1">
                  {[
                    { id: 'default', label: '標準', ws: 'normal', wb: 'normal' },
                    { id: 'keep', label: '文節折返し', ws: 'pre-line', wb: 'keep-all' },
                    { id: 'nowrap', label: '1行固定', ws: 'nowrap', wb: 'normal' },
                  ].map((mode) => {
                    const active =
                      mode.id === 'nowrap'
                        ? computedValues.whiteSpace === 'nowrap'
                        : mode.id === 'keep'
                          ? computedValues.whiteSpace === 'pre-line' && computedValues.wordBreak === 'keep-all'
                          : computedValues.whiteSpace !== 'nowrap' && computedValues.wordBreak !== 'keep-all';
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => {
                          beginDiscreteStyleChange();
                          updateSelectedStyle({ whiteSpace: mode.ws, wordBreak: mode.wb });
                        }}
                        className={`py-1 px-1.5 rounded-lg text-[11px] font-medium border ${
                          active
                            ? 'bg-brand border-brand text-white'
                            : 'bg-[#191F28] border-[#333D4B] text-[#D1D6DB] hover:bg-[#333D4B]'
                        }`}
                      >
                        {mode.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            <hr className="border-[#191F28]" />

            {/* Section 2: Size */}
            <section className="space-y-2.5">
              <h4 className="text-[12px] font-bold text-brand">サイズ (幅 / 高さ)</h4>
              <PixelStepperControl
                label="幅"
                value={computedValues.width}
                min={20}
                max={430}
                isAuto={computedValues.widthIsAuto}
                onResetAuto={() => updateSelectedStyle({ width: '__RESET__' })}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ width: `${v}px` })}
              />
              <PixelStepperControl
                label="高さ"
                value={computedValues.height}
                min={16}
                max={400}
                isAuto={computedValues.heightIsAuto}
                onResetAuto={() => updateSelectedStyle({ height: '__RESET__' })}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ height: `${v}px` })}
              />
            </section>

            <hr className="border-[#191F28]" />

            {/* Section 3: Inner Padding */}
            <section className="space-y-2.5">
              <h4 className="text-[12px] font-bold text-brand">内側余白 (上下左右)</h4>
              <PixelStepperControl
                label="上パディング"
                value={computedValues.paddingTop}
                min={0}
                max={80}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ paddingTop: `${v}px` })}
              />
              <PixelStepperControl
                label="下パディング"
                value={computedValues.paddingBottom}
                min={0}
                max={80}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ paddingBottom: `${v}px` })}
              />
              <PixelStepperControl
                label="左パディング"
                value={computedValues.paddingLeft}
                min={0}
                max={80}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ paddingLeft: `${v}px` })}
              />
              <PixelStepperControl
                label="右パディング"
                value={computedValues.paddingRight}
                min={0}
                max={80}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ paddingRight: `${v}px` })}
              />
            </section>

            <hr className="border-[#191F28]" />

            {/* Section 4: Outer Margin */}
            <section className="space-y-2.5">
              <h4 className="text-[12px] font-bold text-brand">外側余白 (上下左右)</h4>
              <PixelStepperControl
                label="上マージン"
                value={computedValues.marginTop}
                min={-40}
                max={80}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ marginTop: `${v}px` })}
              />
              <PixelStepperControl
                label="下マージン"
                value={computedValues.marginBottom}
                min={-40}
                max={80}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ marginBottom: `${v}px` })}
              />
              <PixelStepperControl
                label="左マージン"
                value={computedValues.marginLeft}
                min={-40}
                max={80}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ marginLeft: `${v}px` })}
              />
              <PixelStepperControl
                label="右マージン"
                value={computedValues.marginRight}
                min={-40}
                max={80}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ marginRight: `${v}px` })}
              />
            </section>

            <hr className="border-[#191F28]" />

            {/* Section 5: Border Radius & Border */}
            <section className="space-y-2.5 pb-2">
              <h4 className="text-[12px] font-bold text-brand">角丸 · 枠線</h4>
              <PixelStepperControl
                label="角丸半径"
                value={computedValues.borderRadius}
                min={0}
                max={50}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ borderRadius: `${v}px` })}
              />
              <PixelStepperControl
                label="枠線の太さ"
                value={computedValues.borderWidth}
                min={0}
                max={12}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ borderWidth: `${v}px` })}
              />
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-[#E5E8EB] font-medium">枠線カラー</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      aria-label="枠線カラーを選択"
                      value={computedValues.borderColor}
                      onPointerDown={beginDiscreteStyleChange}
                      onChange={(e) => updateSelectedStyle({ borderColor: e.target.value })}
                      className="w-7 h-6 rounded cursor-pointer bg-transparent border border-[#333D4B]"
                    />
                    <span className="font-mono text-[11px] text-[#8B95A1]">
                      {computedValues.borderColor.toUpperCase()}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {BORDER_PRESET_COLORS.map((preset) => (
                    <button
                      key={preset.hex}
                      type="button"
                      title={preset.label}
                      onClick={() => {
                        beginDiscreteStyleChange();
                        updateSelectedStyle({
                          borderColor: preset.hex,
                          ...(computedValues.borderWidth === 0
                            ? { borderWidth: '1px', borderStyle: 'solid' }
                            : {}),
                        });
                      }}
                      style={{ backgroundColor: preset.hex }}
                      className="w-5 h-5 rounded-full border border-white/30 hover:scale-110 transition-transform"
                    />
                  ))}
                </div>
              </div>
            </section>
          </div>

          {/* Optional Revert Last Disk Save Footer */}
          {canRevertLastSave && (
            <div className="px-3.5 py-2 border-t border-[#191F28] bg-[#191F28]/70 flex items-center justify-between text-[11px] shrink-0">
              <span className="text-[#8B95A1]">ファイルに保存済み</span>
              <button
                type="button"
                disabled={saving}
                onClick={handleRevertLastSave}
                className="px-2 py-1 rounded bg-[#191F28] hover:bg-[#333D4B] text-[#FFEFBF] font-medium"
              >
                直前の保存を元に戻す
              </button>
            </div>
          )}
        </aside>
      )}

    </>
  );
}
