import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig([
  globalIgnores(["server/data/", "server/models/", "extension/vendor/"]),
  {
    files: ["**/*.{js,ts}"],
    extends: [js.configs.recommended],
    rules: {
      "no-unused-vars": ["error", { ignoreRestSiblings: true }],
    },
  },
  {
    files: ["*.js"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["extension/**/*.js"],
    languageOptions: { globals: { ...globals.browser, ...globals.webextensions } },
  },
  {
    files: ["extension/background.js"],
    languageOptions: { globals: { ...globals.serviceworker, ...globals.webextensions } },
  },
  {
    // Injected with chrome.scripting.executeScript, so it runs as a classic script.
    files: ["extension/content.js"],
    languageOptions: { sourceType: "script" },
  },
  {
    files: ["extension/pcm-worklet.js"],
    languageOptions: { globals: globals.audioWorklet },
  },
  {
    files: ["server/**/*.ts"],
    extends: [tseslint.configs.recommended],
    languageOptions: { globals: globals.node },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { ignoreRestSiblings: true }],
    },
  },
]);
