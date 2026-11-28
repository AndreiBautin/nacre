import js from '@eslint/js';
import ts from 'typescript-eslint';
import globals from 'globals';
const restrictions = [
  {
    selector:
      "CallExpression[callee.object.name='crypto'][callee.property.name=/^(randomUUID|getRandomValues)$/]",
    message: 'Inject IDs and randomness through the runtime adapter.',
  },
  {
    selector: "MemberExpression[object.name='process'][property.name='env']",
    message: 'Read environment only in platform/config.',
  },
  {
    selector: "CallExpression[callee.object.name='console']",
    message:
      'Use the structured logger so level filtering and scalar-only events stay enforced.',
  },
  {
    selector: "NewExpression[callee.name='Date']",
    message: 'Inject the clock; access time only in the platform runtime.',
  },
  {
    selector:
      "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message: 'Inject the clock.',
  },
  {
    selector:
      "CallExpression[callee.object.name='Math'][callee.property.name='random']",
    message: 'Inject seeded randomness.',
  },
  {
    selector: 'Identifier[name=/^(indexedDB|localStorage|sessionStorage)$/]',
    message:
      'Use the storage adapter so project persistence has one trust boundary.',
  },
  {
    selector: "MetaProperty[meta.name='import'][property.name='meta']",
    message: 'Read environment only in platform/config.',
  },
];
export default ts.config(
  { ignores: ['dist/**', 'node_modules/**', 'coverage/**'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ['src/**/*.ts'],
    languageOptions: { globals: globals.browser },
    rules: {
      'no-restricted-syntax': ['error', ...restrictions],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/platform/**',
                '**/ui/**',
                '**/application/**',
                'three',
                'three/*',
              ],
              message: 'Core rules must remain independent of adapters and UI.',
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      'src/platform/**/*.ts',
      'src/application/**/*.ts',
      'src/server/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/ui/**'],
              message: 'Platform adapters cannot import presentation.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/server/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/ui/**', '**/platform/**', '**/application/**'],
              message:
                'The stateless API owns HTTP boundaries and imports only browser-free core rules.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...['window', 'document', 'navigator', 'fetch'].map((name) => ({
          name,
          message: 'Browser APIs belong in platform adapters.',
        })),
      ],
    },
  },
  ...[
    [
      'runtime',
      [
        "callee.name='Date'",
        "callee.object.name='Date'",
        "callee.object.name='crypto'",
      ],
    ],
    ['logger', ["callee.object.name='console'"]],
    ['storage', ['indexedDB|localStorage|sessionStorage']],
    ['config', ['MetaProperty', "object.name='process'"]],
  ].map(([file, allowed]) => ({
    files: [`src/platform/${file}.ts`],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...restrictions.filter(
          (rule) =>
            !allowed.some((fragment) => rule.selector.includes(fragment)),
        ),
      ],
    },
  })),
  {
    files: ['tests/**/*.ts', 'scripts/**/*.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
);
