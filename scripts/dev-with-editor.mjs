import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const EDITOR_PORT = Number(process.env.VISUAL_EDITOR_PORT || 3210);
const ROOT_DIR = path.resolve(process.cwd());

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

  const nextBin = path.join(ROOT_DIR, 'node_modules', 'next', 'dist', 'bin', 'next');
  const nextProc = spawn(process.execPath, [nextBin, 'dev', ...process.argv.slice(2)], {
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
