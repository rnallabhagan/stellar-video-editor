import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const NO_ADD_ON = {
  group: ['**/stellar-advanced', '**/stellar-advanced/**'],
  message: 'Advanced add-on code is never part of this package.',
};

const NO_ROUTER = {
  group: ['react-router', 'react-router/*'],
  message: 'The editor runs inside a host app: no routing.',
};

/** src/core runs anywhere JavaScript runs: no UI, no DOM, no Node, no media. */
const CORE_IMPORTS = [
  NO_ADD_ON,
  {
    group: ['react', 'react/*', 'react-dom', 'react-dom/*'],
    message: 'The core has no UI: keep React in src/editor.',
  },
  {
    // Only the media folder next to src/core, not the core's own ports/media.
    group: [
      'stellar-media-web',
      '../../media',
      '../../media/**',
      '../../../media',
      '../../../media/**',
      '../../../../media/**',
    ],
    message: 'The media layer depends on the core, not the other way round.',
  },
  {
    group: ['idb', 'idb/*'],
    message: 'Storage is an adapter: use a repository port.',
  },
  {
    group: ['node:*', 'fs', 'path', 'os', 'child_process'],
    message: 'The core runs in browsers: no Node APIs.',
  },
];

/** src/media is the browser media layer: no UI framework. */
const MEDIA_IMPORTS = [
  NO_ADD_ON,
  NO_ROUTER,
  {
    group: ['react', 'react/*', 'react-dom', 'react-dom/*'],
    message: 'The media layer has no UI framework.',
  },
];

const SHARED_RULES = {
  '@typescript-eslint/no-explicit-any': 'error',
  '@typescript-eslint/explicit-module-boundary-types': 'error',
};

export default tseslint.config(
  { ignores: ['**/dist', '**/coverage', '**/node_modules'] },
  {
    files: ['**/*.{ts,tsx}'],
    ignores: ['src/core/**'],
    extends: [js.configs.recommended, ...tseslint.configs.strict],
    languageOptions: {
      ecmaVersion: 2023,
      globals: globals.browser,
    },
    rules: {
      ...SHARED_RULES,
      'no-restricted-imports': ['error', { patterns: [NO_ADD_ON, NO_ROUTER] }],
    },
  },
  {
    // Copied core keeps the rule set it was written against (`recommended`).
    files: ['src/core/**/*.ts'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2023, globals: {} },
    rules: {
      ...SHARED_RULES,
      'no-restricted-imports': ['error', { patterns: CORE_IMPORTS }],
      'no-restricted-globals': [
        'error',
        { name: 'window', message: 'No DOM in the core.' },
        { name: 'document', message: 'No DOM in the core.' },
        { name: 'navigator', message: 'No DOM in the core.' },
        { name: 'process', message: 'No Node in the core.' },
      ],
    },
  },
  {
    files: ['src/media/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: MEDIA_IMPORTS }],
    },
  },
  {
    // React code: the editor UI (and later the React wrapper).
    files: ['src/**/*.tsx', 'src/editor/**/*.ts', 'example/src/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
    },
  },
  {
    // Stand-ins removed once the screens use view state; hot reload doesn't matter here.
    files: ['src/editor/temporary/**'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
  {
    files: [
      'scripts/**',
      '*.config.ts',
      'vite.aliases.ts',
      'example/*.config.ts',
    ],
    languageOptions: { globals: globals.node },
  },
);
