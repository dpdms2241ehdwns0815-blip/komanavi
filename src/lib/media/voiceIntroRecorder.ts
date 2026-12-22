import { logSafeError } from '@/lib/safeLogger';
import { Capacitor, registerPlugin } from '@capacitor/core';

export const VOICE_INTRO_LIMIT_SECONDS = 15;

export type VoiceIntroState = {
  phase: 'idle' | 'requesting' | 'recording' | 'stopping';
  elapsedSeconds: number;
};

export type VoiceIntroError = 'unsupported' | 'microphone' | 'recording' | 'empty';

interface RecordingSession {
  nativeId?: string;
  nativeStarted?: boolean;
  stream?: MediaStream;
  recorder?: MediaRecorder;
  chunks: Blob[];
  startedAt: number;
  stoppedAt?: number;
  timeout?: ReturnType<typeof setTimeout>;
  tick?: ReturnType<typeof setInterval>;
}

const NativeVoiceIntroRecorder = registerPlugin<{
  start(options: { id: string }): Promise<void>;
  stop(options: { id: string }): Promise<{ base64: string }>;
  cancel(options: { id: string }): Promise<void>;
}>('VoiceIntroRecorder');
let nextNativeRecordingId = 0;

async function requestMicrophone() {
  if (typeof MediaRecorder === 'undefined' || !globalThis.navigator?.mediaDevices?.getUserMedia) {
    throw new DOMException('Audio recording is unavailable', 'NotSupportedError');
  }
  return navigator.mediaDevices.getUserMedia({ audio: true });
}

function createWebRecorder(stream: MediaStream) {
  const mimeType = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus']
    .find((type) => MediaRecorder.isTypeSupported?.(type));
  return new MediaRecorder(stream, { audioBitsPerSecond: 64000, ...(mimeType ? { mimeType } : {}) });
}

export function createVoiceIntroRecorder(
  callbacks: {
    onState: (state: VoiceIntroState) => void;
    onClip: (blob: Blob, duration: number) => void;
    onError: (error: VoiceIntroError) => void;
  },
  {
    requestStream = requestMicrophone,
    createRecorder = createWebRecorder,
    now = () => performance.now(),
    useNativeRecorder = Capacitor.getPlatform() === 'ios' && Capacitor.isPluginAvailable('VoiceIntroRecorder'),
  } = {},
) {
  let active: RecordingSession | null = null;
  const reportIdle = () => callbacks.onState({ phase: 'idle', elapsedSeconds: 0 });

  function elapsed(session: RecordingSession) {
    return Math.min(VOICE_INTRO_LIMIT_SECONDS, Math.max(0, ((session.stoppedAt ?? now()) - session.startedAt) / 1000));
  }

  function releaseStream(session: RecordingSession) {
    session.stream?.getTracks().forEach((track) => track.stop());
    session.stream = undefined;
  }

  function clearTimers(session: RecordingSession) {
    clearTimeout(session.timeout);
    clearInterval(session.tick);
  }

  function reset(session: RecordingSession) {
    active = null;
    clearTimers(session);
    if (session.nativeId) {
      void NativeVoiceIntroRecorder.cancel({ id: session.nativeId }).catch((error) => {
        logSafeError('voice_intro_native_cancel_failed', error);
      });
    }
    const recorder = session.recorder;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state !== 'inactive' && session.stoppedAt === undefined) {
        try {
          recorder.stop();
        } catch (error) {
          logSafeError('voice_intro_recorder_stop_failed', error);
        }
      }
    }
    releaseStream(session);
  }

  function fail(session: RecordingSession, error: VoiceIntroError) {
    if (active !== session) return;
    reset(session);
    reportIdle();
    callbacks.onError(error);
  }

  function cancel(notify = true) {
    if (!active) return;
    reset(active);
    if (notify) reportIdle();
  }

  function stop() {
    const session = active;
    if (!session) return;
    const recorder = session.recorder;
    if (!recorder && !session.nativeStarted) {
      cancel();
      return;
    }
    if (session.stoppedAt !== undefined) return;
    session.stoppedAt = now();
    clearTimers(session);
    callbacks.onState({ phase: 'stopping', elapsedSeconds: Math.floor(elapsed(session)) });
    session.timeout = setTimeout(() => fail(session, 'recording'), 3000);
    if (session.nativeId) {
      void NativeVoiceIntroRecorder.stop({ id: session.nativeId }).then(({ base64 }) => {
        if (active !== session) return;
        const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
        finish(session, new Blob([bytes], { type: 'audio/mp4' }));
      }).catch((error) => fail(session, error?.code === 'empty' ? 'empty' : 'recording'));
      return;
    }
    try {
      if (recorder && recorder.state !== 'inactive') recorder.stop();
    } catch {
      fail(session, 'recording');
      return;
    }
    releaseStream(session);
  }

  function finish(session: RecordingSession, blob: Blob) {
    const duration = Math.max(1, Math.ceil(elapsed(session)));
    reset(session);
    reportIdle();
    if (blob.size > 0) callbacks.onClip(blob, duration);
    else callbacks.onError('empty');
  }

  function recordingStarted(session: RecordingSession) {
    session.startedAt = now();
    session.timeout = setTimeout(() => {
      if (active === session) stop();
    }, VOICE_INTRO_LIMIT_SECONDS * 1000);
    session.tick = setInterval(() => {
      if (active === session && session.stoppedAt === undefined) {
        callbacks.onState({ phase: 'recording', elapsedSeconds: Math.floor(elapsed(session)) });
      }
    }, 1000);
    callbacks.onState({ phase: 'recording', elapsedSeconds: 0 });
  }

  async function start() {
    if (active) return;
    const session: RecordingSession = { chunks: [], startedAt: 0 };
    active = session;
    callbacks.onState({ phase: 'requesting', elapsedSeconds: 0 });

    if (useNativeRecorder) {
      session.nativeId = String(++nextNativeRecordingId);
      try {
        await NativeVoiceIntroRecorder.start({ id: session.nativeId });
        if (active !== session) return;
        session.nativeStarted = true;
        recordingStarted(session);
      } catch (error) {
        fail(session, (error as { code?: string })?.code === 'microphone' ? 'microphone' : 'recording');
      }
      return;
    }

    let stream: MediaStream;
    try {
      stream = await requestStream();
    } catch (error) {
      fail(session, error instanceof DOMException && error.name === 'NotSupportedError' ? 'unsupported' : 'microphone');
      return;
    }
    if (active !== session) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    session.stream = stream;
    try {
      const recorder = createRecorder(stream);
      session.recorder = recorder;
      recorder.ondataavailable = ({ data }) => {
        if (active === session && data.size > 0) session.chunks.push(data);
      };
      recorder.onerror = () => fail(session, 'recording');
      recorder.onstop = () => {
        if (active !== session) return;
        const blob = new Blob(session.chunks, { type: recorder.mimeType || session.chunks[0]?.type });
        finish(session, blob);
      };

      recorder.start();
      recordingStarted(session);
    } catch {
      fail(session, 'recording');
    }
  }

  return { start, stop, cancel };
}
