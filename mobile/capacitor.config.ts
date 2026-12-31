import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.fintrax.intelligence",
  appName: "FINTRAX",
  webDir: "www",
  server: {
    url: "https://fintrax-zfue.onrender.com",
    cleartext: false,
    allowNavigation: ["fintrax-zfue.onrender.com"]
  },
  android: {
    allowMixedContent: false
  }
};

export default config;
