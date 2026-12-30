const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const repo = path.resolve(__dirname, '../..');
const config = getDefaultConfig(__dirname);

// tokens and fonts live outside the app folder; Metro only serves watched folders.
config.watchFolders = [path.join(repo, 'tokens'), path.join(repo, 'assets')];
config.resolver.nodeModulesPaths = [path.join(__dirname, 'node_modules')];
if (!config.resolver.assetExts.includes('woff2')) config.resolver.assetExts.push('woff2');

module.exports = config;
