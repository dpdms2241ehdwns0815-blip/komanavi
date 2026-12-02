'use client';

import { useEffect, useState } from 'react';

export type OfflineMutationType =
  | 'delete_post'
  | 'delete_comment'
  | 'delete_course_review'
  | 'update_course'
  | 'toggle_post_like';

export interface OfflineMutationItem {
  id: string;
  type: OfflineMutationType;
  payload: Record<string, unknown>;
  createdAt: string;
  retryCount: number;
}

const QUEUE_KEY_PREFIX = 'komanavi_offline_queue_v1_';

function queueKey(userId?: string | null): string {
  const scope = (userId || 'local-student').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return `${QUEUE_KEY_PREFIX}${scope}`;
}

export function loadOfflineMutations(userId?: string | null): OfflineMutationItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(queueKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as OfflineMutationItem[]) : [];
  } catch {
    return [];
  }
}

function saveOfflineMutations(userId: string | null | undefined, list: OfflineMutationItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (list.length === 0) {
      window.localStorage.removeItem(queueKey(userId));
    } else {
      window.localStorage.setItem(queueKey(userId), JSON.stringify(list.slice(0, 60)));
    }
    window.dispatchEvent(new CustomEvent('komanavi-offline-queue-change'));
  } catch {
    // Ignore quota errors
  }
}

export function enqueueOfflineMutation(
  userId: string | null | undefined,
  type: OfflineMutationType,
  payload: Record<string, unknown>
): OfflineMutationItem {
  const list = loadOfflineMutations(userId);
  const item: OfflineMutationItem = {
    id: `om_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type,
    payload,
    createdAt: new Date().toISOString(),
    retryCount: 0,
  };
  saveOfflineMutations(userId, [...list, item]);
  return item;
}

export function clearOfflineMutationQueue(userId?: string | null): void {
  saveOfflineMutations(userId, []);
}

export async function flushOfflineMutations(
  userId: string | null | undefined,
  executor: (item: OfflineMutationItem) => Promise<boolean>
): Promise<{ flushed: number; remaining: number }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { flushed: 0, remaining: loadOfflineMutations(userId).length };
  }
  const items = loadOfflineMutations(userId);
  if (items.length === 0) return { flushed: 0, remaining: 0 };

  const kept: OfflineMutationItem[] = [];
  let flushed = 0;

  for (const item of items) {
    try {
      const ok = await executor(item);
      if (ok) {
        flushed += 1;
      } else if (item.retryCount < 5) {
        kept.push({ ...item, retryCount: item.retryCount + 1 });
      }
    } catch {
      if (item.retryCount < 5) {
        kept.push({ ...item, retryCount: item.retryCount + 1 });
      }
    }
  }

  saveOfflineMutations(userId, kept);
  return { flushed, remaining: kept.length };
}

export function usePendingOfflineSyncCount(userId?: string | null): number {
  const [count, setCount] = useState<number>(() => loadOfflineMutations(userId).length);

  useEffect(() => {
    const sync = () => setCount(loadOfflineMutations(userId).length);
    sync();
    window.addEventListener('komanavi-offline-queue-change', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('komanavi-offline-queue-change', sync);
      window.removeEventListener('storage', sync);
    };
  }, [userId]);

  return count;
}
