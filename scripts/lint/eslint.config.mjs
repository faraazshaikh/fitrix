// Mistakes that no build stops and that only show when that one line runs: above all a name that does
// not exist. 24 Dec 2026: a list deleted by mistake left "Work it out for me" reading nothing, and one
// tap gave a white page. Vite builds such code without a word. Style is not checked here.
//
//   cd scripts/lint && npm ci && cd ../.. && node scripts/lint/node_modules/eslint/bin/eslint.js \
//     -c scripts/lint/eslint.config.mjs frontend/src frontend/public/sw.js frontend/scripts api mcp scripts
import react from 'eslint-plugin-react'
import globals from 'globals'

const rules = {
  'no-undef': 'error', 'react/jsx-no-undef': 'error', 'no-dupe-keys': 'error', 'no-dupe-args': 'error',
  'no-dupe-else-if': 'error', 'no-duplicate-case': 'error', 'no-const-assign': 'error', 'no-import-assign': 'error',
  'no-func-assign': 'error', 'no-class-assign': 'error', 'no-self-assign': 'error', 'no-unreachable': 'error',
  'no-unsafe-finally': 'error', 'no-unsafe-negation': 'error', 'use-isnan': 'error', 'valid-typeof': 'error',
  'getter-return': 'error', 'constructor-super': 'error', 'no-this-before-super': 'error', 'no-setter-return': 'error',
}

export default [
  { ignores: ['**/node_modules/**', '**/dist/**', '**/dist-app/**', '**/coverage/**', 'frontend/src/instr/**', 'frontend/src/exercise-names/**', 'frontend/src/exercise-desc/**', 'frontend/src/lib/exercises-data.js'] },
  {
    files: ['**/*.{js,jsx,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 'latest', sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser, ...globals.node, ...globals.serviceworker, ...globals.es2025, __APP_VERSION__: 'readonly' },   // the last one: vite.config.js define
    },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    plugins: { react, 'react-hooks': { rules: { 'exhaustive-deps': { create: () => ({}) } } } },   // named in comments in the code
    settings: { react: { version: '19' } },
    rules,
  },
  { files: ['frontend/src/locales/**'], rules: { 'no-dupe-keys': 'off' } },   // two old doubles in every pack, the later one counts
]
