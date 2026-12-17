module.exports = ({ config }) => {
  if (process.env.LABBAYK_DIRECT_APK !== '1') return config;

  const anonKey = process.env.LABBAYK_UPDATE_ANON_KEY;
  if (!anonKey) throw new Error('LABBAYK_UPDATE_ANON_KEY is required for the direct APK.');

  return {
    ...config,
    runtimeVersion: config.version + '-apk.1',
    updates: {
      enabled: true,
      url: 'https://ikldhwnwhbotujfyfpzy.supabase.co/functions/v1/labbayk-android-updates',
      checkAutomatically: 'ON_LOAD',
      fallbackToCacheTimeout: 0,
      requestHeaders: { authorization: `Bearer ${anonKey}` },
      codeSigningCertificate: './direct-updates/certificate.pem',
      codeSigningMetadata: { keyid: 'main', alg: 'rsa-v1_5-sha256' },
    },
    plugins: [...config.plugins, './plugins/with-direct-apk-compression'],
  };
};
