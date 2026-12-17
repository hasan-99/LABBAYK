const { withAppBuildGradle } = require('expo/config-plugins');

const packaging = `
// Compress JNI libraries in both standalone APKs and APKs generated from the AAB.
androidComponents {
    onVariants(selector().withBuildType("release")) { variant ->
        variant.packaging.jniLibs.useLegacyPackaging.set(true)
        variant.packaging.jniLibs.useLegacyPackagingFromBundle.set(true)
    }
}
`;

module.exports = function withCompressedPlayBundle(config) {
  return withAppBuildGradle(config, (nativeConfig) => {
    const gradle = nativeConfig.modResults;
    if (gradle.language !== 'groovy') throw new Error('Expected the Expo SDK 58 Groovy Android template.');
    if (!gradle.contents.includes('useLegacyPackagingFromBundle.set(true)')) {
      gradle.contents += packaging;
    }
    return nativeConfig;
  });
};
