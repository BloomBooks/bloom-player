import { expect, Page, test } from "@playwright/test";
import path from "node:path";
import { PlayerPage } from "./playerPage";

// A book brings its own stylesheets: its template's (Basic Book.css), its appearance
// (appearance.css), its collection's custom styles (customCollectionStyles.css), and the styles
// that Bloom writes into the htm itself. The player gathers them all, scopes them to the pages,
// and leaves its own controls as they are (stylesheets.ts, scoped-styles-polyfill.js; BL-9504).
//
// Each test adds rules to one of multibook-target1's stylesheets as it is served, and checks
// where they take effect, on the crab page (page index 4).

const kBook = "/testBooks/multibook-target1/index.htm";
const kCrabText = "This is the crab page the green book";

async function openCrabPage(page: Page, params: Record<string, string> = {}) {
    const player = new PlayerPage(page);
    await player.gotoBook(kBook, { "start-page": "4", ...params });
    await player.shouldSeePageText(kCrabText);
    return player;
}

// Adds `css` to the end of the stylesheet that the book links as `href`, as it is served.
async function addToStylesheet(page: Page, href: RegExp, css: string) {
    await page.route(href, async (route) => {
        const response = await route.fetch();
        // The test book links ../customCollectionStyles.css, which only a collection has, so
        // the server has nothing there: the rules are then the whole stylesheet.
        const existing = response.ok() ? await response.text() : "";
        await route.fulfill({
            status: 200,
            contentType: "text/css",
            body: `${existing}\n${css}\n`,
        });
    });
}

// Adds `css` to the htm's own userModifiedStyles <style> element, as it is served.
async function addToEmbeddedStyles(page: Page, css: string) {
    const styleElement = '<style type="text/css" title="userModifiedStyles">';
    await page.route(/\/multibook-target1\/index\.htm/, async (route) => {
        const response = await route.fetch();
        const html = await response.text();
        if (!html.includes(styleElement)) {
            throw new Error(
                "test setup: the book no longer has its userModifiedStyles",
            );
        }
        await route.fulfill({
            response,
            body: html.replace(styleElement, `${styleElement}\n${css}\n`),
        });
    });
}

function crabParagraph(player: PlayerPage) {
    return player.activePage().locator("p", { hasText: kCrabText });
}

const kUnderline = ".bloom-page p { text-decoration-line: underline; }";

test.describe("each of the book's stylesheets styles its pages", () => {
    const sheets: {
        name: string;
        add: (page: Page) => Promise<void>;
    }[] = [
        {
            name: "its template's stylesheet, Basic Book.css",
            add: (page) =>
                addToStylesheet(
                    page,
                    /\/multibook-target1\/Basic%20Book\.css/,
                    kUnderline,
                ),
        },
        {
            // appearance.css sets its values on :root, which the player maps onto the page.
            name: "its appearance.css, with a value set on :root",
            add: (page) =>
                addToStylesheet(
                    page,
                    /\/multibook-target1\/appearance\.css/,
                    ":root { --e2e-decoration: underline; }\n" +
                        ".bloom-page p { text-decoration-line: var(--e2e-decoration); }",
                ),
        },
        {
            name: "its collection's customCollectionStyles.css",
            add: (page) =>
                addToStylesheet(
                    page,
                    /\/testBooks\/customCollectionStyles\.css/,
                    kUnderline,
                ),
        },
        {
            name: "the styles in its htm",
            add: (page) => addToEmbeddedStyles(page, kUnderline),
        },
    ];
    for (const sheet of sheets) {
        test(sheet.name, async ({ page }) => {
            await sheet.add(page);
            const player = await openCrabPage(page);
            await expect(crabParagraph(player)).toHaveCSS(
                "text-decoration-line",
                "underline",
            );
        });
    }
});

