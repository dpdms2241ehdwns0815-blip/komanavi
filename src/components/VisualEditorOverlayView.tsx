'use client';

import React from 'react';
import { VisualEditorInspectorPanel } from './VisualEditorInspectorPanel';

export interface InlineTextEditorState {
  uid: string;
  el: HTMLElement;
  rect: DOMRect;
  initialValue: string;
  value: string;
  fontSize: string;
  lineHeight: string;
  fontWeight: string;
  fontFamily: string;
  textAlign: string;
  color: string;
  backgroundColor: string;
}

type VisualEditorOverlayViewProps = React.ComponentProps<typeof VisualEditorInspectorPanel> & {
  hoverRect: { rect: DOMRect; label: string } | null;
  selectedRect: DOMRect | null;
  inlineEditor: InlineTextEditorState | null;
  inlineTextareaRef: React.RefObject<HTMLTextAreaElement | null>;
  setInlineEditor: React.Dispatch<React.SetStateAction<InlineTextEditorState | null>>;
  commitInlineEditor: () => void;
  setEditMode: React.Dispatch<React.SetStateAction<boolean>>;
  setHoverRect: React.Dispatch<React.SetStateAction<{ rect: DOMRect; label: string } | null>>;
};

export function VisualEditorOverlayView({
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
  hoverRect,
  selectedRect,
  inlineEditor,
  inlineTextareaRef,
  setInlineEditor,
  commitInlineEditor,
  setEditMode,
  setHoverRect,
}: VisualEditorOverlayViewProps) {
  return (
    <div data-visual-editor-ui="true" className="fixed inset-0 pointer-events-none z-[2147483000]">
      {/* Hover Highlight Box */}
      {editMode && hoverRect && (!selectedRect || hoverRect.rect.left !== selectedRect.left || hoverRect.rect.top !== selectedRect.top) && (
        <div
          style={{
            position: 'fixed',
            left: hoverRect.rect.left,
            top: hoverRect.rect.top,
            width: hoverRect.rect.width,
            height: hoverRect.rect.height,
            border: '1.5px dashed #3182F6',
            borderRadius: '4px',
            backgroundColor: 'rgba(49, 130, 246, 0.06)',
            pointerEvents: 'none',
            zIndex: 2147483001,
          }}
        >
          <span
            style={{
              position: 'absolute',
              top: -20,
              left: 0,
              backgroundColor: '#3182F6',
              color: '#FFFFFF',
              fontSize: '10px',
              fontWeight: 600,
              padding: '1px 6px',
              borderRadius: '4px',
              whiteSpace: 'nowrap',
            }}
          >
            {hoverRect.label}
          </span>
        </div>
      )}

      {/* Selected Element Highlight Frame */}
      {editMode && selectedRect && !inlineEditor && (
        <div
          style={{
            position: 'fixed',
            left: selectedRect.left,
            top: selectedRect.top,
            width: selectedRect.width,
            height: selectedRect.height,
            border: '2px solid #3182F6',
            borderRadius: '4px',
            boxShadow: '0 0 0 1px rgba(255,255,255,0.8)',
            pointerEvents: 'none',
            zIndex: 2147483002,
          }}
        >
          <span
            style={{
              position: 'absolute',
              top: -22,
              left: 0,
              backgroundColor: '#3182F6',
              color: '#FFFFFF',
              fontSize: '10.5px',
              fontWeight: 700,
              padding: '2px 7px',
              borderRadius: '4px',
              whiteSpace: 'nowrap',
            }}
          >
            {computedValues?.label} · {Math.round(selectedRect.width)}×{Math.round(selectedRect.height)}px
          </span>
        </div>
      )}

      {/* Double-Click Inline Text Editor */}
      {editMode && inlineEditor && (
        <div
          data-visual-editor-ui="true"
          data-visual-editor-inline-editor="true"
          style={{
            position: 'fixed',
            left: Math.max(8, inlineEditor.rect.left - 4),
            top: Math.max(8, inlineEditor.rect.top - 4),
            minWidth: Math.max(140, inlineEditor.rect.width + 8),
            zIndex: 2147483020,
            pointerEvents: 'auto',
          }}
          className="bg-[#191F28] border-2 border-brand rounded-lg p-1.5 shadow-2xl"
        >
          <textarea
            ref={inlineTextareaRef}
            value={inlineEditor.value}
            onChange={(e) => {
              const nextVal = e.target.value;
              setInlineEditor((prev) => (prev ? { ...prev, value: nextVal } : null));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setInlineEditor(null);
              } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                commitInlineEditor();
              }
            }}
            rows={Math.max(2, inlineEditor.value.split('\n').length)}
            style={{
              fontSize: inlineEditor.fontSize,
              lineHeight: inlineEditor.lineHeight,
              fontWeight: inlineEditor.fontWeight,
              fontFamily: inlineEditor.fontFamily,
              textAlign: inlineEditor.textAlign as React.CSSProperties['textAlign'],
            }}
            className="w-full min-h-[44px] bg-[#FFFFFF] text-ink-primary rounded px-2 py-1 outline-none resize-y"
          />
          <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-[#D1D6DB] px-0.5">
            <span>Enter = 改行</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setInlineEditor(null)}
                className="px-2 py-0.5 rounded bg-[#191F28] hover:bg-[#333D4B] text-[#D1D6DB]"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={() => commitInlineEditor()}
                className="px-2 py-0.5 rounded bg-brand hover:bg-brand text-white font-semibold"
              >
                適用
              </button>
            </div>
          </div>
        </div>
      )}

      <VisualEditorInspectorPanel
        editMode={editMode}
        selectedRecord={selectedRecord}
        computedValues={computedValues}
        viewportWidth={viewportWidth}
        apiConnected={apiConnected}
        setSelectedUid={setSelectedUid}
        handleDuplicateSelected={handleDuplicateSelected}
        handleHideSelected={handleHideSelected}
        undoCount={undoCount}
        handleUndo={handleUndo}
        saving={saving}
        pendingOpsCount={pendingOpsCount}
        handleSaveToSource={handleSaveToSource}
        statusMessage={statusMessage}
        hiddenRecords={hiddenRecords}
        setShowHiddenDrawer={setShowHiddenDrawer}
        showHiddenDrawer={showHiddenDrawer}
        handleRestoreHidden={handleRestoreHidden}
        handlePanelTextChange={handlePanelTextChange}
        beginDiscreteStyleChange={beginDiscreteStyleChange}
        updateSelectedStyle={updateSelectedStyle}
        canRevertLastSave={canRevertLastSave}
        handleRevertLastSave={handleRevertLastSave}
      />

      {/* Floating Compact Bar when Edit Mode is ON but no element selected yet */}
      {editMode && !selectedRecord && (
        <div
          data-visual-editor-ui="true"
          style={{
            position: 'fixed',
            bottom: 64,
            right: 16,
            pointerEvents: 'auto',
            zIndex: 2147483010,
          }}
          className="max-w-[300px] bg-[#191F28]/95 text-[#F2F4F6] border border-[#333D4B] rounded-xl px-3.5 py-2.5 shadow-xl space-y-2"
        >
          <div className="text-[12px] leading-relaxed">
            <strong className="text-brand block mb-0.5">編集モード ON（操作一時停止）</strong>
            画面上のボタンや文字を<strong>クリック</strong>してください。
            <br />
            文字を<strong>ダブルクリック</strong>すると直接編集できます。
          </div>
          {(pendingOpsCount > 0 || undoCount > 0 || hiddenRecords.length > 0 || canRevertLastSave) && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#191F28]">
              {undoCount > 0 && (
                <button
                  type="button"
                  onClick={handleUndo}
                  className="px-2 py-1 text-[11px] rounded bg-[#191F28] hover:bg-[#333D4B] text-white"
                >
                  元に戻す ({undoCount})
                </button>
              )}
              {hiddenRecords.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleRestoreHidden(hiddenRecords[hiddenRecords.length - 1].uid)}
                  className="px-2 py-1 text-[11px] rounded bg-[#191F28] hover:bg-[#333D4B] text-[#FFEFBF]"
                >
                  非表示要素を復元
                </button>
              )}
              {pendingOpsCount > 0 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveToSource}
                  className="ml-auto px-2.5 py-1 text-[11px] font-bold rounded bg-brand hover:bg-brand text-white"
                >
                  {saving ? '保存中...' : `保存 (${pendingOpsCount})`}
                </button>
              )}
              {pendingOpsCount === 0 && canRevertLastSave && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleRevertLastSave}
                  className="px-2 py-1 text-[11px] rounded bg-[#191F28] hover:bg-[#333D4B] text-[#FFEFBF]"
                >
                  直前の保存を元に戻す
                </button>
              )}
            </div>
          )}
          {statusMessage && (
            <div
              className={`text-[11px] px-2 py-1 rounded ${
                statusMessage.type === 'ok'
                  ? 'bg-[#027648]/60 text-[#AEEFD5]'
                  : statusMessage.type === 'warn'
                    ? 'bg-[#333D4B]/50 text-[#FFEFBF]'
                    : 'bg-[#A51926]/60 text-[#FFD4D6]'
              }`}
            >
              {statusMessage.text}
            </div>
          )}
        </div>
      )}

      {/* Bottom-Right Fixed Toggle Pill: 編集モード ON/OFF */}
      <button
        type="button"
        data-visual-editor-ui="true"
        onClick={() => {
          setEditMode((prev) => {
            const next = !prev;
            if (!next) {
              setInlineEditor(null);
              setHoverRect(null);
            }
            return next;
          });
        }}
        style={{
          position: 'fixed',
          bottom: 16,
          right: 16,
          pointerEvents: 'auto',
          zIndex: 2147483030,
        }}
        className={`hidden md:flex items-center gap-2 px-3.5 py-2 rounded-full text-[12px] font-bold whitespace-nowrap shrink-0 shadow-lg border transition-[transform,opacity,background-color,border-color] active:scale-95 ${
          editMode
            ? 'bg-brand hover:bg-brand text-white border-brand'
            : 'bg-[#191F28]/90 hover:bg-[#191F28] text-[#F2F4F6] border-[#333D4B]'
        }`}
      >
        <span
          className={`w-2 h-2 rounded-full ${
            editMode ? 'bg-[#76E4B8] kn-live-breathe' : 'bg-[#6B7684]'
          }`}
        />
        <span>{editMode ? '編集モード ON' : '編集モード OFF'}</span>
        {editMode && pendingOpsCount > 0 && (
          <span className="px-1.5 py-0.2 rounded-full bg-white/20 text-[11px]">
            {pendingOpsCount}
          </span>
        )}
      </button>
    </div>
  );
}
