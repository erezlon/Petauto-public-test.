import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'src/generated', 'node_modules'] },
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
    files: ['tests/**', 'src/jobs/**', 'scripts/**'],
    rules: { 'no-restricted-imports': 'off' },
  },
);
