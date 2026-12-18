import type { KomaPhotoItem, KomaPurposeBadge, KomaSpecs } from '@/types/komanavi';

export interface UniversityRealtimeParams {
  universityId: string;
  myUserId: string;
  onBoardChanged?: () => void;
  onNoteChanged?: () => void;
  onKomaThreadChanged?: () => void;
}

export interface UpsertLiveKomaProfileInput {
  userId: string;
  universityId: string;
  nickname: string;
  faculty: string;
  yearNum: number;
  gender?: '男性' | '女性' | '非公開';
  showGender?: boolean;
  showFaculty: boolean;
  showGrade: boolean;
  purposeBadge: KomaPurposeBadge;
  konomiCards: string[];
  specs: KomaSpecs;
  photos: KomaPhotoItem[];
  freeSlots: string[];
  qa?: Array<{ q: string; a: string }>;
}

export interface BoardPostsCursorOptions {
  beforeCreatedAt?: string;
  boardId?: string;
  limit?: number;
}

