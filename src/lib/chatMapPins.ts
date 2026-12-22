import type { MapPin } from '@/types/komanavi';

export interface PendingChatMapPinFocus {
  pinId: string;
  campus?: string;
}

export const CHAT_MAP_PIN_FOCUS_EVENT = 'komanavi:focus-chat-map-pin';

let pendingFocusTarget: PendingChatMapPinFocus | null = null;

export function requestFocusChatMapPin(target: PendingChatMapPinFocus) {
  pendingFocusTarget = target;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<PendingChatMapPinFocus>(CHAT_MAP_PIN_FOCUS_EVENT, { detail: target }));
  }
}

export function peekPendingChatMapPinFocus(): PendingChatMapPinFocus | null {
  return pendingFocusTarget;
}

export function consumePendingChatMapPinFocus(pinId?: string): PendingChatMapPinFocus | null {
  if (!pendingFocusTarget) return null;
  if (pinId && pendingFocusTarget.pinId !== pinId) return null;
  const current = pendingFocusTarget;
  pendingFocusTarget = null;
  return current;
}

export function chatMapPinId(profileId: string) {
  return `mp_promoted_${profileId}`;
}

export function isChatMapPin(pin: MapPin) {
  return pin.id.startsWith('mp_promoted_');
}

export function getVisibleCampusPins(
  campusPins: MapPin[],
  livePins: MapPin[],
  isGuest: boolean,
  locationSharing: boolean,
): MapPin[] {
  if (isGuest) return [];
  if (!locationSharing) return campusPins.filter(isChatMapPin);
  return livePins.length > 0 ? [...campusPins.filter(isChatMapPin), ...livePins] : campusPins;
}
