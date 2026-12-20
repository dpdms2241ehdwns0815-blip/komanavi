import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');

test('Android FileSaverPlugin, MainActivity DownloadListener, and JS save bridges are wired cleanly', () => {
  const pluginJava = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/FileSaverPlugin.java'),
    'utf8'
  );
  assert.ok(pluginJava.includes('@CapacitorPlugin(') && pluginJava.includes('name = "FileSaver"'));
  assert.ok(pluginJava.includes('MediaStore.Images.Media.getContentUri'));
  assert.ok(pluginJava.includes('MediaStore.Downloads.getContentUri'));
  assert.ok(pluginJava.includes('FileProvider.getUriForFile'));
  assert.ok(pluginJava.includes('saveDataUrlFromWebView'));

  const mainActivity = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/MainActivity.java'),
    'utf8'
  );
  assert.ok(mainActivity.includes('this.initialPlugins.add(FileSaverPlugin.class);'));
  assert.ok(mainActivity.includes('setDownloadListener'));
  assert.ok(mainActivity.includes('DownloadManager.Request'));

  const viralRenderer = fs.readFileSync(path.join(repoRoot, 'src/lib/viralCardRenderer.ts'), 'utf8');
  assert.ok(viralRenderer.includes('getAndroidFileSaverBridge'));
  assert.ok(viralRenderer.includes('androidSaver?.saveFile'));
  assert.ok(viralRenderer.includes('androidSaver?.shareFile'));

  const nativeTs = fs.readFileSync(path.join(repoRoot, 'src/lib/native.ts'), 'utf8');
  assert.ok(nativeTs.includes('saveTextOrBlobFile'));

  const richChat = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatMessageItem.tsx'), 'utf8');
  assert.ok(richChat.includes('saveMediaUrlFile'));

  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const overlaysSrc = fs.readFileSync(path.join(repoRoot, 'src/components/AppOverlaysHost.tsx'), 'utf8');
  const profileMapActionsSrc =
    fs.readFileSync(path.join(repoRoot, 'src/hooks/useProfileAndMapActions.ts'), 'utf8') +
    fs.readFileSync(path.join(repoRoot, 'src/hooks/useProfileActions.ts'), 'utf8');
  assert.ok(pageSrc.includes('<AppOverlaysHost'));
  assert.ok(overlaysSrc.includes('onExportBackup={handleExportBackup}'));
  assert.ok(profileMapActionsSrc.includes('saveTextOrBlobFile'));
});
