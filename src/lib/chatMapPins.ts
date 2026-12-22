import type { MapPin } from '@/types/komanavi';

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
