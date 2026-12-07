'use client';

import type React from 'react';
import { useEffect, useRef } from 'react';
import { IS_DEMO_SEED_ENABLED } from '@/data/seed';
import { QA_PULSE_BOARD_POSTS, QA_PULSE_FRIEND_NOTES } from '@/lib/qaLiveSimulation';
import type { CampusMapData, FriendNote, KomaProfile, PostItem } from '@/types/komanavi';

interface UseQaAmbientSimulationOptions {
  onboarded: boolean;
  sessionUserId: string | null;
  tutorialLiveActive: boolean;
  allowDemo?: boolean;
  setFriendNotes: React.Dispatch<React.SetStateAction<FriendNote[]>>;
  setCampusData: React.Dispatch<React.SetStateAction<Record<string, CampusMapData>>>;
  setPosts: React.Dispatch<React.SetStateAction<PostItem[]>>;
  setKomaProfiles: React.Dispatch<React.SetStateAction<KomaProfile[]>>;
}

/** Runs ambient QA/demo activity simulation when unauthenticated with demo seeds or master access enabled. */
export function useQaAmbientSimulation({
  onboarded,
  sessionUserId,
  tutorialLiveActive,
  allowDemo = IS_DEMO_SEED_ENABLED,
  setFriendNotes,
  setCampusData,
  setPosts,
  setKomaProfiles,
}: UseQaAmbientSimulationOptions): void {
  const qaPulseTickRef = useRef(0);

  useEffect(() => {
    if (!allowDemo || sessionUserId || !onboarded || tutorialLiveActive) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const step = qaPulseTickRef.current;
      qaPulseTickRef.current = step + 1;

      if (step % 4 === 0) {
        const noteDef = QA_PULSE_FRIEND_NOTES[(step / 4) % QA_PULSE_FRIEND_NOTES.length];
        const nextText = noteDef.texts[Math.floor(step / 4) % noteDef.texts.length];
        setFriendNotes((prev) =>
          prev.map((n) =>
            n.threadId === noteDef.threadId ? { ...n, text: nextText, remaining: 58, unread: true } : n
          )
        );
      } else if (step % 4 === 1) {
        setCampusData((prev) => {
          const next: Record<string, CampusMapData> = {};
          const sign = step % 8 === 1 ? 1 : -1;
          for (const [k, val] of Object.entries(prev)) {
            next[k] = {
              ...val,
              pins: (val.pins ?? []).map((pin, idx) => ({
                ...pin,
                lat: pin.lat + sign * (idx % 2 === 0 ? 0.00022 : -0.00018),
                lng: pin.lng + sign * (idx % 2 === 0 ? -0.00019 : 0.00021),
              })),
            };
          }
          return next;
        });
      } else if (step % 4 === 2) {
        const templateIdx = Math.floor(step / 4) % QA_PULSE_BOARD_POSTS.length;
        const tpl = QA_PULSE_BOARD_POSTS[templateIdx];
        const pulseId = `qa_pulse_post_${templateIdx}`;
        setPosts((prev) => {
          if (prev.some((p) => p.id === pulseId)) {
            return prev.map((p, i) => (i === 0 ? { ...p, likes: p.likes + 1 } : p));
          }
          return [
            {
              ...tpl,
              id: pulseId,
              time: 'たった今',
              createdMinutesAgo: 0,
              liked: false,
              reports: 0,
              reportedByMe: false,
              blinded: false,
              hidden: false,
            },
            ...prev,
          ];
        });
      } else {
        setKomaProfiles((prev) =>
          prev.map((p, idx) =>
            idx === step % Math.max(1, prev.length)
              ? { ...p, footprintAt: 'たった今', receivedLike: p.receivedLike ?? 'normal' }
              : p
          )
        );
      }
    }, 35_000);
    return () => window.clearInterval(timer);
  }, [allowDemo, onboarded, sessionUserId, tutorialLiveActive, setFriendNotes, setCampusData, setPosts, setKomaProfiles]);
}
