export type KomaRailSubTab = 'groups' | 'feed' | 'talk' | 'my';

const SELECT_TAB_EVENT = 'komanavi:koma-rail-select-tab';
const ACTIVE_TAB_EVENT = 'komanavi:koma-rail-active-tab';
const CLOSE_OVERLAY_EVENT = 'komanavi:koma-rail-close-overlay';
const MY_OPEN_EVENT = 'komanavi:koma-rail-my-open';
const GROUP_DETAIL_OPEN_EVENT = 'komanavi:koma-group-detail-open';

let currentKomaRailTab: KomaRailSubTab = 'groups';

export function getKomaRailActiveTab(): KomaRailSubTab {
  return currentKomaRailTab;
}

export function dispatchKomaRailTab(tab: KomaRailSubTab): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<KomaRailSubTab>(SELECT_TAB_EVENT, { detail: tab }));
}

export function subscribeKomaRailTab(listener: (tab: KomaRailSubTab) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const tab = (event as CustomEvent<KomaRailSubTab>).detail;
    if (tab === 'groups' || tab === 'feed' || tab === 'talk' || tab === 'my') {
      listener(tab);
    }
  };
  window.addEventListener(SELECT_TAB_EVENT, handler);
  return () => window.removeEventListener(SELECT_TAB_EVENT, handler);
}

export function dispatchKomaActiveTab(tab: KomaRailSubTab): void {
  currentKomaRailTab = tab;
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<KomaRailSubTab>(ACTIVE_TAB_EVENT, { detail: tab }));
}

export function subscribeKomaActiveTab(listener: (tab: KomaRailSubTab) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const tab = (event as CustomEvent<KomaRailSubTab>).detail;
    if (tab === 'groups' || tab === 'feed' || tab === 'talk' || tab === 'my') {
      listener(tab);
    }
  };
  window.addEventListener(ACTIVE_TAB_EVENT, handler);
  return () => window.removeEventListener(ACTIVE_TAB_EVENT, handler);
}

export function dispatchKomaCloseOverlay(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(CLOSE_OVERLAY_EVENT));
}

export function subscribeKomaCloseOverlay(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(CLOSE_OVERLAY_EVENT, listener);
  return () => window.removeEventListener(CLOSE_OVERLAY_EVENT, listener);
}

export function dispatchKomaMyProfileOpen(open: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<boolean>(MY_OPEN_EVENT, { detail: open }));
}

export function subscribeKomaMyProfileOpen(listener: (open: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    listener(Boolean((event as CustomEvent<boolean>).detail));
  };
  window.addEventListener(MY_OPEN_EVENT, handler);
  return () => window.removeEventListener(MY_OPEN_EVENT, handler);
}

export function dispatchKomaGroupDetailOpen(open: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<boolean>(GROUP_DETAIL_OPEN_EVENT, { detail: open }));
}

export function subscribeKomaGroupDetailOpen(listener: (open: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    listener(Boolean((event as CustomEvent<boolean>).detail));
  };
  window.addEventListener(GROUP_DETAIL_OPEN_EVENT, handler);
  return () => window.removeEventListener(GROUP_DETAIL_OPEN_EVENT, handler);
}
