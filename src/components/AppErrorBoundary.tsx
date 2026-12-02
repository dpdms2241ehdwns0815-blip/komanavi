'use client';

import React from 'react';
import { clearPersistedState } from '@/lib/komanaviService';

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
      <div className="min-h-[100dvh] w-full flex items-center justify-center bg-[#FAFAFA] p-5">
        <div className="w-full max-w-[380px] rounded-3xl bg-[#FFFFFF] border border-[#E4E4E7] p-6 text-center space-y-4 shadow-lg">
          <div className="w-12 h-12 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] text-[#EF4444] mx-auto flex items-center justify-center text-[20px] font-bold">
            !
          </div>
          <div className="space-y-1">
            <h2 className="text-[16px] font-bold text-[#111111]">表示エラーが発生しました</h2>
            <p className="text-[11.5px] text-[#71717A] leading-relaxed">
              画面の読み込み中に一時的な問題が発生しました。再読み込みで復帰できます。
            </p>
            {this.state.errorMessage && (
              <p className="text-[10px] font-num text-[#71717A] bg-[#F4F4F5] rounded-xl px-2.5 py-1.5 break-all">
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
              className="w-full py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold"
            >
              画面を再読み込み
            </button>
            <button
              type="button"
              onClick={() => {
                clearPersistedState();
                if (typeof window !== 'undefined') window.location.reload();
              }}
              className="w-full py-2.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[#EF4444] text-[11.5px] font-bold"
            >
              ローカルキャッシュを初期化して再起動
            </button>
          </div>
        </div>
      </div>
    );
  }
}
