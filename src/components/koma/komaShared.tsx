'use client';

import React from 'react';
import { DEFAULT_KOMA_CARD_OVERLAY_STYLE } from '@/data/komaOverlayConfig';
import { normalizeGradeForUni } from '@/data/constants';
import type { KomaPhotoItem, KomaProfile, KomaPurposeBadge, UniversityName } from '@/types/komanavi';

export const KOMA_QA_LEGACY_KEY = 'komanavi_my_koma_qa_v1';

export function getScopedKomaQaStorageKey(userId?: string | null): string {
  const clean = (userId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return clean ? `${KOMA_QA_LEGACY_KEY}_${clean}` : KOMA_QA_LEGACY_KEY;
}

export const KOMA_OVERLAY_STYLE = DEFAULT_KOMA_CARD_OVERLAY_STYLE;

/** Uses the account profile photo as the canonical avatar; Koma profile photos remain a separate gallery. */
export function getKomaAccountAvatarPhoto(
  profile: Pick<KomaProfile, 'avatarUrl' | 'photos'>
): KomaPhotoItem | undefined {
  if (profile.avatarUrl) {
    return { scene: 'campus_coffee', caption: '', customUrl: profile.avatarUrl };
  }
  return profile.photos.find((photo) => Boolean(photo?.customUrl)) ?? profile.photos[0];
}

export const KOMA_AGE_OPTIONS = [
  '18歳', '19歳', '20歳', '21歳', '22歳', '23歳',
  '24歳', '25歳', '26歳', '27歳', '28歳', '29歳',
] as const;

export const KOMA_CAPTION_SUGGESTIONS = [
  'カフェ巡り中',
  '空きコマの一枚',
  '最近のお気に入り',
  'キャンパス散歩',
] as const;

export const KOMA_PURPOSE_DESCRIPTIONS: Record<KomaPurposeBadge, string> = {
  '友だち探し': '同じ大学で気軽に話せる同級生・先輩後輩とつながる',
  'ゼミ・研究仲間': '専攻・ゼミ・卒論・資格勉強について情報交換できる仲間を探す',
  'ごはん・カフェ仲間': '昼休みや空きコマに一緒に学食・カフェに行ける仲間探し',
  'テスト勉強仲間': '図書館や講義前後でノート共有・勉強会ができる仲間',
  '趣味・サークル仲間': 'カフェ・カメラ・音楽・スポーツなど共通の趣味でつながる',
  '空きコマ雑談': '次の授業までの空き時間に気軽にチャットや合流を楽しむ',
};

export const KOMA_QA_HINTS = [
  '図書館の窓側でコーヒー飲みながら課題したり、芝生でのんびりしてます',
  'フィルムカメラでキャンパス周辺を撮ることと、純喫茶のプリン巡り！',
  '空きコマに学食や生協カフェの新作スイーツを一緒に食べに行きたいです',
  '中央図書館の2Fラウンジか、生協カフェ横のテラス席によくいます',
  '午前中はゆっくり起きて、午後から街歩きしたり映画を観るのが理想です',
] as const;

export const PREFECTURE_REGION_GROUPS = [
  { label: '関東', prefs: ['東京都', '神奈川県', '埼玉県', '千葉県', '茨城県', '栃木県', '群馬県'] },
  { label: '関西', prefs: ['大阪府', '京都府', '兵庫県', '滋賀県', '奈良県', '和歌山県'] },
  { label: '北海道・東北', prefs: ['北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県'] },
  { label: '中部', prefs: ['愛知県', '静岡県', '岐阜県', '三重県', '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県'] },
  { label: '中国・四国', prefs: ['広島県', '岡山県', '山口県', '鳥取県', '島根県', '香川県', '愛媛県', '徳島県', '高知県'] },
  { label: '九州・沖縄', prefs: ['福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県'] },
  { label: '海外', prefs: ['中国', '韓国', 'アメリカ', 'ベトナム', '台湾', 'タイ', 'インドネシア', 'マレーシア', 'イギリス', 'オーストラリア'] },
] as const;

export function parseFootprintMinutes(txt?: string): number {
  if (!txt) return 9999;
  const m = txt.match(/(\d+)/);
  if (!m) return 9999;
  const n = Number(m[1]);
  return txt.includes('時間') ? n * 60 : n;
}

export function parseHeightCm(h: string): number | null {
  const m = h.match(/(\d{3})/);
  return m ? Number(m[1]) : null;
}

export function formatKomaProfileMetaLine(prof: KomaProfile, uni: UniversityName): string {
  const parts: string[] = [];
  if (prof.showFaculty !== false && prof.faculty) parts.push(prof.faculty);
  if (prof.showGrade !== false && prof.yearNum) {
    parts.push(normalizeGradeForUni(`${prof.yearNum}年`, uni));
  }
  if (prof.gender && prof.gender !== '非公開') parts.push(prof.gender);
  return parts.length > 0 ? parts.join(' · ') : 'キャンパスメンバー';
}

export function FootprintSvg({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <g transform="rotate(-14 8 13)">
        <ellipse cx="7.5" cy="14.5" rx="2.3" ry="3.2" fill="#FEF08A" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="5.7" cy="9.7" r="0.9" fill="currentColor" />
        <circle cx="7.6" cy="9.2" r="0.95" fill="currentColor" />
        <circle cx="9.4" cy="9.9" r="0.85" fill="currentColor" />
      </g>
      <g transform="rotate(14 16 11)">
        <ellipse cx="16.2" cy="12.2" rx="2.3" ry="3.2" fill="#FEF08A" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="14.4" cy="7.4" r="0.85" fill="currentColor" />
        <circle cx="16.3" cy="6.9" r="0.95" fill="currentColor" />
        <circle cx="18.1" cy="7.6" r="0.9" fill="currentColor" />
      </g>
    </svg>
  );
}

export function StarConnectSvg({ filled = false, className = 'w-3.5 h-3.5' }: { filled?: boolean; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

export function KomaCardPhotoOverlay({
  name,
  ageLabel,
  faculty,
  showFaculty,
}: {
  name: string;
  ageLabel: string;
  faculty?: string;
  showFaculty: boolean;
}) {
  return (
    <>
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[40%]"
        style={{
          background:
            'linear-gradient(to top, rgba(9, 9, 11, 0.90) 0%, rgba(9, 9, 11, 0.68) 48%, rgba(9, 9, 11, 0.24) 80%, rgba(9, 9, 11, 0) 100%)',
        }}
      />
      <div
        className="absolute pointer-events-none select-none z-10"
        style={{
          bottom: '22px',
          right: `${KOMA_OVERLAY_STYLE.horizontalPx}px`,
          textAlign: KOMA_OVERLAY_STYLE.align,
        }}
      >
        <div
          className="text-[#FFFFFF] leading-tight whitespace-nowrap"
          style={{
            fontSize: `${KOMA_OVERLAY_STYLE.nameSizePx}px`,
            fontWeight: KOMA_OVERLAY_STYLE.fontWeight,
            textShadow: '0 2px 12px rgba(0,0,0,0.88), 0 1px 3px rgba(0,0,0,0.95)',
          }}
        >
          {name}  {ageLabel}
        </div>
        {showFaculty && faculty && (
          <div
            className="text-[#FFFFFF] mt-0.5 whitespace-nowrap"
            style={{
              fontSize: `${KOMA_OVERLAY_STYLE.facultySizePx}px`,
              fontWeight: KOMA_OVERLAY_STYLE.fontWeight,
              textShadow: '0 2px 10px rgba(0,0,0,0.88), 0 1px 2px rgba(0,0,0,0.95)',
            }}
          >
            {faculty}
          </div>
        )}
      </div>
    </>
  );
}

const KNOWN_KOMA_DOODLE_MAP: Record<string, number> = {
  れん: 34,
  はるか: 26,
  みお: 18,
  たいち: 4,
  けんた: 7,
  けんと: 7,
  だいき: 14,
  あおい: 22,
  りく: 2,
  ゆい: 30,
  さくら: 19,
  そうた: 8,
  ゆうな: 24,
  ひかり: 29,
  たくみ: 15,
};

/** Resolve a consistent doodle index and optional custom photo URL for a KomaTomo member name. */
export function resolveKomaMemberAvatar(
  rawName: string,
  myName: string,
  myDoodleIdx: number,
  myAvatarUrl?: string | null
): { baseName: string; doodleIdx: number; photoUrl: string | null } {
  const baseName = (rawName ?? '').split('（')[0].trim() || 'メンバー';
  const cleanMyName = (myName ?? '').trim();
  if (baseName === 'あなた' || (cleanMyName && baseName === cleanMyName)) {
    return { baseName, doodleIdx: myDoodleIdx, photoUrl: myAvatarUrl ?? null };
  }
  if (Object.prototype.hasOwnProperty.call(KNOWN_KOMA_DOODLE_MAP, baseName)) {
    return { baseName, doodleIdx: KNOWN_KOMA_DOODLE_MAP[baseName], photoUrl: null };
  }
  let hash = 0;
  for (let i = 0; i < baseName.length; i += 1) {
    hash = (hash * 31 + baseName.charCodeAt(i)) % 35;
  }
  return { baseName, doodleIdx: (hash + 35) % 35, photoUrl: null };
}
