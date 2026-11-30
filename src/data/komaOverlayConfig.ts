export type KomaOverlayWeight = 500 | 600 | 700 | 800 | 900;
export type KomaOverlayAlign = 'left' | 'center' | 'right';

export interface KomaCardOverlayStyle {
  bottomPx: number;
  horizontalPx: number;
  nameSizePx: number;
  facultySizePx: number;
  fontWeight: KomaOverlayWeight;
  align: KomaOverlayAlign;
}

export const DEFAULT_KOMA_CARD_OVERLAY_STYLE: KomaCardOverlayStyle = {
  bottomPx: 14,
  horizontalPx: 16,
  nameSizePx: 20,
  facultySizePx: 13.5,
  fontWeight: 700,
  align: 'right',
};
