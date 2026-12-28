'use client';

import { AppHeader } from '@/components/ui/AppHeader';
import { AppIcon } from '@/components/AppIcon';
import { TabletFloatingWindow } from '@/components/layout/TabletFloatingWindow';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import {
  DEFAULT_CAMPUS_CONVENIENCE_PUSH_PREFS,
  type CampusConveniencePushKind,
  type CampusConveniencePushPrefs,
} from '@/types/komanavi';

interface MyPageSettingsOverlayProps {
  open: boolean;
  onClose: () => void;
  academicNoticeTitle: string;
  conveniencePushTitles: Record<CampusConveniencePushKind, string>;
  permPush: boolean;
  onTogglePush: () => void;
  academicNoticePush?: boolean;
  onToggleAcademicNoticePush?: () => void;
  conveniencePushPrefs?: CampusConveniencePushPrefs;
  onToggleConveniencePushKind?: (kind: CampusConveniencePushKind) => void;
  firstPeriodReminder?: boolean;
  onToggleFirstPeriodReminder?: () => void;
  aiLiveSimEnabled?: boolean;
  onToggleAiLiveSim?: () => void;
}

export function SettingsToggleSwitch({
  checked,
  disabled = false,
  label,
  onToggle,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      disabled={disabled}
      aria-busy={disabled}
      aria-checked={checked}
      aria-label={`${label} ${checked ? 'ON' : 'OFF'}`}
      onClick={onToggle}
      className="size-[44px] shrink-0 inline-grid place-items-center rounded-full disabled:opacity-50 smooth-tap kn-press"
    >
      <span
        aria-hidden="true"
        className={`inline-flex h-[24px] w-[42px] items-center rounded-full p-[2px] transition-colors ${
          checked ? 'bg-[var(--kn-switch-on)]' : 'bg-[var(--kn-border-strong)]'
        }`}
      >
        <span
          className={`inline-block h-[20px] w-[20px] rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] transition-transform duration-200 ${
            checked ? 'translate-x-[18px]' : 'translate-x-0'
          }`}
        />
      </span>
    </button>
  );
}

export function MyPageSettingsOverlay(props: MyPageSettingsOverlayProps) {
  if (!props.open) return null;

  return (
    <TabletFloatingWindow
      zIndexClass="z-[76]"
      mobileBgClass="bg-[var(--kn-bg)]"
      widthClass="lg:w-[min(600px,calc(100%-48px))]"
      heightClass="lg:h-[min(84dvh,780px)]"
      onBackdropClick={props.onClose}
    >
      <div className="relative w-full min-w-0 max-w-full h-full overflow-hidden box-border pt-[var(--sat)] lg:pt-0 bg-[var(--kn-bg)] flex flex-col anim-slide lg:animate-none">
      <AppHeader
        variant="canvas"
        title="プッシュ通知"
        left={
          <button
            type="button"
            onClick={props.onClose}
            aria-label="戻る"
            className="size-[44px] shrink-0 inline-flex items-center justify-center rounded-full text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] transition-colors smooth-tap kn-press"
          >
            <AppIcon name="chevronLeft" className="w-4 h-4" />
          </button>
        }
      />
      <div className="flex-1 w-full min-w-0 max-w-full min-h-0 overflow-x-hidden overflow-y-auto box-border no-scrollbar px-4 pt-1 pb-5 space-y-4 safe-sheet-pb">
        <div className="w-full min-w-0 md:max-w-[760px] md:mx-auto space-y-4">
        <div className="kn-section-card w-full min-w-0 max-w-full box-border overflow-hidden">
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">プッシュ通知</div>
            <SettingsToggleSwitch
              checked={props.permPush}
              label="プッシュ通知"
              onToggle={props.onTogglePush}
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="px-1 text-[12px] font-bold tracking-wide text-[var(--kn-text-secondary)]">通知の種類</div>
          <div className="kn-section-card w-full min-w-0 max-w-full box-border divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
            {props.onToggleAcademicNoticePush && (
              <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">{props.academicNoticeTitle}</div>
                  <div className="text-[11px] text-[var(--kn-text-secondary)]">休講・教室変更・履修・試験</div>
                </div>
                <SettingsToggleSwitch
                  checked={props.academicNoticePush !== false}
                  label={props.academicNoticeTitle}
                  onToggle={props.onToggleAcademicNoticePush}
                />
              </div>
            )}
            {props.onToggleConveniencePushKind && (
              <>
                {(
                  [
                    {
                      kind: 'cafeteria' as const,
                      emoji: '🍽️',
                      title: props.conveniencePushTitles.cafeteria,
                      desc: '生協食堂の日替わり・営業時間',
                    },
                    {
                      kind: 'academicCalendar' as const,
                      emoji: '📅',
                      title: props.conveniencePushTitles.academicCalendar,
                      desc: '授業開始・定期試験・休業予定',
                    },
                    {
                      kind: 'shuttle' as const,
                      emoji: '🚌',
                      title: props.conveniencePushTitles.shuttle,
                      desc: '運行区分・臨時ダイヤ・運休',
                    },
                    {
                      kind: 'campusLife' as const,
                      emoji: '📚',
                      title: props.conveniencePushTitles.campusLife,
                      desc: '開館時間・休館・学内案内',
                    },
                  ] as const
                ).map((item) => {
                  const convPrefs = props.conveniencePushPrefs ?? DEFAULT_CAMPUS_CONVENIENCE_PUSH_PREFS;
                  const checked = convPrefs[item.kind] !== false;
                  return (
                    <div key={item.kind} className="px-4 py-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-[var(--kn-text-primary)] flex items-center gap-1.5">
                          <span aria-hidden="true" className="native-emoji text-[13px] leading-none">{item.emoji}</span>
                          <span className="min-w-0 [overflow-wrap:anywhere]">{item.title}</span>
                        </div>
                        <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5">{item.desc}</div>
                      </div>
                      <SettingsToggleSwitch
                        checked={checked}
                        label={item.title}
                        onToggle={() => props.onToggleConveniencePushKind?.(item.kind)}
                      />
                    </div>
                  );
                })}
              </>
            )}
            {props.onToggleFirstPeriodReminder && (
              <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">1限 15分前リマインド</div>
                <SettingsToggleSwitch
                  checked={Boolean(props.firstPeriodReminder)}
                  label="1限 15分前リマインド"
                  onToggle={props.onToggleFirstPeriodReminder}
                />
              </div>
            )}
            {IS_DEMO_SEED_ENABLED && props.onToggleAiLiveSim && (
              <div className="px-4 py-3.5 flex items-center justify-between gap-3 bg-[var(--kn-badge-yellow-bg)]">
                <div className="min-w-0 flex items-center gap-1.5 flex-wrap text-[13px] font-semibold text-[var(--kn-text-primary)]">
                  <span>AIリアルタイム通知テスト</span>
                  <span className="px-1.5 py-0.5 kn-tag crayon-yellow-badge">
                    モック専用
                  </span>
                </div>
                <SettingsToggleSwitch
                  checked={Boolean(props.aiLiveSimEnabled)}
                  label="AIリアルタイム通知テスト"
                  onToggle={props.onToggleAiLiveSim}
                />
              </div>
            )}
          </div>
        </div>
        </div>
      </div>
      </div>
    </TabletFloatingWindow>
  );
}
