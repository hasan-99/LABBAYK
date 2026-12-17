module.exports = ({ config }) => {
  if (process.env.LABBAYK_COMPRESS_PLAY_BUILD !== '1') return config;
  return {
    ...config,
    plugins: [...config.plugins, './plugins/with-compressed-play-bundle'],
  };
};
