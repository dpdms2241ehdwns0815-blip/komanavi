export const APP_TOAST_EVENT = 'komanavi:toast';

export type AppToast = { message: string; tone?: 'success' | 'error' | 'info' };

export function showAppToast(message: string, tone?: AppToast['tone']) {
  if (typeof window === 'undefined' || !message.trim()) return;
  window.dispatchEvent(new CustomEvent<AppToast>(APP_TOAST_EVENT, { detail: { message, tone } }));
}
