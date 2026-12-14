const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// firebase 10 은 package exports 를 켜면 RN 번들에서 auth 가 등록되지 않는다 ("Component auth has not been registered yet")
config.resolver.unstable_enablePackageExports = false;

module.exports = config;
