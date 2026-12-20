// Avatars are SVG files rendered by expo-image, so Metro must treat .svg as an asset.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
if (!config.resolver.assetExts.includes('svg')) config.resolver.assetExts.push('svg');
module.exports = config;
