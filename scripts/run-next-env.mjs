import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { makeBuildEnvironment } from './build-env.mjs';

const [environment, nextCommand, ...rawArgs] = process.argv.slice(2);
const args = rawArgs.filter((arg) => arg !== '--demo-seed');
const enableDemoSeed = rawArgs.includes('--demo-seed');
if (!['development', 'production'].includes(environment) || !['dev', 'build'].includes(nextCommand)) {
  console.error('Usage: node scripts/run-next-env.mjs <development|production> <dev|build> [...args]');
  process.exit(2);
}

if (enableDemoSeed && environment !== 'development') {
  console.error('--demo-seed is only valid for the QA environment.');
  process.exit(2);
}

const mode = environment === 'development' ? 'qa' : 'release';
let buildEnv;
try {
  buildEnv = makeBuildEnvironment(mode, {
    root: process.cwd(),
    command: nextCommand,
    demoSeed: enableDemoSeed || (environment === 'development' && nextCommand === 'dev'),
  });
} catch (error) {
  console.error(`[Build environment rejected] ${error instanceof Error ? error.message : 'Invalid build environment.'}`);
  process.exit(1);
}
const { env, projectId, envFile } = buildEnv;
if (nextCommand === 'dev') {
  const portIndex = args.findIndex((arg) => arg === '--port' || arg === '-p');
  const port = portIndex >= 0 ? args[portIndex + 1] : args.find((arg) => arg.startsWith('--port='))?.slice(7) ?? env.PORT ?? '3000';
  if (!/^\d+$/.test(port ?? '') || Number(port) < 1 || Number(port) > 65535) {
    throw new Error('Development server port must be between 1 and 65535.');
  }
  env.KOMANAVI_DEV_PORT = String(Number(port));
}
console.log(`[Build environment] ${mode} profile loaded from ${envFile}; project ID ${projectId}.`);

if (nextCommand === 'build') {
  const root = path.resolve(process.cwd());
  for (const generatedDir of ['.next', 'out', 'tsconfig.tsbuildinfo']) {
    const target = path.resolve(root, generatedDir);
    if (path.dirname(target) !== root) {
      throw new Error(`Refusing to clean build output outside repository root: ${generatedDir}`);
    }
    fs.rmSync(target, { recursive: true, force: true });
  }
}

const nextBin = path.resolve('node_modules/next/dist/bin/next');
const child = spawn(process.execPath, [nextBin, nextCommand, ...args], { stdio: 'inherit', env });
child.on('error', (error) => {
  console.error(`[Next process failed] ${error.message}`);
  process.exit(1);
});
child.on('exit', (code, signal) => {
  if (signal || (code ?? 1) !== 0) process.exit(1);
  if (nextCommand !== 'build') process.exit(0);
  if (mode === 'release') {
    const outRoot = path.resolve(process.cwd(), 'out');
    for (const adminTarget of ['admin.html', 'admin.txt', path.join('_next', 'static', 'chunks', 'app', 'admin')]) {
      fs.rmSync(path.join(outRoot, adminTarget), { recursive: true, force: true });
    }
  }
  const verify = spawn(process.execPath, [path.resolve('scripts/verify-static-export.mjs'), mode], { stdio: 'inherit', env });
  verify.on('error', (error) => {
    console.error(`[Static export verification failed] ${error.message}`);
    process.exit(1);
  });
  verify.on('exit', (verifyCode, verifySignal) => process.exit(verifySignal || (verifyCode ?? 1)));
});
