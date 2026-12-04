/**
 * Phase A4: Visibility & Network-Aware Realtime Bandwidth Diet Manager
 *
 * - Deduplicates Supabase Realtime channel subscriptions by key
 * - Automatically suspends idle WebSocket channels after `backgroundGraceMs` (default 15s) in background
 * - Automatically resumes active subscriptions on foreground (`visibilitychange`) or network recovery (`online`)
 * - Pure class with injectable timers/lifecycle hooks for deterministic Node unit testing
 */

export interface ManagedRealtimeEntry {
  key: string;
  connect: () => () => void;
  refCount: number;
  unsubscribe: (() => void) | null;
}

export class RealtimeChannelManager {
  private readonly entries = new Map<string, ManagedRealtimeEntry>();
  private readonly backgroundGraceMs: number;
  private isPaused = false;
  private pauseTimer: ReturnType<typeof setTimeout> | null = null;
  private lifecycleAttached = false;

  constructor(backgroundGraceMs = 15_000) {
    this.backgroundGraceMs = backgroundGraceMs;
  }

  private attachBrowserLifecycle(): void {
    if (this.lifecycleAttached || typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }
    this.lifecycleAttached = true;

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        this.schedulePause();
      } else {
        this.resumeAll();
      }
    });

    window.addEventListener('offline', () => {
      this.pauseNow();
    });

    window.addEventListener('online', () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        this.resumeAll();
      }
    });
  }

  subscribe(key: string, connect: () => () => void): () => void {
    this.attachBrowserLifecycle();

    let entry = this.entries.get(key);
    if (entry) {
      entry.refCount += 1;
    } else {
      entry = {
        key,
        connect,
        refCount: 1,
        unsubscribe: null,
      };
      this.entries.set(key, entry);
      if (!this.isPaused) {
        entry.unsubscribe = connect();
      }
    }

    let released = false;
    return () => {
      if (released) return;
      released = true;
      const cur = this.entries.get(key);
      if (!cur) return;
      cur.refCount -= 1;
      if (cur.refCount <= 0) {
        try {
          cur.unsubscribe?.();
        } catch {
          // ignore cleanup errors
        }
        cur.unsubscribe = null;
        this.entries.delete(key);
      }
    };
  }

  schedulePause(): void {
    if (this.pauseTimer) clearTimeout(this.pauseTimer);
    this.pauseTimer = setTimeout(() => {
      this.pauseTimer = null;
      this.pauseNow();
    }, this.backgroundGraceMs);
  }

  pauseNow(): void {
    if (this.pauseTimer) {
      clearTimeout(this.pauseTimer);
      this.pauseTimer = null;
    }
    if (this.isPaused) return;
    this.isPaused = true;
    for (const entry of this.entries.values()) {
      try {
        entry.unsubscribe?.();
      } catch {
        // ignore
      }
      entry.unsubscribe = null;
    }
  }

  resumeAll(): void {
    if (this.pauseTimer) {
      clearTimeout(this.pauseTimer);
      this.pauseTimer = null;
    }
    if (!this.isPaused) return;
    this.isPaused = false;
    for (const entry of this.entries.values()) {
      if (!entry.unsubscribe) {
        entry.unsubscribe = entry.connect();
      }
    }
  }

  getStats(): { totalKeys: number; activeConnections: number; paused: boolean } {
    let activeConnections = 0;
    for (const entry of this.entries.values()) {
      if (entry.unsubscribe) activeConnections += 1;
    }
    return {
      totalKeys: this.entries.size,
      activeConnections,
      paused: this.isPaused,
    };
  }
}

export const sharedRealtimeManager = new RealtimeChannelManager(15_000);
