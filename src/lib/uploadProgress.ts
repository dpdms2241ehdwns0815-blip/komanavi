export type UploadProgressPhase = 'uploading' | 'done' | 'error';

export interface UploadProgressSnapshot {
  active: boolean;
  label: string;
  progress: number;
  activeCount: number;
  phase: UploadProgressPhase;
}

interface InternalTask {
  id: number;
  dedupeKey?: string;
  refs: number;
  label: string;
  progress: number;
  failed: boolean;
}

const listeners = new Set<() => void>();
const activeTasks = new Map<number, InternalTask>();
const keyedTaskIds = new Map<string, number>();

let nextTaskId = 1;
let trickleTimer: ReturnType<typeof setInterval> | null = null;
let settleTimer: ReturnType<typeof setTimeout> | null = null;
let currentSnapshot: UploadProgressSnapshot = {
  active: false,
  label: '',
  progress: 0,
  activeCount: 0,
  phase: 'uploading',
};

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function clearTrickle() {
  if (trickleTimer !== null) {
    clearInterval(trickleTimer);
    trickleTimer = null;
  }
}

function clearSettle() {
  if (settleTimer !== null) {
    clearTimeout(settleTimer);
    settleTimer = null;
  }
}

function ensureTrickle() {
  if (trickleTimer !== null || typeof window === 'undefined') return;
  trickleTimer = setInterval(() => {
    if (activeTasks.size === 0) {
      clearTrickle();
      return;
    }
    let changed = false;
    for (const task of activeTasks.values()) {
      if (task.progress < 90) {
        const step = task.progress < 35 ? 6 : task.progress < 65 ? 3.5 : 1.5;
        task.progress = Math.min(90, Math.round((task.progress + step) * 10) / 10);
        changed = true;
      }
    }
    if (changed) {
      recomputeSnapshot();
    }
  }, 280);
}

function recomputeSnapshot(settledPhase?: 'done' | 'error', lastLabel?: string) {
  if (activeTasks.size > 0) {
    clearSettle();
    const list = Array.from(activeTasks.values());
    const avg = Math.round(list.reduce((sum, t) => sum + t.progress, 0) / list.length);
    const label =
      list.length > 1
        ? `${list[list.length - 1]!.label}（${list.length}件）`
        : list[0]!.label;
    currentSnapshot = {
      active: true,
      label,
      progress: Math.max(8, Math.min(99, avg)),
      activeCount: list.length,
      phase: 'uploading',
    };
    emit();
    return;
  }

  clearTrickle();
  if (settledPhase) {
    currentSnapshot = {
      active: true,
      label: settledPhase === 'error' ? 'アップロードに失敗しました' : lastLabel || '登録完了',
      progress: 100,
      activeCount: 0,
      phase: settledPhase,
    };
    emit();
    clearSettle();
    settleTimer = setTimeout(() => {
      settleTimer = null;
      if (activeTasks.size === 0) {
        currentSnapshot = {
          active: false,
          label: '',
          progress: 0,
          activeCount: 0,
          phase: 'uploading',
        };
        emit();
      }
    }, settledPhase === 'error' ? 750 : 420);
    return;
  }

  currentSnapshot = {
    active: false,
    label: '',
    progress: 0,
    activeCount: 0,
    phase: 'uploading',
  };
  emit();
}

export interface UploadTaskHandle {
  update: (pct: number, nextLabel?: string) => void;
  done: (doneLabel?: string) => void;
  fail: () => void;
  /** Silently removes this task ref without flashing an error banner (e.g. before fallback upload). */
  cancel: () => void;
}

export function startUploadTask(
  label = '画像をアップロード中...',
  initialPct = 10,
  options?: { dedupeKey?: string }
): UploadTaskHandle {
  const dedupeKey = options?.dedupeKey;
  const clamped = Math.max(5, Math.min(95, Number.isFinite(initialPct) ? initialPct : 10));

  let id: number;
  const existingId = dedupeKey ? keyedTaskIds.get(dedupeKey) : undefined;
  const existing = existingId !== undefined ? activeTasks.get(existingId) : undefined;
  if (existing && existingId !== undefined) {
    id = existingId;
    existing.refs += 1;
    existing.label = label;
    existing.progress = Math.max(existing.progress, clamped);
  } else {
    id = nextTaskId++;
    activeTasks.set(id, { id, dedupeKey, refs: 1, label, progress: clamped, failed: false });
    if (dedupeKey) keyedTaskIds.set(dedupeKey, id);
  }
  ensureTrickle();
  recomputeSnapshot();

  let finished = false;
  const finish = (isError: boolean, doneLabel?: string) => {
    if (finished) return;
    finished = true;
    const task = activeTasks.get(id);
    if (!task) return;
    if (isError) task.failed = true;
    task.refs -= 1;
    if (task.refs > 0) {
      if (!isError) {
        task.progress = Math.max(task.progress, 80);
      }
      recomputeSnapshot();
      return;
    }
    const finalError = task.failed || isError;
    activeTasks.delete(id);
    if (task.dedupeKey && keyedTaskIds.get(task.dedupeKey) === id) {
      keyedTaskIds.delete(task.dedupeKey);
    }
    recomputeSnapshot(finalError ? 'error' : 'done', doneLabel ?? '登録しました');
  };

  return {
    update(pct: number, nextLabel?: string) {
      if (finished) return;
      const task = activeTasks.get(id);
      if (!task) return;
      if (Number.isFinite(pct)) {
        task.progress = Math.max(task.progress, Math.min(98, Math.round(pct)));
      }
      if (nextLabel) task.label = nextLabel;
      recomputeSnapshot();
    },
    done(doneLabel?: string) {
      finish(false, doneLabel);
    },
    fail() {
      finish(true);
    },
    cancel() {
      if (finished) return;
      finished = true;
      const task = activeTasks.get(id);
      if (!task) return;
      task.refs -= 1;
      if (task.refs > 0) {
        recomputeSnapshot();
        return;
      }
      activeTasks.delete(id);
      if (task.dedupeKey && keyedTaskIds.get(task.dedupeKey) === id) {
        keyedTaskIds.delete(task.dedupeKey);
      }
      recomputeSnapshot();
    },
  };
}

export function subscribeUploadProgress(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getUploadProgressSnapshot(): UploadProgressSnapshot {
  return currentSnapshot;
}

export function resolveUploadTaskLabel(purpose: 'avatar' | 'board' | 'chat' | 'course_note' | string): string {
  if (purpose === 'avatar') return 'プロフィール写真を登録中...';
  if (purpose === 'chat') return '写真を送信中...';
  if (purpose === 'board') return '画像をアップロード中...';
  if (purpose === 'course_note') return '画像をアップロード中...';
  return '画像をアップロード中...';
}
