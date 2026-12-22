import dynamicImportPolyfill from "dynamic-import-polyfill";

// This needs to be done before any dynamic imports are used.
dynamicImportPolyfill.initialize({
    importFunctionName: "polyfill_import", // Defaults to '__import__'
});

// Resolves src the way the book's other files are resolved (relative to the document), so the
// result is always an absolute url, which is a valid module specifier.
export function toModuleSpecifier(src, baseUrl) {
    return new URL(src, baseUrl).href;
}

// Note that loading a script as a module needs Chrome 61 or later, newer than the oldest browser
// the player otherwise supports ("browserslist" in package.json; see "Browser support" in AGENTS.md).
export function loadDynamically(src) {
    // eslint-disable-next-line no-undef
    return polyfill_import(toModuleSpecifier(src, document.baseURI));
}

// Whether this browser can load a module at all. Where it cannot, the promise from loadDynamically
// never settles: the polyfill (which has a moduleMap) loads a module with a script element, and a
// browser that knows no modules ignores that element without any event.
export function canLoadDynamically() {
    return (
        // eslint-disable-next-line no-undef
        !polyfill_import.moduleMap ||
        "noModule" in HTMLScriptElement.prototype
    );
}