test("the book's stylesheets do not restyle the player's controls", async ({
    page,
}) => {
    test.fail(
        true,
        "BL-17636: the build leaves out the scoped-styles polyfill, so a book's rules reach the whole player",
    );
    // Rules that a collection's custom styles might hold, aimed at things that are not in the
    // book, with !important, which the player once let through (see the comment on the scoped
    // <style> in bloom-player-core.tsx).
    const kRed = "rgb(255, 0, 0)";
    await addToStylesheet(
        page,
        /\/testBooks\/customCollectionStyles\.css/,
        `body, .control-bar, .swiper-button-next, .swiper-button-prev, button {
            background-color: ${kRed} !important;
        }
        .control-bar, .swiper-button-next, .swiper-button-prev, button {
            display: none !important;
        }
        ${kUnderline}`,
    );
    const player = await openCrabPage(page, { initiallyShowAppBar: "true" });
    // The rules reach the book's pages...
    await expect(crabParagraph(player)).toHaveCSS(
        "text-decoration-line",
        "underline",
    );
    // ...and nothing outside them.
    const controls = [
        page.locator(".control-bar"),
        player.nextButton(),
        player.prevButton(),
    ];
    for (const control of controls) {
        await expect(control).toBeVisible();
        await expect(control).not.toHaveCSS("background-color", kRed);
    }
    await expect(page.locator("body")).not.toHaveCSS("background-color", kRed);
});

test("bold and italic text shows in the bold and italic faces of Andika New Basic", async ({
    page,
}) => {
    // The player declares Andika New Basic's four faces, since many books use it and a host may
    // lack it (BL-7553). Each face is looked for on the machine first, then from the host at
    // ./host/fonts/, then from Bloom Library; here the host answers with any real font file, so
    // that the test does not depend on what this machine has installed or on the network.
    await page.route("**/host/fonts/**", (route) =>
        route.fulfill({ path: path.resolve("src/fonts/slick.ttf") }),
    );
    await page.route("https://bloomlibrary.org/fonts/**", (route) =>
        route.abort(),
    );
    await page.route(/\/multibook-target1\/index\.htm/, async (route) => {
        const response = await route.fetch();
        const html = await response.text();
        const paragraph = `<p>${kCrabText}</p>`;
        if (!html.includes(paragraph)) {
            throw new Error("test setup: the crab page's text has changed");
        }
        await route.fulfill({
            response,
            body: html.replace(
                paragraph,
                `${paragraph}<p style="font-family: 'Andika New Basic'">` +
                    '<strong class="e2e-bold">Bold</strong> ' +
                    '<em class="e2e-italic">italic</em> ' +
                    '<b class="e2e-b">b</b> <i class="e2e-i">i</i> ' +
                    '<strong><em class="e2e-bold-italic">both</em></strong></p>',
            ),
        });
    });
    const player = await openCrabPage(page);
    const text = (name: string) => player.activePage().locator(`.e2e-${name}`);
    await expect(text("bold")).toHaveCSS("font-weight", "700");
    await expect(text("b")).toHaveCSS("font-weight", "700");
    await expect(text("italic")).toHaveCSS("font-style", "italic");
    await expect(text("i")).toHaveCSS("font-style", "italic");
    await expect(text("bold-italic")).toHaveCSS("font-weight", "700");
    await expect(text("bold-italic")).toHaveCSS("font-style", "italic");

    // The text above is in Andika New Basic, so the browser has loaded each face that it uses.
    const faceStatus = (weight: string, style: string) =>
        page.evaluate(
            ({ weight, style }) =>
                Array.from(document.fonts).find(
                    (f) =>
                        f.family.replace(/["']/g, "") === "Andika New Basic" &&
                        f.weight === weight &&
                        f.style === style,
                )?.status ?? "no such face",
            { weight, style },
        );
    for (const [weight, style] of [
        ["normal", "normal"],
        ["bold", "normal"],
        ["normal", "italic"],
        ["bold", "italic"],
    ]) {
        await expect
            .poll(() => faceStatus(weight, style), {
                message: `the ${weight} ${style} face of Andika New Basic is loaded`,
            })
            .toBe("loaded");
    }
});
