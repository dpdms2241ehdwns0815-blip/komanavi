'use client';

interface IntroNavigationProps {
  variant: 'intro';
  onNext: () => void;
  onSkip: () => void;
}

interface PromptNavigationProps {
  variant: 'prompt';
  currentStep: number;
  hasMoreDialogueBeats: boolean;
  hasTarget: boolean;
  isLast: boolean;
  finishButtonLabel: string;
  onPrev: () => void;
  onRecover?: () => void;
  onNext: () => void;
}

interface PopupNavigationProps {
  variant: 'popup';
  hasMoreExplainBeats: boolean;
  hasMorePopups: boolean;
  currentExplainSlideNum: number;
  totalExplainSlides: number;
  isLast: boolean;
  finishButtonLabel: string;
  onPeek: () => void;
  onNextExplain: () => void;
  onNextPopup: () => void;
  onNext: () => void;
}

interface PeekNavigationProps {
  variant: 'peek';
  hasMoreExplainBeats: boolean;
  hasMorePopups: boolean;
  isLast: boolean;
  finishButtonLabel: string;
  onBack: () => void;
  onNext: () => void;
}

export type TutorialNavigationControlsProps =
  | IntroNavigationProps
  | PromptNavigationProps
  | PopupNavigationProps
  | PeekNavigationProps;

export function TutorialNavigationControls(props: TutorialNavigationControlsProps) {
  if (props.variant === 'intro') {
    return (
      <div className="mt-4 flex items-center gap-2.5">
        <button
          type="button"
          onClick={props.onSkip}
          className="px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] transition-colors smooth-tap"
        >
          あとで
        </button>
        <button
          type="button"
          onClick={props.onNext}
          className="flex-1 py-2.5 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors smooth-tap tutorial-next-bounce"
        >
          始める ›
        </button>
      </div>
    );
  }

  if (props.variant === 'prompt') {
    return (
      <div className="flex items-center justify-between gap-2 pt-0.5">
        {props.currentStep > 0 ? (
          <button
            type="button"
            onClick={props.onPrev}
            className="px-2.5 py-1.5 -ml-1 rounded-xl text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] transition-colors smooth-tap"
          >
            ‹ 前のステップ
          </button>
        ) : (
          <span />
        )}
        {!props.hasMoreDialogueBeats && (
          <div className="flex items-center gap-2">
            {!props.hasTarget && props.onRecover && (
              <button
                type="button"
                onClick={props.onRecover}
                className="px-3 py-1.5 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-bold text-[var(--kn-text-primary)] transition-colors smooth-tap"
              >
                画面を開く
              </button>
            )}
            <button
              type="button"
              onClick={props.onNext}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors smooth-tap ${
                !props.hasTarget
                  ? 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] tutorial-next-bounce'
                  : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)]'
              }`}
            >
              {!props.hasTarget ? (props.isLast ? props.finishButtonLabel : '次へ進む ›') : 'このステップを飛ばす ›'}
            </button>
          </div>
        )}
      </div>
    );
  }

  if (props.variant === 'popup') {
    return (
      <div className="flex items-center gap-2.5 pt-0.5">
        <button
          type="button"
          onClick={props.onPeek}
          className="px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] shrink-0 transition-colors smooth-tap"
        >
          画面を見る
        </button>
        {props.hasMoreExplainBeats ? (
          <button
            type="button"
            onClick={props.onNextExplain}
            className="flex-1 py-2.5 px-3 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold transition-colors smooth-tap tutorial-next-bounce"
          >
            次の説明 › ({props.currentExplainSlideNum}/{props.totalExplainSlides})
          </button>
        ) : props.hasMorePopups ? (
          <button
            type="button"
            onClick={props.onNextPopup}
            className="flex-1 py-2.5 px-3 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold transition-colors smooth-tap tutorial-next-bounce"
          >
            補足を見る › ({props.currentExplainSlideNum}/{props.totalExplainSlides})
          </button>
        ) : (
          <button
            type="button"
            onClick={props.onNext}
            className="flex-1 py-2.5 px-3 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold transition-colors smooth-tap tutorial-next-bounce"
          >
            {props.isLast ? props.finishButtonLabel : '次へ進む ›'}
          </button>
        )}
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={props.onBack}
        className="px-3.5 py-2 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-bold text-[var(--kn-text-primary)] shrink-0 transition-colors smooth-tap"
      >
        説明に戻る
      </button>
      <button
        type="button"
        onClick={props.onNext}
        className="flex-1 py-2 px-3 rounded-xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold transition-colors smooth-tap tutorial-next-bounce"
      >
        {props.hasMoreExplainBeats || props.hasMorePopups ? '次の説明 ›' : props.isLast ? props.finishButtonLabel : '次へ進む ›'}
      </button>
    </>
  );
}
