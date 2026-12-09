'use client';

import {
  IS_DEMO_SEED_ENABLED,
  getInitialBoardDirectory,
  getInitialReleaseNotifications,
} from '@/data/seedCore';
import type {
  AppNotificationItem,
  BoardDirectoryItem,
  DmThread,
  FriendNote,
  NoticeItem,
  PostItem,
} from '@/types/komanavi';
import { createExternalStore, createFieldSetter, useStoreSnapshot } from './createExternalStore';

export interface CommunityFeedState extends Record<string, unknown> {
  boardDirectory: BoardDirectoryItem[];
  remoteNotices: NoticeItem[];
  posts: PostItem[];
  blockedAuthors: string[];
  notifications: AppNotificationItem[];
  myNote: string;
  myNoteRemaining: number;
  myNoteExpiresAt: string | null;
  friendNotes: FriendNote[];
  readNoteIds: string[];
  dmThreads: DmThread[];
  activeDmId: string | null;
  pendingBoardPostId: string | null;
  pendingGroupInviteId: string | null;
}

export const communityFeedStore = createExternalStore<CommunityFeedState>({
  boardDirectory: getInitialBoardDirectory(IS_DEMO_SEED_ENABLED),
  remoteNotices: [],
  posts: [],
  blockedAuthors: [],
  notifications: getInitialReleaseNotifications(),
  myNote: IS_DEMO_SEED_ENABLED ? '3限空きコマ' : '',
  myNoteRemaining: IS_DEMO_SEED_ENABLED ? 54 : 0,
  myNoteExpiresAt: null,
  friendNotes: [],
  readNoteIds: [],
  dmThreads: [],
  activeDmId: null,
  pendingBoardPostId: null,
  pendingGroupInviteId: null,
});

const communityFeedActions = {
  setBoardDirectory: createFieldSetter(communityFeedStore, 'boardDirectory'),
  setRemoteNotices: createFieldSetter(communityFeedStore, 'remoteNotices'),
  setPosts: createFieldSetter(communityFeedStore, 'posts'),
  setBlockedAuthors: createFieldSetter(communityFeedStore, 'blockedAuthors'),
  setNotifications: createFieldSetter(communityFeedStore, 'notifications'),
  setMyNote: createFieldSetter(communityFeedStore, 'myNote'),
  setMyNoteRemaining: createFieldSetter(communityFeedStore, 'myNoteRemaining'),
  setMyNoteExpiresAt: createFieldSetter(communityFeedStore, 'myNoteExpiresAt'),
  setFriendNotes: createFieldSetter(communityFeedStore, 'friendNotes'),
  setReadNoteIds: createFieldSetter(communityFeedStore, 'readNoteIds'),
  setDmThreads: createFieldSetter(communityFeedStore, 'dmThreads'),
  setActiveDmId: createFieldSetter(communityFeedStore, 'activeDmId'),
  setPendingBoardPostId: createFieldSetter(communityFeedStore, 'pendingBoardPostId'),
  setPendingGroupInviteId: createFieldSetter(communityFeedStore, 'pendingGroupInviteId'),
};

export function useCommunityFeedStore() {
  const state = useStoreSnapshot(communityFeedStore);
  return { ...state, ...communityFeedActions };
}
