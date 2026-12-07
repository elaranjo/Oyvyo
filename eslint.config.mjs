import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import reactX from 'eslint-plugin-react-x';
import reactHooks from 'eslint-plugin-react-hooks';
import typescript from '@typescript-eslint/eslint-plugin';
import typescriptParser from '@typescript-eslint/parser';

const sourceFiles = ['src/**/*.{ts,tsx}'];
const releaseScriptFiles = [
  'src/scripts/agent_candidate_gate.cjs',
  'src/scripts/verify_packaged_resources.cjs',
  'src/scripts/verify_installation_receipt.cjs',
];

export default [
  {
    ignores: ['dist/**', 'release/**', 'target/**', 'node_modules/**'],
  },
  {
    ...reactX.configs.recommended,
    files: sourceFiles,
  },
  {
    files: sourceFiles,
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      parser: typescriptParser,
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser, ...globals.node, ...globals.es2022 },
    },
    plugins: {
      '@typescript-eslint': typescript,
      'react-hooks': reactHooks,
    },
    rules: {
      ...js.configs.recommended.rules,
      ...typescript.configs.recommended.rules,
      ...reactHooks.configs.flat.recommended.rules,
      ...prettier.rules,
      'no-console': 'off',
      'no-undef': 'off',
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/no-empty-object-type': 'off',
      '@typescript-eslint/no-unused-expressions': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { caughtErrors: 'none' }],
      // Preserve the existing lint surface while these new ESLint rules are assessed separately.
      'no-useless-assignment': 'off',
      'preserve-caught-error': 'off',
      'react-hooks/set-state-in-effect': 'off',
      'react-x/set-state-in-effect': 'off',
      'react-x/use-state': 'off',
      'react-x/no-forward-ref': 'off',
      'react-x/no-context-provider': 'off',
      'react-x/no-use-context': 'off',
      'react-x/no-array-index-key': 'off',
      'react-x/no-clone-element': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/explicit-module-boundary-types': 'off',
    },
  },
  {
    files: releaseScriptFiles,
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: { ...globals.node, ...globals.es2022 },
    },
    rules: {
      ...js.configs.recommended.rules,
      ...prettier.rules,
      'no-console': 'off',
    },
  },
];
