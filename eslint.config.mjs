import { defineConfig, globalIgnores } from "eslint/config";
import eslint from "@eslint/js";
import eslintConfigPrettier from "eslint-config-prettier/flat";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores(["dist/**"]),
  eslint.configs.all,
  tseslint.configs.strict,
  tseslint.configs.stylistic,
  eslintConfigPrettier,
  {
    rules: {
      "@typescript-eslint/explicit-function-return-type": "error",
      "@typescript-eslint/unified-signatures": "off",
      camelcase: ["off"],
      complexity: ["error", 21],
      "init-declarations": ["off"],
      "max-statements": ["error", 20],
      "no-magic-numbers": ["off"],
      "no-ternary": ["off"],
      "no-undefined": "off",
      "one-var": ["error", "never"],
    },
  },
);
