import type { CapacitorConfig } from '@capacitor/cli';
const config: CapacitorConfig = {
  appId: 'tc.wo.limdh.offidia',
  appName: 'Offidia',
  webDir: 'dist',
  backgroundColor: '#ffffff',
  server: { androidScheme: 'https', cleartext: true },
  plugins: {
    SplashScreen: { launchShowDuration: 800, backgroundColor: '#ffffff', showSpinner: false },
  },
};
export default config;
