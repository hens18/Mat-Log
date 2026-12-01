// Metro with Sentry's helper, which tags each bundle so error reports can be
// matched to the right source maps.
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

module.exports = getSentryExpoConfig(__dirname);
