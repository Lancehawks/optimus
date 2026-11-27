// The app reuses a few dependency-free modules from the web app's src/lib
// (date and time zone handling, the quick capture parser, time blocking), so
// both clients read dates and parse captures the same way. They are imported
// as "@shared/<module>" (see tsconfig.json); Metro needs to watch that folder.
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

// The note editor is a DOM component (a web view running BlockNote), exported
// as a web bundle. BlockNote loads some parts with dynamic import(), and the
// DOM export can't place the split chunks that creates ("Asset not found:
// __common-....js"), so DOM bundles are exported as one file. Native bundles
// aren't split either way. Set here so `expo export`, `eas build` and
// `eas update` all pick it up; Expo reads the flag when it bundles.
process.env.EXPO_NO_BUNDLE_SPLITTING ??= "1";

const config = getDefaultConfig(__dirname);
config.watchFolders = [...(config.watchFolders ?? []), path.resolve(__dirname, "../src/lib")];

module.exports = config;
