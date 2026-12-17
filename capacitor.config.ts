import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'jp.komanavi.app',
  appName: 'コマナビ',
  webDir: 'out',
  ios: {
    contentInset: 'never',
    allowsLinkPreview: false,
  },
  android: {
    allowMixedContent: false,
    useLegacyBridge: true,
  },
  server: {
    androidScheme: 'https',
  },
  plugins: {
    PushNotifications: {
      // Suppress duplicate iOS native foreground alert banner; in-app ForegroundPushBanner renders active foreground pushes.
      presentationOptions: ['badge', 'sound'],
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_komanavi',
      iconColor: '#111111',
    },
    CapacitorHttp: {
      enabled: true,
    },
  },
};

export default config;
