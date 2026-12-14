import type { SameUniversityPublicProfile } from '@/lib/komanaviService';
import type { DmThread, FriendNote, KomaProfile, KomaThread } from '@/types/komanavi';

export interface ChatInviteCandidate {
  id: string;
  name: string;
  sub: string;
  doodleIdx: number;
  avatarUrl?: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RESERVED_SELF_IDS = new Set(['', 'self', 'me', 'system']);

export function buildChatInviteCandidates(params: {
  userId?: string | null;
  myName?: string | null;
  blockedAuthors?: string[];
  komaProfiles?: KomaProfile[];
  komaThreads?: KomaThread[];
  remoteCampusProfiles?: SameUniversityPublicProfile[];
  dmThreads?: DmThread[];
  friendNotes?: FriendNote[];
}): ChatInviteCandidate[] {
  const blockedSet = new Set(params.blockedAuthors ?? []);
  const cleanMyName = (params.myName ?? '').trim();
  const byId = new Map<string, ChatInviteCandidate>();
  const idByNameKey = new Map<string, string>();

  const pushCandidate = (candidate: ChatInviteCandidate) => {
    const id = candidate.id.trim();
    const name = candidate.name.trim();
    if (!id || !name) return;
    if (RESERVED_SELF_IDS.has(id) || id === params.userId) return;
    if (cleanMyName && name === cleanMyName && id !== idByNameKey.get(name.toLowerCase())) return;
    if (blockedSet.has(id) || blockedSet.has(name)) return;

    const cleanSub = candidate.sub.trim() || 'キャンパスメンバー';
    const nameKey = name.toLowerCase();
    const existingById = byId.get(id);
    if (existingById) {
      byId.set(id, {
        ...existingById,
        sub: existingById.sub === 'キャンパスメンバー' && cleanSub !== 'キャンパスメンバー' ? cleanSub : existingById.sub,
        avatarUrl: existingById.avatarUrl ?? candidate.avatarUrl,
      });
      return;
    }

    const mappedId = idByNameKey.get(nameKey);
    if (mappedId) {
      const existingByName = byId.get(mappedId);
      if (existingByName) {
        // Prefer real Supabase UUID IDs so remote group invitations resolve real accounts.
        if (UUID_RE.test(id) && !UUID_RE.test(mappedId)) {
          byId.delete(mappedId);
          byId.set(id, {
            id,
            name,
            sub: cleanSub !== 'キャンパスメンバー' ? cleanSub : existingByName.sub,
            doodleIdx: candidate.doodleIdx,
            avatarUrl: candidate.avatarUrl ?? existingByName.avatarUrl,
          });
          idByNameKey.set(nameKey, id);
        } else {
          byId.set(mappedId, {
            ...existingByName,
            avatarUrl: existingByName.avatarUrl ?? candidate.avatarUrl,
          });
        }
        return;
      }
    }

    const entry: ChatInviteCandidate = {
      id,
      name,
      sub: cleanSub,
      doodleIdx: Number.isFinite(candidate.doodleIdx) ? candidate.doodleIdx : 0,
      ...(candidate.avatarUrl !== undefined ? { avatarUrl: candidate.avatarUrl } : {}),
    };
    byId.set(id, entry);
    idByNameKey.set(nameKey, id);
  };

  for (const prof of params.remoteCampusProfiles ?? []) {
    pushCandidate({
      id: prof.id,
      name: prof.nickname || 'キャンパスメンバー',
      sub: [prof.faculty, prof.grade].filter(Boolean).join(' · ') || 'キャンパスメンバー',
      doodleIdx: typeof prof.doodle_no === 'number' ? prof.doodle_no : 0,
      avatarUrl: prof.custom_photo_key ?? null,
    });
  }

  for (const prof of params.komaProfiles ?? []) {
    pushCandidate({
      id: prof.id,
      name: prof.name,
      sub: prof.sub || 'キャンパスメンバー',
      doodleIdx: prof.doodleIdx,
      avatarUrl: prof.avatarUrl,
    });
  }

  for (const kth of params.komaThreads ?? []) {
    pushCandidate({
      id: kth.profileId || kth.id,
      name: kth.name,
      sub: kth.sub || 'コマトモ',
      doodleIdx: kth.doodleIdx,
      avatarUrl: kth.avatarUrl,
    });
  }

  for (const th of params.dmThreads ?? []) {
    if (th.category === '公式・通知') continue;
    if (th.category === '友だち') {
      const peerMember = th.members?.find(
        (m) => m.id !== params.userId && !RESERVED_SELF_IDS.has(m.id) && (!cleanMyName || m.name !== cleanMyName)
      );
      const peerId = th.profileId || peerMember?.id || th.id;
      pushCandidate({
        id: peerId,
        name: peerMember?.name ?? th.name,
        sub: peerMember?.sub ?? th.sub ?? '友だち',
        doodleIdx: peerMember?.doodleIdx ?? th.doodleIdx,
        avatarUrl: peerMember?.avatarUrl ?? th.avatarUrl,
      });
      continue;
    }

    for (const member of th.members ?? []) {
      if (cleanMyName && member.name === cleanMyName) continue;
      pushCandidate({
        id: member.id,
        name: member.name,
        sub: member.sub || th.name || 'サークルメンバー',
        doodleIdx: member.doodleIdx,
        avatarUrl: member.avatarUrl,
      });
    }
  }

  for (const note of params.friendNotes ?? []) {
    if (note.id.startsWith('official_') || note.id.startsWith('notice_')) continue;
    pushCandidate({
      id: note.threadId || note.id,
      name: note.name,
      sub: note.text || '友だち',
      doodleIdx: note.doodleIdx,
    });
  }

  return Array.from(byId.values());
}
