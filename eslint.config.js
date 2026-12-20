const expo = require('eslint-config-expo/flat');

module.exports = [
   { ignores: ['android/**', '.expo/**', 'dist/**'] },
   ...expo,
   { rules: { 'no-console': 'error', 'no-debugger': 'error', 'no-empty': 'error' } },
   {
      files: ['**/*.{ts,tsx}'],
      rules: {
         '@typescript-eslint/no-explicit-any': 'error',
         '@typescript-eslint/no-unused-vars': 'error',
      },
   },
];
