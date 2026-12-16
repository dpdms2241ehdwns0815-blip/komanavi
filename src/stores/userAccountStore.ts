'use client';

import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import {
  DEFAULT_CAMPUS_CONVENIENCE_PUSH_PREFS,
  type CampusConveniencePushPrefs,
  type UniversityName,
} from '@/types/komanavi';
import {
  DEFAULT_CAFETERIA_USER_PREFS,
  type CafeteriaUserPrefs,
} from '@/lib/cafeteriaPayload';
import { createExternalStore, createFieldSetter, useStoreSnapshot } from './createExternalStore';

export interface UserAccountState extends Record<string, unknown> {
  uni: UniversityName;
  email: string;
  doodleIdx: number;
  customPhotoUrl: string | null;
  nickname: string;
  faculty: string;
  year: string;
  permPush: boolean;
  permLocation: boolean;
  permStorage: boolean;
  permClipboard: boolean;
  permCamera: boolean;
  permMicrophone: boolean;
  permCalendar: boolean;
  firstPeriodReminder: boolean;
  academicNoticePush: boolean;
  conveniencePushPrefs: CampusConveniencePushPrefs;
  cafeteriaPrefs: CafeteriaUserPrefs;
  officialAccountVerified: boolean;
  userStrikes: number;
  exp: number;
  peerDriftPts: number;
  lastRankDelta: 'promoted' | 'demoted' | 'steady';
  purchasedLikes: number;
  welcomePackPurchased: boolean;
  isAdminUser: boolean;
}

export const userAccountStore = createExternalStore<UserAccountState>({
  uni: '立命館大学',
  email: '',
  doodleIdx: 0,
  customPhotoUrl: null,
  nickname: '',
  faculty: '',
  year: '',
  permPush: false,
  permLocation: false,
  permStorage: false,
  permClipboard: false,
  permCamera: false,
  permMicrophone: false,
  permCalendar: false,
  firstPeriodReminder: true,
  academicNoticePush: true,
  conveniencePushPrefs: { ...DEFAULT_CAMPUS_CONVENIENCE_PUSH_PREFS },
  cafeteriaPrefs: { ...DEFAULT_CAFETERIA_USER_PREFS },
  officialAccountVerified: false,
  userStrikes: 0,
  exp: IS_DEMO_SEED_ENABLED ? 650 : 0,
  peerDriftPts: 0,
  lastRankDelta: 'steady',
  purchasedLikes: 0,
  welcomePackPurchased: false,
  isAdminUser: false,
});

const userAccountActions = {
  setUni: createFieldSetter(userAccountStore, 'uni'),
  setEmail: createFieldSetter(userAccountStore, 'email'),
  setDoodleIdx: createFieldSetter(userAccountStore, 'doodleIdx'),
  setCustomPhotoUrl: createFieldSetter(userAccountStore, 'customPhotoUrl'),
  setNickname: createFieldSetter(userAccountStore, 'nickname'),
  setFaculty: createFieldSetter(userAccountStore, 'faculty'),
  setYear: createFieldSetter(userAccountStore, 'year'),
  setPermPush: createFieldSetter(userAccountStore, 'permPush'),
  setPermLocation: createFieldSetter(userAccountStore, 'permLocation'),
  setPermStorage: createFieldSetter(userAccountStore, 'permStorage'),
  setPermClipboard: createFieldSetter(userAccountStore, 'permClipboard'),
  setPermCamera: createFieldSetter(userAccountStore, 'permCamera'),
  setPermMicrophone: createFieldSetter(userAccountStore, 'permMicrophone'),
  setPermCalendar: createFieldSetter(userAccountStore, 'permCalendar'),
  setFirstPeriodReminder: createFieldSetter(userAccountStore, 'firstPeriodReminder'),
  setAcademicNoticePush: createFieldSetter(userAccountStore, 'academicNoticePush'),
  setConveniencePushPrefs: createFieldSetter(userAccountStore, 'conveniencePushPrefs'),
  setCafeteriaPrefs: createFieldSetter(userAccountStore, 'cafeteriaPrefs'),
  setOfficialAccountVerified: createFieldSetter(userAccountStore, 'officialAccountVerified'),
  setUserStrikes: createFieldSetter(userAccountStore, 'userStrikes'),
  setExp: createFieldSetter(userAccountStore, 'exp'),
  setPeerDriftPts: createFieldSetter(userAccountStore, 'peerDriftPts'),
  setLastRankDelta: createFieldSetter(userAccountStore, 'lastRankDelta'),
  setPurchasedLikes: createFieldSetter(userAccountStore, 'purchasedLikes'),
  setWelcomePackPurchased: createFieldSetter(userAccountStore, 'welcomePackPurchased'),
  setIsAdminUser: createFieldSetter(userAccountStore, 'isAdminUser'),
};

export function useUserAccountStore() {
  const state = useStoreSnapshot(userAccountStore);
  return { ...state, ...userAccountActions };
}
