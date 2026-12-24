import { BrowserContext, expect, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// Links in a book: one to a web address opens in a new window or tab, and one on a canvas
// element (a picture or a box on top of a picture) works even when a comic bubble's drawing
// covers it, also on a game page, which otherwise takes every click for itself (BL-15707).

// Answers every request to `origin` with a small page, so that no test reaches the network.
async function fakeSite(context: BrowserContext, origin: string) {
    await context.route(`${origin}/**`, (route) =>
        route.fulfill({
            contentType: "text/html",
            body: "<html><body>a web page</body></html>",
        }),
    );
}

test.describe("a link to a web address opens in a new window or tab", () => {
    test("a link that Bloom made on a book's title (data-href)", async ({
        page,
        context,
    }) => {
        // Testing Away Again's title on its cover links to https://bloomlibrary.org.
        await fakeSite(context, "https://bloomlibrary.org");
        const player = new PlayerPage(page);
        await player.gotoBook("/testBooks/Testing Away Again/index.htm");
        await expectLinkOpensNewWindow(
            page,
            context,
            player.activePage().getByText("Testing Away Again").first(),
            "https://bloomlibrary.org/",
        );
        // The player stays on the book's cover.
        await expect(
            player.activePage().getByText("Testing Away Again").first(),
        ).toBeVisible();
    });

    test("an ordinary <a href> link in a page's text", async ({
        page,
        context,
    }) => {
        // No test book has an <a> to a web address on a page that a reader reaches easily, so
        // the crab page of multibook-target1 gets one as it is served.
        const kTarget = "http://example.org/some/page?x=1";
        await fakeSite(context, "http://example.org");
        await page.route(/\/multibook-target1\/index\.htm/, async (route) => {
            const response = await route.fetch();
            const html = await response.text();
            const paragraph = "<p>This is the crab page the green book</p>";
            if (!html.includes(paragraph)) {
                throw new Error("test setup: the crab page's text has changed");
            }
            await route.fulfill({
                response,
                body: html.replace(
                    paragraph,
                    `${paragraph}<p><a href="${kTarget}">a web page</a></p>`,
                ),
            });
        });
        const player = new PlayerPage(page);
        await player.gotoBook("/testBooks/multibook-target1/index.htm", {
            "start-page": "4",
        });
        await expectLinkOpensNewWindow(
            page,
            context,
            player.activePage().locator("a", { hasText: "a web page" }),
            kTarget,
        );
        // The player's own page does not follow the link.
        expect(page.url()).toContain("/bloomplayer.htm");
        await player.shouldSeePageText("This is the crab page the green book");
    });
});

async function expectLinkOpensNewWindow(
    page: Page,
    context: BrowserContext,
    link: ReturnType<Page["locator"]>,
    url: string,
) {
    const newPage = context.waitForEvent("page");
    await link.click();
    const opened = await newPage;
    await opened.waitForLoadState();
    expect(opened.url()).toBe(url);
    expect(opened).not.toBe(page);
}

// Bloom 6.6 Games' "Drag Images to Targets" page: a drag game, whose page takes every click for
// itself, except one on a link in a canvas element. Each test gives one of its canvas elements a
// link to the comprehension quiz page, and covers the whole picture with a comic bubble's drawing
// (an svg.comical-generated, which comical.js makes in Bloom), as the page is served.
const kGamesBook = "/testBooks/Bloom 6.6 Games/Bloom 6.6 Games.htm";
const kGamePageId = "6b1e8f0a-0001-4c1e-9a6e-000000000001";
const kQuizPageId = "6b1e8f0a-0012-4c1e-9a6e-000000000012";

type LinkKind = "canvas element" | "picture";

async function serveGamePageWithLink(
    page: Page,
    kind: LinkKind,
    asGame: boolean,
): Promise<void> {
    await page.route(/\/Bloom%206\.6%20Games\.htm/, async (route) => {
        const response = await route.fetch();
        const html = await response.text();
        const pageStart = html.lastIndexOf(
            "<div",
            html.indexOf(`id="${kGamePageId}"`),
        );
        const pageEnd = html.indexOf('<div class="bloom-page', pageStart + 1);
        let gamePage = html.substring(pageStart, pageEnd);
        const replaceOnce = (from: string, to: string) => {
            if (!gamePage.includes(from)) {
                throw new Error(
                    `test setup: the game page no longer has ${from}`,
                );
            }
            gamePage = gamePage.replace(from, to);
        };
        if (!asGame) {
            replaceOnce('data-activity="drag-image-to-target"', "");
        }
        const canvas = '<div class="bloom-canvas bloom-has-canvas-element"';
        const canvasTagEnd =
            gamePage.indexOf(">", gamePage.indexOf(canvas)) + 1;
        if (canvasTagEnd === 0) {
            throw new Error("test setup: the game page has no bloom-canvas");
        }
        const bubbleDrawing =
            '<svg class="comical-generated" viewBox="0 0 100 100" preserveAspectRatio="none" ' +
            'style="position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: 5000;">' +
            '<rect width="100" height="100" fill="white" fill-opacity="0.01"></rect></svg>';
        gamePage =
            gamePage.substring(0, canvasTagEnd) +
            bubbleDrawing +
            gamePage.substring(canvasTagEnd);
        if (kind === "canvas element") {
            // A navigation button: Bloom keeps the link on the canvas element itself. Here it is
            // the box that holds the game's instructions.
            replaceOnce(
                '<div class="bloom-canvas-element bloom-passive-element"',
                `<div class="bloom-canvas-element bloom-passive-element" data-href="#${kQuizPageId}"`,
            );
        } else {
            // A picture with a link: Bloom puts the link on the picture's image container. It
            // goes in the empty bottom left corner, after the background picture, which would
            // otherwise cover it.
            const instructions =
                '<div class="bloom-canvas-element bloom-passive-element"';
            replaceOnce(
                instructions,
                '<div class="bloom-canvas-element e2e-linked-picture" ' +
                    'style="position: absolute; left: 10px; top: 290px; width: 50px; height: 50px;">' +
                    `<div class="bloom-imageContainer" data-href="#${kQuizPageId}">` +
                    '<img src="star.svg" alt="" /></div></div>' +
                    instructions,
            );
        }
        await route.fulfill({
            response,
            body:
                html.substring(0, pageStart) +
                gamePage +
                html.substring(pageEnd),
        });
    });
}

test.describe("a link on a canvas element works under a comic bubble's drawing", () => {
    for (const kind of ["canvas element", "picture"] as LinkKind[]) {
        for (const asGame of [true, false]) {
            test(`a link on a ${kind}, on ${asGame ? "a game page" : "an ordinary page"}`, async ({
                page,
            }) => {
                await serveGamePageWithLink(page, kind, asGame);
                const player = new PlayerPage(page);
                // The player opens a book at the page whose id follows "#".
                await player.gotoBook(`${kGamesBook}#${kGamePageId}`);
                await expect(player.activePage()).toHaveAttribute(
                    "id",
                    kGamePageId,
                );
                await expect(
                    player.activePage().locator("svg.comical-generated"),
                ).toBeVisible();
                const link =
                    kind === "canvas element"
                        ? player
                              .activePage()
                              .getByText("Drag each shape to its place.")
                        : player
                              .activePage()
                              .locator(".e2e-linked-picture img");
                // A real click: Playwright clicks only if the link, and not the drawing over
                // it, is what the mouse would hit.
                await link.click();
                await expect(player.activePage()).toHaveAttribute(
                    "id",
                    kQuizPageId,
                );
            });
        }
    }
});
