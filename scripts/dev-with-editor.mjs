import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const EDITOR_PORT = Number(process.env.VISUAL_EDITOR_PORT || 3210);
const ROOT_DIR = path.resolve(process.cwd());

function resolveNextPort(args) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if ((a === '-p' || a === '--port') && args[i + 1]) {
      const n = Number(args[i + 1]);
      if (Number.isFinite(n) && n > 0) return n;
    }
    if (a.startsWith('--port=')) {
      const n = Number(a.slice('--port='.length));
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  const envPort = Number(process.env.PORT || 3000);
  return Number.isFinite(envPort) && envPort > 0 ? envPort : 3000;
}

function isPortListening(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function main() {
  let editorProc = null;
  const alreadyRunning = await isPortListening(EDITOR_PORT);

  if (!alreadyRunning) {
    editorProc = spawn(process.execPath, [path.join(ROOT_DIR, 'scripts', 'visual-editor-server.mjs')], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
      env: process.env,
    });
  } else {
    console.log(`[visual-editor-api] already running on port ${EDITOR_PORT}`);
  }

  const nextArgs = process.argv.slice(2);
  const nextPort = resolveNextPort(nextArgs);
  const nextAlreadyRunning =
    (await isPortListening(nextPort, '127.0.0.1')) || (await isPortListening(nextPort, '::1'));

  if (nextAlreadyRunning) {
    console.log(`[next-dev] already listening on port ${nextPort}; skipping duplicate spawn to protect .next-dev`);
    const watchTimer = setInterval(async () => {
      const alive =
        (await isPortListening(nextPort, '127.0.0.1')) || (await isPortListening(nextPort, '::1'));
      if (!alive) {
        clearInterval(watchTimer);
        if (editorProc && !editorProc.killed) editorProc.kill();
        process.exit(0);
      }
    }, 4000);
    const stopSecondary = (signal) => {
      clearInterval(watchTimer);
      if (editorProc && !editorProc.killed) editorProc.kill(signal);
      process.exit(0);
    };
    process.on('SIGINT', () => stopSecondary('SIGINT'));
    process.on('SIGTERM', () => stopSecondary('SIGTERM'));
    return;
  }

  const nextBin = path.join(ROOT_DIR, 'node_modules', 'next', 'dist', 'bin', 'next');
  const nextProc = spawn(process.execPath, [nextBin, 'dev', ...nextArgs], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    env: process.env,
  });

  const shutdown = (signal) => {
    if (editorProc && !editorProc.killed) editorProc.kill(signal);
    if (nextProc && !nextProc.killed) nextProc.kill(signal);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  nextProc.on('exit', (code) => {
    if (editorProc && !editorProc.killed) editorProc.kill();
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
