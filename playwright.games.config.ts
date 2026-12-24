import { defineConfig, devices } from "@playwright/test";
import baseConfig from "./playwright.config";

// The game tests: each spec in e2e/games plays the games of one book in public/testBooks with the
// real mouse. They are for a nightly run, so they are kept out of "pnpm test:e2e", which the release
// workflow runs. Run them with "pnpm test:e2e:games" after "pnpm build:standalone".
export default defineConfig({
    ...baseConfig,
    testDir: "./e2e/games",
    testIgnore: undefined,
    projects: [
        { name: "chromium", use: { ...devices["Desktop Chrome"] } },
        // The drag games, whose pointer events and transforms on canvas elements
        // may differ in WebKit (Safari, and the WKWebView of Reading App
        // Builder's iOS apps). The other game specs (feedback and draggable
        // videos) run in Chromium only.
        {
            name: "webkit",
            use: { ...devices["Desktop Safari"] },
            testMatch: ["bloom-6.6-games.spec.ts", "older-games.spec.ts"],
        },
    ],
});
