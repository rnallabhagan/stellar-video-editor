import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'node_modules'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.strict],
    languageOptions: {
      ecmaVersion: 2023,
      globals: globals.browser,
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/stellar-advanced', '**/stellar-advanced/**'],
              message: 'Advanced add-on code is never part of this package.',
            },
            {
              group: ['react-router', 'react-router/*'],
              message: 'The editor runs inside a host app: no routing.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['scripts/**', '*.config.ts'],
    languageOptions: { globals: globals.node },
  },
);
