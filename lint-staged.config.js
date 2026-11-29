export default {
  "*.{js,ts}": "eslint --fix",
  "*": "prettier --write --ignore-unknown",
  "server/**/*.ts": () => "npm run typecheck",
};
