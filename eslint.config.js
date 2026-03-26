// Flat ESLint config compatible with ESLint v9
// Keeps rules close to previous .eslintrc.json without changing behavior

/* eslint-env node */

const base = {
  languageOptions: {
    ecmaVersion: 2021,
    sourceType: 'commonjs',
    globals: {
      // Node globals
      process: 'readonly',
      console: 'readonly',
      __dirname: 'readonly',
      setInterval: 'readonly',
      setTimeout: 'readonly',
      clearTimeout: 'readonly',
      AbortController: 'readonly',
      URL: 'readonly',
    },
  },
  rules: {
    'no-unused-vars': ['warn', { args: 'none', ignoreRestSiblings: true }],
    'no-undef': 'error',
    'no-console': 'off',
    'prefer-const': 'warn',
  },
};

const browser = {
  files: ['public/**/*.js'],
  languageOptions: {
    ecmaVersion: 2021,
    sourceType: 'script',
    globals: {
      window: 'readonly',
      document: 'readonly',
      navigator: 'readonly',
      console: 'readonly',
      $: 'readonly',
      jQuery: 'readonly',
      bootstrap: 'readonly',
      location: 'readonly',
      history: 'readonly',
      localStorage: 'readonly',
      sessionStorage: 'readonly',
      performance: 'readonly',
      setTimeout: 'readonly',
      clearTimeout: 'readonly',
      getComputedStyle: 'readonly',
      clearInterval: 'readonly',
      fetch: 'readonly',
      Blob: 'readonly',
      FormData: 'readonly',
      confirm: 'readonly',
      logout: 'readonly',
      // additional browser globals used across public/*.js
      alert: 'readonly',
      matchMedia: 'readonly',
      URLSearchParams: 'readonly',
      MutationObserver: 'readonly',
      ResizeObserver: 'readonly',
      FileReader: 'readonly',
      Element: 'readonly',
      HTMLElement: 'readonly',
      Event: 'readonly',
      Option: 'readonly',
      screen: 'readonly',
    },
  },
};

module.exports = [
  { ignores: ['public/fab-controller.js', 'public/mobile-extras.orig.js'] },
  base,
  browser,
];
