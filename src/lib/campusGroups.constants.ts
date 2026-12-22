// Campus group domain types and static constants.

export const BLOCKED_GROUP_PATTERNS: Array<{ re: RegExp; message: string }> = [
  {
    re: /(パパ活|ママ活|援助交際|援交|ワンナイト|セフレ|裏垢|大人あり|プチあり|ホテル直行|彼氏募集|彼女募集|恋人募集|恋愛目的|婚活|デート相手)/i,
    message: '恋愛・出会い・不適切な交際を目的とする募集は作成できません（学習・交流目的のみ可）。',
  },
  {
    re: /(マルチ商法|ネットワークビジネス|投資勧誘|副業案件|必ず儲かる|日給\d+万|口座買取|闇バイト|飛ばし携帯)/i,
    message: '勧誘・副業・金融トラブルの恐れがある表現が含まれているため作成できません。',
  },
  {
    re: /(line\s*(id|交換)|インスタ\s*dm|カカオ|telegram|テレグラム|0[789]0-?\d{4}-?\d{4})/i,
    message: '外部連絡先（LINE ID・電話番号等）の記載は安全のためブロックされています。',
  },
];

export type CampusGroupCategory =
  | '勉強・試験'
  | '就活・ゼミ'
  | 'ごはん・カフェ'
  | '交流'
  | 'スポーツ・運動'
  | '留学・語学'
  | 'プログラミング・制作'
  | 'ゲーム・エンタメ'
  | '音楽・アート'
  | '趣味・サークル'
  | '空きコマ';

export type CampusGroupGenderPolicy = 'mixed_3plus' | 'same_gender';

export type CampusOpenChatMsgType =
  | 'text'
  | 'system'
  | 'bot_welcome'
  | 'schedule_card'
  | 'lightning_card'
  | 'poll_card'
  | 'notice_card';

export interface CampusOpenChatMessage {
  id: string;
  senderId?: string;
  senderName: string;
  senderMeta: string;
  senderDoodleIdx?: number;
  senderAvatarUrl?: string | null;
  text: string;
  time: string;
  createdAtIso?: string;
  isMe?: boolean;
  msgType?: CampusOpenChatMsgType;
  sysKind?:
    | 'join'
    | 'leave'
    | 'create'
    | 'invite'
    | 'rename'
    | 'role'
    | 'kick'
    | 'approve'
    | 'safety'
    | 'cover'
    | 'notice'
    | 'schedule'
    | 'poll';
  actorName?: string;
  deliveryStatus?: 'sending' | 'sent' | 'failed';
  refId?: string;
  actionLabel?: string;
  reactions?: Record<string, number>;
  myReaction?: string;
  replyToId?: string;
  replyPreview?: string;
  mediaType?: 'text' | 'image' | 'video' | 'audio' | 'file' | 'voice';
  mediaUrl?: string;
  mediaUrls?: string[];
  mediaWidth?: number;
  mediaHeight?: number;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  voiceDurationSec?: number;
}

export type ClubMemberRole = 'manager' | 'sub_manager' | 'member';

export interface ClubMemberProfile {
  id: string;
  name: string;
  doodleIdx?: number;
  avatarUrl?: string | null;
  campusMeta: string;
  intro?: string;
  preferredTime?: string;
  role: ClubMemberRole;
  verifiedLabel?: string;
  attributeSummary?: string; // Visible to manager/sub-manager only
  joinedAt: string;
}

export interface ClubJoinRequest {
  id: string;
  userId?: string;
  name: string;
  doodleIdx?: number;
  avatarUrl?: string | null;
  campusMeta: string;
  intro: string;
  preferredTime: string;
  greetingPrompt?: string;
  greetingAnswer?: string;
  attributeSummary?: string;
  requestedAt: string;
}

export interface ClubMeetupSchedule {
  id: string;
  title: string;
  dateMonth: string;
  dateDay: string;
  dateWeekday: string;
  timeLabel: string;
  location: string;
  maxParticipants: number;
  participants: string[];
  creatorName: string;
  kind: 'schedule' | 'lightning';
  status: 'open' | 'ended';
  createdAt: string;
}

export interface ClubBoardComment {
  id: string;
  authorName: string;
  authorMeta: string;
  body: string;
  timeLabel: string;
}

export interface ClubBoardPost {
  id: string;
  category: '自由掲示板' | '参加あいさつ';
  authorName: string;
  authorMeta: string;
  timeLabel: string;
  questionPrompt?: string;
  body: string;
  likes: number;
  likedByMe?: boolean;
  views: number;
  comments: ClubBoardComment[];
}

export interface ClubPollOption {
  id: string;
  label: string;
  voters: string[];
}

export interface ClubPoll {
  id: string;
  question: string;
  creatorName: string;
  options: ClubPollOption[];
  closed?: boolean;
  createdAt: string;
}

export type CircleBadgeTone = 'blue' | 'yellow' | 'green' | 'pink' | 'purple' | 'amber' | 'neutral';

export interface CircleBadgeConfig {
  label: string;
  tone: CircleBadgeTone;
}

export const CIRCLE_BADGE_OPTIONS: Array<{ tone: CircleBadgeTone; label: string; sample: string; cls: string }> = [
  { tone: 'blue', label: 'ブルー', sample: '大学公認', cls: 'crayon-blue-badge' },
  { tone: 'purple', label: 'スレート', sample: 'ゼミ・研究', cls: 'crayon-purple-badge' },
  { tone: 'neutral', label: 'グレー', sample: 'サークル', cls: 'crayon-neutral-badge' },
];

