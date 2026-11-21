import tsParser from '@typescript-eslint/parser'
import reactHooks from 'eslint-plugin-react-hooks'

export default [
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    languageOptions: { parser: tsParser },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.flat.recommended.rules,
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../*/api.ts', './*/api.ts'],
              message:
                'ほかの概念の api.ts は参照しない。その概念の queries.ts を通す',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/worker/src/**/*.ts'],
    languageOptions: { parser: tsParser },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '../*/*',
                '!../*/model.ts',
                '!../*/service.ts',
                '!../testing/d1.ts',
              ],
              message:
                'ほかの概念からは model.ts と service.ts だけを import する (docs/guidelines.md)',
            },
          ],
        },
      ],
    },
  },
]
