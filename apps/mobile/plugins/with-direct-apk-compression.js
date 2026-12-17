const { withGradleProperties } = require('expo/config-plugins');

module.exports = function withDirectApkCompression(config) {
  return withGradleProperties(config, (mod) => {
    // The Expo SDK 58 Android template consumes these Gradle properties.
    for (const key of ['expo.useLegacyPackaging', 'android.enableBundleCompression']) {
      const current = mod.modResults.find(p => p.type === 'property' && p.key === key);
      if (current) current.value = 'true';
      else mod.modResults.push({ type: 'property', key, value: 'true' });
    }
    return mod;
  });
};
