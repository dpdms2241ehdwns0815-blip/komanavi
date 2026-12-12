import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';

const appImports = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith('@/')) return nextResolve(specifier, context);
    return nextResolve(new URL(`../../../${specifier.slice(2)}.ts`, import.meta.url).href, context);
  },
});
let createVoiceIntroRecorder;
try {
  ({ createVoiceIntroRecorder } = await import('../voiceIntroRecorder.ts'));
} finally {
  appImports.deregister();
}

function createMicrophone() {
  const track = { stops: 0, stop() { this.stops++; } };
  return { stream: { getTracks: () => [track] }, track };
}

function setup(t, requestStream) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1000 });
  const { stream, track } = createMicrophone();
  const states = [];
  const clips = [];
  const errors = [];
  const recorders = [];
  const voice = createVoiceIntroRecorder({
    onState: (state) => states.push(state),
    onClip: (blob, duration) => clips.push({ blob, duration }),
    onError: (error) => errors.push(error),
  }, {
    requestStream: requestStream ?? (async () => stream),
    createRecorder: () => {
      const recorder = {
        state: 'inactive',
        mimeType: 'audio/mp4',
        stops: 0,
        start() { this.state = 'recording'; },
        stop() { this.state = 'inactive'; this.stops++; },
        finish(data = []) {
          for (const chunk of data) this.ondataavailable?.({ data: new Blob([chunk], { type: this.mimeType }) });
          this.onstop?.();
        },
      };
      recorders.push(recorder);
      return recorder;
    },
    now: () => Date.now(),
  });
  return { voice, track, states, clips, errors, recorders };
}

test('the 15-second timer starts after permission is granted and keeps the recorder’s final chunk and MIME type', async (t) => {
  const { stream, track } = createMicrophone();
  let grant;
  const h = setup(t, () => new Promise((resolve) => { grant = resolve; }));
  const started = h.voice.start();
  t.mock.timers.tick(20_000);
  assert.deepEqual(h.states.at(-1), { phase: 'requesting', elapsedSeconds: 0 });
  assert.equal(h.recorders.length, 0);

  grant(stream);
  await started;
  const [recorder] = h.recorders;
  t.mock.timers.tick(14_999);
  assert.equal(recorder.stops, 0);
  t.mock.timers.tick(1);
  assert.equal(recorder.stops, 1);
  assert.equal(track.stops, 1);
  assert.deepEqual(h.states.at(-1), { phase: 'stopping', elapsedSeconds: 15 });
  assert.equal(h.clips.length, 0);

  recorder.finish(['first', 'last']);
  assert.equal(await h.clips[0].blob.text(), 'firstlast');
  assert.equal(h.clips[0].blob.type, 'audio/mp4');
  assert.equal(h.clips[0].duration, 15);
  assert.equal(h.states.at(-1).phase, 'idle');
  t.mock.timers.tick(20_000);
  assert.equal(h.clips.length, 1);
  assert.equal(recorder.stops, 1);
  assert.deepEqual(h.errors, []);
});

test('cancelling a permission prompt releases a late stream without interrupting a new recording', async (t) => {
  const grants = [];
  const h = setup(t, () => new Promise((resolve) => grants.push(resolve)));
  const first = h.voice.start();
  h.voice.cancel();
  const second = h.voice.start();
  const late = createMicrophone();
  const live = createMicrophone();
  grants[1](live.stream);
  await second;
  grants[0](late.stream);
  await first;
  assert.equal(h.recorders.length, 1);
  assert.equal(late.track.stops, 1);
  assert.equal(live.track.stops, 0);

  t.mock.timers.tick(2700);
  h.voice.stop();
  h.voice.stop();
  const [recorder] = h.recorders;
  assert.equal(recorder.stops, 1);
  recorder.finish(['manual recording']);
  assert.equal(h.clips[0].duration, 3);
  assert.equal(live.track.stops, 1);
});

test('permission denial and empty recordings report errors without creating a clip', async (t) => {
  const mic = createMicrophone();
  let allow = false;
  const h = setup(t, async () => {
    if (!allow) throw new DOMException('Denied', 'NotAllowedError');
    return mic.stream;
  });
  await h.voice.start();
  assert.deepEqual(h.errors, ['microphone']);
  assert.equal(h.states.at(-1).phase, 'idle');
  allow = true;
  await h.voice.start();
  h.voice.stop();
  h.recorders[0].finish();
  assert.deepEqual(h.errors, ['microphone', 'empty']);
  assert.equal(h.clips.length, 0);
  assert.equal(mic.track.stops, 1);
});

test('cancelling an active recording discards its clip and releases its resources', async (t) => {
  const h = setup(t);
  await h.voice.start();
  const [recorder] = h.recorders;
  h.voice.cancel(false);
  recorder.finish(['discarded']);
  t.mock.timers.tick(30_000);
  assert.equal(recorder.stops, 1);
  assert.equal(h.track.stops, 1);
  assert.equal(h.clips.length, 0);
  assert.deepEqual(h.errors, []);
});
