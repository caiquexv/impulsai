import { defineConfig, globalIgnores } from "eslint/config";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextCoreWebVitals,
  ...nextTypescript,
  globalIgnores([
    ".next/**",
    ".npm-cache/**",
    ".local-toolchain/**",
    "out/**",
    "coverage/**",
    "next-env.d.ts",
  ]),
]);
