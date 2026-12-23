import compat from "eslint-plugin-compat";
import fs from "node:fs";

// Checks the built bundle (so our dependencies too) against the oldest supported browsers, the
// "browserslist" entries in package.json (Chrome 54, iOS 12.2): ecmaVersion is the newest syntax
// the Chrome entry parses, and compat/compat flags browser APIs any of them lacks. See
// "Browser support" in AGENTS.md.
const oldestBrowser = JSON.parse(
    fs.readFileSync(new URL("./package.json", import.meta.url), "utf8"),
).browserslist.find((b) => /^chrome /i.test(b)); // e.g. "chrome 54"
// The newest ECMAScript version each Chrome milestone parses. Add a row when browserslist moves.
const ecmaVersionForChrome = { 54: 2016 };
const ecmaVersion =
    ecmaVersionForChrome[Number(/^chrome (\d+)$/i.exec(oldestBrowser)?.[1])];
if (!ecmaVersion) {
    throw new Error(
        `eslint.config.js: no ecmaVersion for browserslist "${oldestBrowser}"; add it to ecmaVersionForChrome`,
    );
}

export default [
    {
        files: ["dist/bloomPlayer.*.js"],
        languageOptions: { ecmaVersion, sourceType: "script" },
        plugins: { compat },
        rules: { "compat/compat": "error" },
        // Only modern-screenshot uses these, and only for the highlighter, which canHighlight
        // (src/review/highlighter.ts) keeps from browsers that lack them. Nothing else may use them.
        settings: {
            polyfills: ["Array.flatMap", "DOMMatrix", "AbortController"],
        },
    },
];
