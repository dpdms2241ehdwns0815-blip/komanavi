'use client';

import { useState } from 'react';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import type {
  KomaPhotoItem,
  KomaProfile,
  KomaPurposeBadge,
  KomaSpecs,
  KomaThread,
} from '@/types/komanavi';

const DEFAULT_KONOMI_CARDS = [
  'カフェ巡り・珈琲',
  '写真・フィルムカメラ',
  '街歩き・路地裏散歩',
];

const DEFAULT_KOMA_SPECS: KomaSpecs = {
  height: '非公開',
  birthplace: '',
  bloodType: '非公開',
  mbti: '未設定',
  alcohol: '非公開',
  smoking: '非公開',
  holiday: '',
  replyPace: 'マイペース',
  meetPref: '',
  bio: '',
};

/**
 * Holds KomaTomo profile, specs, photos, threads, and daily like quota state
 * cleanly isolated from `src/app/page.tsx`.
 */
export function useKomaProfileState() {
  const [komaProfiles, setKomaProfiles] = useState<KomaProfile[]>([]);
  const [komaThreads, setKomaThreads] = useState<KomaThread[]>([]);
  const [komaPurposeBadge, setKomaPurposeBadge] = useState<KomaPurposeBadge>('友だち探し');
  const [myPrivateCustomCards, setMyPrivateCustomCards] = useState<string[]>([]);
  const [dailyLikesUsed, setDailyLikesUsed] = useState(0);
  const [komaGenderSelf, setKomaGenderSelf] = useState<'男性' | '女性' | '非公開'>('非公開');
  const [komaShowGender, setKomaShowGender] = useState(true);
  const [komaShowFaculty, setKomaShowFaculty] = useState(true);
  const [komaShowGrade, setKomaShowGrade] = useState(true);
  const [myKonomiCards, setMyKonomiCards] = useState<string[]>(IS_DEMO_SEED_ENABLED ? DEFAULT_KONOMI_CARDS : []);
  const [mySpecs, setMySpecs] = useState<KomaSpecs>(DEFAULT_KOMA_SPECS);
  const [myPhotos, setMyPhotos] = useState<KomaPhotoItem[]>([]);
  const [myQaAnswers, setMyQaAnswers] = useState<Array<{ q: string; a: string }>>([]);

  return {
    komaProfiles,
    setKomaProfiles,
    komaThreads,
    setKomaThreads,
    komaPurposeBadge,
    setKomaPurposeBadge,
    myPrivateCustomCards,
    setMyPrivateCustomCards,
    dailyLikesUsed,
    setDailyLikesUsed,
    komaGenderSelf,
    setKomaGenderSelf,
    komaShowGender,
    setKomaShowGender,
    komaShowFaculty,
    setKomaShowFaculty,
    komaShowGrade,
    setKomaShowGrade,
    myKonomiCards,
    setMyKonomiCards,
    mySpecs,
    setMySpecs,
    myPhotos,
    setMyPhotos,
    myQaAnswers,
    setMyQaAnswers,
  };
}
