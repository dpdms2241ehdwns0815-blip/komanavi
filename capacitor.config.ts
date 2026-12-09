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
  },
  server: {
    androidScheme: 'https',
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_komanavi',
      iconColor: '#111111',
    },
  },
};

export default config;
