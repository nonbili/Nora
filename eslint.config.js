// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    rules: {
      'react-hooks/immutability': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/static-components': 'warn',
      'react-hooks/use-memo': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
      'react-hooks/rules-of-hooks': 'warn',
    },
  },
  {
    // Run by Bun, which has the whole environment; only the app has its variables inlined.
    files: ['scripts/**'],
    rules: { 'expo/no-dynamic-env-var': 'off' },
  },
  {
    ignores: ['dist/*', 'android/*', 'ios/*', 'assets/scripts/*', 'desktop/dist/*', 'desktop/out/*'],
  },
]);
