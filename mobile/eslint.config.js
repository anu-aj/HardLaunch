// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  { ignores: ['dist/*', 'e2e-output/*'] },
  { files: ['e2e/**/*.cjs'], languageOptions: { globals: { __dirname: 'readonly', require: 'readonly', process: 'readonly', console: 'readonly' } } },
]);
