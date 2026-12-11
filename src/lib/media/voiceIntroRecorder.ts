import { logSafeError } from '@/lib/safeLogger';

export const VOICE_INTRO_LIMIT_SECONDS = 15;

export type VoiceIntroState = {
  phase: 'idle' | 'requesting' | 'recording' | 'stopping';
  elapsedSeconds: number;
};

export type VoiceIntroError = 'unsupported' | 'microphone' | 'recording' | 'empty';

interface RecordingSession {
  stream?: MediaStream;
  recorder?: MediaRecorder;
  chunks: Blob[];
  startedAt: number;
  stoppedAt?: number;
  timeout?: ReturnType<typeof setTimeout>;
  tick?: ReturnType<typeof setInterval>;
}

async function requestMicrophone() {
  if (typeof MediaRecorder === 'undefined' || !globalThis.navigator?.mediaDevices?.getUserMedia) {
    throw new DOMException('Audio recording is unavailable', 'NotSupportedError');
  }
  return navigator.mediaDevices.getUserMedia({ audio: true });
}

export function createVoiceIntroRecorder(
  callbacks: {
    onState: (state: VoiceIntroState) => void;
    onClip: (blob: Blob, duration: number) => void;
    onError: (error: VoiceIntroError) => void;
  },
  {
    requestStream = requestMicrophone,
    createRecorder = (stream: MediaStream) => new MediaRecorder(stream),
    now = () => performance.now(),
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
    if (!recorder) {
      cancel();
      return;
    }
    if (session.stoppedAt !== undefined) return;
    session.stoppedAt = now();
    clearTimers(session);
    callbacks.onState({ phase: 'stopping', elapsedSeconds: Math.floor(elapsed(session)) });
    session.timeout = setTimeout(() => fail(session, 'recording'), 3000);
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch {
      fail(session, 'recording');
      return;
    }
    releaseStream(session);
  }

  async function start() {
    if (active) return;
    const session: RecordingSession = { chunks: [], startedAt: 0 };
    active = session;
    callbacks.onState({ phase: 'requesting', elapsedSeconds: 0 });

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
        const duration = Math.max(1, Math.ceil(elapsed(session)));
        const blob = new Blob(session.chunks, { type: recorder.mimeType || session.chunks[0]?.type });
        reset(session);
        reportIdle();
        if (blob.size > 0) callbacks.onClip(blob, duration);
        else callbacks.onError('empty');
      };

      recorder.start();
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
    } catch {
      fail(session, 'recording');
    }
  }

  return { start, stop, cancel };
}
