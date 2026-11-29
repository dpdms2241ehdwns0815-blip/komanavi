import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'jp.komanavi.app',
  appName: 'コマナビ',
  webDir: 'out',
  server: {
    androidScheme: 'https',
  },
};

export default config;
