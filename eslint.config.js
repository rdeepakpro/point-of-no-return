import js from '@eslint/js';
import ts from 'typescript-eslint';

export default ts.config({
  files: ['**/*.ts'],
  extends: [js.configs.recommended, ...ts.configs.recommendedTypeChecked],
  languageOptions: { parserOptions: { projectService: true } },
  rules: {
    '@typescript-eslint/ban-ts-comment': 'error',
    '@typescript-eslint/no-explicit-any': 'error',
  },
});
