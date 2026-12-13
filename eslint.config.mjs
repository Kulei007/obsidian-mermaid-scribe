import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

// Mirrors the community plugin scanner's configuration so the directory
// review can be reproduced locally before releasing (`npm run review`).
export default defineConfig([
  globalIgnores(["node_modules", "main.js", "esbuild.config.mjs", "scripts"]),
  ...obsidianmd.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ["eslint.config.*"],
        },
      },
    },
  },
]);
