import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

const rec = firebaseRulesPlugin.configs['flat/recommended'];
const configs = Array.isArray(rec) ? rec : [rec];

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*'],
  },
  ...configs,
];
