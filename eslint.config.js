import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "src-tauri"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  { languageOptions: { globals: { ...globals.browser, ...globals.node } } },
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { varsIgnorePattern: "^_" }],
      "@typescript-eslint/no-unused-expressions": ["error", { allowShortCircuit: true, allowTernary: true }],
    },
  },
  // The browser-only mock of the Tauri commands takes whatever the page sends.
  { files: ["src/dev-mock.ts"], rules: { "@typescript-eslint/no-explicit-any": "off" } },
  {
    files: ["e2e/**"],
    languageOptions: {
      globals: { ...globals.mocha, browser: "readonly", $: "readonly", $$: "readonly", expect: "readonly" },
    },
  },
);
