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
  bottomPx: 35,
  horizontalPx: 20,
  nameSizePx: 30,
  facultySizePx: 20,
  fontWeight: 900,
  align: 'right',
};
