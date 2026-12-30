// app.json holds the config. For release builds this adds sending PostHog the source maps that make error
// reports readable; it fails the build without `bunx hog auth login`.
module.exports = ({ config }) => ({
  ...config,
  plugins: [...config.plugins, ...(process.env.POSTHOG_UPLOAD === '1' ? ['posthog-react-native/expo'] : [])],
});
