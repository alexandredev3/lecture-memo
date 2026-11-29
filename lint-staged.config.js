export default {
  "*.{js,ts}": "eslint --fix --no-warn-ignored",
  "*": "prettier --write --ignore-unknown",
  "server/**/*.ts": () => "npm run typecheck",
};
