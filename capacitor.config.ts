import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.projectkingdom.game',
  appName: '王国物语',
  webDir: 'dist',
  // 所有资源打包进 APK，本地 https://localhost 提供，无需网络
  server: { androidScheme: 'https' },
  android: {
    backgroundColor: '#1d2a1a',
  },
  plugins: {
    CapacitorSQLite: {
      androidIsEncryption: false,
    },
  },
};

export default config;
