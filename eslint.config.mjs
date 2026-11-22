import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // SST generated platform files.
    ".sst/**",
    // OpenNext build output.
    ".open-next/**",
    // Claude Code agent worktrees (separate checkouts of this repo).
    ".claude/**",
  ]),
  {
    // SST requires the triple-slash reference to load its generated types.
    files: ["sst.config.ts"],
    rules: { "@typescript-eslint/triple-slash-reference": "off" },
  },
]);

export default eslintConfig;
