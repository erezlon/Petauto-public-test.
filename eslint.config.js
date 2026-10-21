import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'src/generated', 'node_modules', 'mobile', 'desktop'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-non-null-assertion': 'off',
      // Module boundaries: a module may use another module's schemas or service,
      // never reach into its internals. Integrations stay isolated from modules.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['**/modules/*/processor*'], message: 'Use the module service instead.' },
            { group: ['**/integrations/**'], message: 'Core code must not depend on integrations.' },
          ],
        },
      ],
    },
  },
  {
    // Plain Node scripts (no TypeScript type info for globals).
    files: ['**/*.mjs'],
    languageOptions: { globals: { process: 'readonly', console: 'readonly', URL: 'readonly' } },
  },
  {
    // The integration must not reach into core modules either.
    files: ['src/integrations/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['**/modules/**'], message: 'Integrations must not depend on core modules.' }] },
      ],
    },
  },
  {
    // Composition root, jobs, scripts and tests may wire everything together.
    files: ['src/app.ts', 'tests/**', 'src/jobs/**', 'scripts/**'],
    rules: { 'no-restricted-imports': 'off' },
  },
);