export interface ClubExtrasData {
  isPersistentClub?: boolean;
  recruitmentRadiusKm?: number;
  establishedLabel?: string;
  targetConditionLabel?: string;
  joinApprovalRequired?: boolean;
  recruitmentClosed?: boolean;
  circleBadge?: CircleBadgeConfig | null;
  interestCount?: number;
  interestedByMe?: boolean;
  aiSummaryHeadline?: string;
  aiSummaryBody?: string;
  hostIntro?: string;
  pinnedAnnouncement?: string | null;
  pinnedMessageId?: string | null;
  members?: ClubMemberProfile[];
  pendingRequests?: ClubJoinRequest[];
  schedules?: ClubMeetupSchedule[];
  boardPosts?: ClubBoardPost[];
  polls?: ClubPoll[];
  extraMessages?: CampusOpenChatMessage[];
  removedMemberNames?: string[];
  joinedOverride?: boolean;
  myClubProfile?: {
    nickname: string;
    intro: string;
    preferredTime: string;
  };
  titleOverride?: string;
  descriptionOverride?: string;
  campusSpotOverride?: string;
  maxMembersOverride?: number;
  isUnlimitedOverride?: boolean;
  coverImageUrlOverride?: string;
  archivedOverride?: boolean;
  deletedOverride?: boolean;
}

export interface CampusGroupRoom {
  id: string;
  universityName: string;
  category: CampusGroupCategory;
  title: string;
  description: string;
  campusSpot: string;
  scheduleLabel: string;
  genderPolicy: CampusGroupGenderPolicy;
  sameGenderEligible?: boolean;
  hostGender?: string;
  hostFaculty?: string;
  hostYear?: string;
  campus?: string;
  purposeCategory?: string;
  recentJoins24h?: number;
  recentMessages24h?: number;
  lastActivityAt?: string;
  deleted?: boolean;
  minMembers: number;
  maxMembers: number; // 0 represents unlimited capacity when isUnlimited === true
  isUnlimited?: boolean;
  coverImageUrl?: string | null;
  memberNames: string[];
  /** True when memberNames came from the server's active membership table and is authoritative. */
  hasAuthoritativeMembership?: boolean;
  hostName: string;
  hostUserId?: string;
  hostDoodleIdx?: number;
  hostAvatarUrl?: string | null;
  hostTrustTemp: number; // Activity score (1-100, non-dating campus participation metric)
  joined: boolean;
  isHost?: boolean;
  autoArchiveHours: number;
  autoArchiveAt?: string;
  safetyCheckedIn?: boolean;
  ratedByMe?: boolean;
  archived?: boolean;
  reportCount?: number;
  isBlinded?: boolean;
  messages: CampusOpenChatMessage[];
  createdAt: string;
  // Persistent Karrot-style Moim extensions
  isPersistentClub?: boolean;
  establishedLabel?: string;
  targetConditionLabel?: string;
  joinApprovalRequired?: boolean;
  recruitmentClosed?: boolean;
  circleBadge?: CircleBadgeConfig | null;
  interestCount?: number;
  interestedByMe?: boolean;
  aiSummaryHeadline?: string;
  aiSummaryBody?: string;
  hostIntro?: string;
  pinnedAnnouncement?: string | null;
  pinnedMessageId?: string | null;
  members?: ClubMemberProfile[];
  pendingRequests?: ClubJoinRequest[];
  schedules?: ClubMeetupSchedule[];
  boardPosts?: ClubBoardPost[];
  polls?: ClubPoll[];
  myClubProfile?: {
    nickname: string;
    intro: string;
    preferredTime: string;
  };
}

export interface CreateCampusGroupInput {
  title: string;
  description: string;
  category: CampusGroupCategory;
  campusSpot: string;
  scheduleLabel: string;
  genderPolicy: CampusGroupGenderPolicy;
  maxMembers: number;
  isUnlimited?: boolean;
  coverImageUrl?: string | null;
}

export const CAMPUS_GROUP_CATEGORIES: CampusGroupCategory[] = [
  '勉強・試験',
  '就活・ゼミ',
  'ごはん・カフェ',
  '交流',
  'スポーツ・運動',
  '留学・語学',
  'プログラミング・制作',
  'ゲーム・エンタメ',
  '音楽・アート',
  '趣味・サークル',
  '空きコマ',
];

export const MIN_CAMPUS_GROUP_MEMBERS = 3;
export const MIN_MIXED_GENDER_GROUP_MEMBERS = MIN_CAMPUS_GROUP_MEMBERS;

export type MannerFeedbackId = 'punctual' | 'friendly' | 'focused' | 'noshow';

export const MANNER_FEEDBACK_OPTIONS: Array<{
  id: MannerFeedbackId;
  label: string;
  delta: number;
  positive: boolean;
}> = [
  { id: 'punctual', label: '時間厳守だった', delta: 3, positive: true },
  { id: 'friendly', label: '話しやすかった', delta: 3, positive: true },
  { id: 'focused', label: '勉強・作業に集中できた', delta: 4, positive: true },
  { id: 'noshow', label: '無断欠席・不適切な言動', delta: -15, positive: false },
];

export const MIN_HOST_MANNER_TEMP = 35;

export interface RankedCampusGroup {
  group: CampusGroupRoom;
  matchedFreeSlots: string[];
  matchedTags: string[];
  score: number;
}

export const DEMO_CAMPUS_GROUP_IDS = new Set([
  'cg_study_lib',
  'cg_career_es',
  'cg_lunch_cafe',
  'cg_hobby_photo',
  'cg_free_boardgame',
  'cg_run_sports',
  'cg_lang_exchange',
  'cg_dev_create',
  'cg_campus_exchange',
]);

