import { defineConfig } from "@playwright/test";
import baseConfig from "./playwright.config";

// The game tests: each spec in e2e/games plays the games of one book in public/testBooks with the
// real mouse. They are for a nightly run, so they are kept out of "pnpm test:e2e", which the release
// workflow runs. Run them with "pnpm test:e2e:games" after "pnpm build:standalone".
export default defineConfig({
    ...baseConfig,
    testDir: "./e2e/games",
    testIgnore: undefined,
});
