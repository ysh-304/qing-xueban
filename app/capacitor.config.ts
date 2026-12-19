import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.qingxueban.app',
  appName: '轻学伴',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#F5F7FB',
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#1E3A8A',
    },
  },
};

export default config;
