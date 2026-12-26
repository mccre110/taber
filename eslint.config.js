import js from '@eslint/js';
import { fixupPluginRules } from '@eslint/compat';
import typescript from '@typescript-eslint/eslint-plugin';
import typescriptParser from '@typescript-eslint/parser';
import reactPlugin from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';

// eslint-plugin-react 7.37.5 still calls ESLint 9 rule APIs removed in ESLint 10.
const react = fixupPluginRules(reactPlugin);

export default [
  {
    ignores: [
      'dist/**',
      'site/dist/**',
      'node_modules/**',
      'coverage/**',
      '*.cjs',
      'popup.js',
    ],
  },
  js.configs.recommended,
  {
    // ESLint 10 added these to eslint:recommended. Leave them off so the
    // previous error/warning set stays the same.
    rules: {
      'no-unassigned-vars': 'off',
      'no-useless-assignment': 'off',
      'preserve-caught-error': 'off',
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parser: typescriptParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: {
          jsx: true,
        },
      },
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.es2020,
        chrome: 'readonly',
      },
    },
    plugins: {
      '@typescript-eslint': typescript,
      react,
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    settings: {
      react: {
        version: 'detect',
      },
    },
    rules: {
      ...typescript.configs.recommended.rules,
      ...react.configs.recommended.rules,
      ...react.configs['jsx-runtime'].rules,
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-console': 'off', // Allow console in extension
      'react/prop-types': 'off', // Using TypeScript
      'no-undef': 'off', // TypeScript handles this
    },
  },
  {
    files: ['demo/capture/*.mjs', 'bench/*.mjs', 'scripts/*.mjs'],
    languageOptions: { globals: { ...globals.node, chrome: 'readonly' } },
  },
  {
    files: ['e2e/**/*.{ts,tsx}'],
    rules: {
      'react-hooks/rules-of-hooks': 'off',
    },
  },
];
