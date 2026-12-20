'use client';

import React from 'react';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Prevents unrecoverable white screens if an unexpected client rendering error occurs.
 */
export class AppErrorBoundary extends React.Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    const msg = error instanceof Error ? error.message : '不明なクライアントエラー';
    return { hasError: true, errorMessage: msg };
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <div className="min-h-[100dvh] w-full flex items-center justify-center bg-[var(--kn-bg)] px-4 pt-[max(1.5rem,var(--sat))] pb-[max(1.5rem,var(--sab))]">
        <div className="kn-section-card w-full max-w-[380px] p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[var(--kn-badge-pink-bg)] text-[var(--kn-status-danger)] mx-auto flex items-center justify-center text-[20px] font-bold">
            !
          </div>
          <div className="space-y-1.5">
            <h2 className="text-[17px] font-bold tracking-[-0.02em] text-[var(--kn-text-primary)]">
              表示エラーが発生しました
            </h2>
            <p className="text-[13px] text-[var(--kn-text-secondary)] leading-relaxed">
              画面の読み込み中に一時的な問題が発生しました。再読み込みで復帰できます。
            </p>
            {this.state.errorMessage && (
              <p className="text-[11px] font-num tabular-nums text-[var(--kn-text-muted)] bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-3 py-2 break-all">
                {this.state.errorMessage}
              </p>
            )}
          </div>
          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined') window.location.reload();
              }}
              className="w-full min-h-[44px] px-4 py-2.5 kn-btn-primary whitespace-nowrap kn-press"
            >
              画面を再読み込み
            </button>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined') window.location.reload();
              }}
              className="w-full min-h-[44px] px-4 py-2.5 kn-btn-secondary whitespace-nowrap kn-press"
            >
              保存データを保持して再起動
            </button>
          </div>
        </div>
      </div>
    );
  }
}
