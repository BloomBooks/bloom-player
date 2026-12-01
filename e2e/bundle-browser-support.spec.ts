import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The built bundle must run in the oldest supported browsers, the "browserslist" entries in
// package.json (see "Browser support" in AGENTS.md). This runs eslint.config.js over it.
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const oldestBrowsers: string[] = JSON.parse(
    fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"),
).browserslist; // e.g. ["chrome 54", "ios_saf 12.2"]
const oldestChrome = oldestBrowsers.find((b) => /^chrome /i.test(b));

let messages: { file: string; line: number; text: string; fatal: boolean }[];

test.beforeAll(async () => {
    const { ESLint } = await import("eslint"); // only when the tests run, not when listed
    // Throws "No files matching" if there is no built bundle.
    const results = await new ESLint({ cwd: repoRoot }).lintFiles([
        "dist/bloomPlayer.*.js",
    ]);
    messages = results.flatMap((result) =>
        result.messages.map((m) => ({
            file: path.basename(result.filePath),
            line: m.line,
            text: m.message,
            fatal: !!m.fatal,
        })),
    );
});

const describe = (m: (typeof messages)[number]) =>
    `${m.file}:${m.line}: ${m.text}`;

// Newer syntax, such as `?.`, fails to parse in that browser and the player hangs on
// "Loading Bloom Player...". (Chrome parses the least of them.)
test(`the built player bundle parses in ${oldestChrome}`, () => {
    expect(messages.filter((m) => m.fatal).map(describe)).toEqual([]);
});

// The build adds no polyfills, so a browser API one of these lacks would throw there.
test(`the built player bundle uses no browser API missing from ${oldestBrowsers.join(", ")}`, () => {
    expect(messages.filter((m) => !m.fatal).map(describe)).toEqual([]);
});
