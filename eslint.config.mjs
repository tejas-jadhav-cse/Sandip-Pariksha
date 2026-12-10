import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {FlatCompat} from '@eslint/eslintrc';

const compat = new FlatCompat({baseDirectory: dirname(fileURLToPath(import.meta.url))});

const config = [
  {
    ignores: [
      'node_modules/**',
      '.next/**',
      // NEXT_DIST_DIR, for building without disturbing a running dev server.
      '.next-build/**',
      'next-env.d.ts',
      'dist/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      'astryx-themes.js',
      'theme.template.ts',
      'prisma/generated/**',
    ],
  },
  ...compat.extends('next/core-web-vitals', 'next/typescript', 'prettier'),
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_'},
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        {prefer: 'type-imports', fixStyle: 'inline-type-imports'},
      ],
      // Answer keys and session secrets must never be logged to the browser console.
      'no-console': ['warn', {allow: ['warn', 'error']}],
    },
  },
  {
    // Server-side processes legitimately log to stdout.
    files: ['realtime/**/*.ts', 'worker/**/*.ts', 'scripts/**/*.ts', 'prisma/**/*.ts'],
    rules: {'no-console': 'off'},
  },
];

export default config;
