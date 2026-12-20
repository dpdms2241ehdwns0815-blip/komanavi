import type { MapRadiusMeters } from '@/types/komanavi';
import type { NativeMapTransparencyMode } from '@/lib/nativeGoogleMaps';

export type MapProvider = 'osm' | 'google-native';

export interface CampusMapPoiClickEvent {
  name: string;
  placeId?: string;
  lat: number;
  lng: number;
}

export interface CampusMapPinItem {
  id: string;
  name: string;
  lat: number;
  lng: number;
  doodleIdx: number;
}

export interface CampusMapAdapterHandle {
  panTo: (lat: number, lng: number) => void;
  setView: (lat: number, lng: number, zoom?: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

export interface CampusMapAdapterProps {
  center: [number, number];
  totalRadiusMeters: number;
  campusEdgeRadiusMeters: number;
  radiusMeters: MapRadiusMeters | 0;
  locationSharing: boolean;
  pins: CampusMapPinItem[];
  activePinId: string | null;
  provider?: MapProvider;
  pickerPin?: [number, number] | null;
  pickerLabel?: string | null;
  hidePickerMarker?: boolean;
  freeZoom?: boolean;
  initialZoom?: number;
  /** When false on native Google Maps, unmounts the native surface & restores opaque background. */
  active?: boolean;
  /** Disables native map touch input while keeping the map viewport size 100% fixed. */
  touchDisabled?: boolean;
  /** Controls which DOM shell path becomes transparent when native Google Maps is active. */
  transparencyMode?: NativeMapTransparencyMode;
  onMapClick?: (lat: number, lng: number) => void;
  onPoiClick?: (poi: CampusMapPoiClickEvent) => void;
  onCenterChange?: (lat: number, lng: number) => void;
  onSelectPin?: (pinId: string) => void;
  onEngineChange?: (engine: MapProvider) => void;
}
