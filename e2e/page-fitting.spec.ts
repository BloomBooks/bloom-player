import { devices, expect, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// How the player fits the page to the window (COVERAGE.md group 11).
// scalePageToWindow in bloom-player-controls.tsx scales the whole player with a
// CSS transform, so these tests measure what the reader sees: the boxes that
// the browser lays out, not the numbers in the scale style sheet.

// An A5Portrait book with no audio. Since it is not a Device16x9 book and
// cannot rotate, the player shows it at the Device16x9Portrait size, unless
// it holds canvas elements.
const kA5Book = "/testBooks/multibook-target1/index.htm";

interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

interface Layout {
    page: Box;
    pageSizeClass: string;
    // The page's own size before scaling, in CSS pixels.
    pageLayoutWidth: number;
    pageLayoutHeight: number;
    // The free space between the app bar and the page slider.
    freeTop: number;
    freeBottom: number;
    windowWidth: number;
    windowHeight: number;
    scrollWidth: number;
    scrollHeight: number;
    // Each canvas element's box as fractions of the page's box.
    canvasElements: { x: number; y: number; width: number; height: number }[];
}

async function readLayout(page: Page): Promise<Layout> {
    return page.evaluate(() => {
        const bloomPage = document.querySelector(
            ".swiper-slide-active .bloom-page",
        ) as HTMLElement;
        const pageBox = bloomPage.getBoundingClientRect();
        const bar = document.getElementById("control-bar");
        const slider = document.getElementById("pageNumberControl");
        const canvasElements = Array.from(
            bloomPage.querySelectorAll(".bloom-canvas-element"),
        )
            .map((e) => e.getBoundingClientRect())
            .filter((r) => r.width > 0 && r.height > 0)
            .map((r) => ({
                x: (r.x - pageBox.x) / pageBox.width,
                y: (r.y - pageBox.y) / pageBox.height,
                width: r.width / pageBox.width,
                height: r.height / pageBox.height,
            }));
        return {
            page: {
                x: pageBox.x,
                y: pageBox.y,
                width: pageBox.width,
                height: pageBox.height,
            },
            pageSizeClass:
                bloomPage.className.match(/\S*(Portrait|Landscape)\b/)?.[0] ??
                "",
            pageLayoutWidth: bloomPage.offsetWidth,
            pageLayoutHeight: bloomPage.offsetHeight,
            freeTop: bar ? bar.getBoundingClientRect().bottom : 0,
            freeBottom: slider
                ? slider.getBoundingClientRect().top
                : window.innerHeight,
            windowWidth: window.innerWidth,
            windowHeight: window.innerHeight,
            scrollWidth: document.documentElement.scrollWidth,
            scrollHeight: document.documentElement.scrollHeight,
            canvasElements,
        };
    });
}

// Waits until the player has scaled the page for the window's current size:
// the page's box then stops changing.
async function readSettledLayout(page: Page): Promise<Layout> {
    let previous = "";
    let layout: Layout | undefined;
    await expect
        .poll(
            async () => {
                layout = await readLayout(page);
                const now = JSON.stringify(layout.page);
                const settled = now === previous;
                previous = now;
                return settled;
            },
            { intervals: [250] },
        )
        .toBe(true);
    return layout!;
}

function expectPageToFitTheFreeSpace(layout: Layout) {
    const freeHeight = layout.freeBottom - layout.freeTop;
    // The page shows whole, between the app bar and the page slider...
    expect(layout.page.y).toBeGreaterThanOrEqual(layout.freeTop - 0.5);
    expect(layout.page.y + layout.page.height).toBeLessThanOrEqual(
        layout.freeBottom + 0.5,
    );
    expect(layout.page.x).toBeGreaterThanOrEqual(-0.5);
    expect(layout.page.x + layout.page.width).toBeLessThanOrEqual(
        layout.windowWidth + 0.5,
    );
    // ...and as large as it can be: it fills the free space's height or the
    // window's width, whichever runs out first.
    const fill = Math.max(
        layout.page.height / freeHeight,
        layout.page.width / layout.windowWidth,
    );
    expect(fill).toBeCloseTo(1, 2);
    // Nothing needs scrolling.
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.windowWidth);
    expect(layout.scrollHeight).toBeLessThanOrEqual(layout.windowHeight);
}

// The distance from x to the nearest multiple of k.
function distanceFromMultiple(x: number, k: number): number {
    return Math.abs(x - Math.round(x / k) * k);
}

test("the page fills the window between the app bar and the page slider without scrolling, and is scaled again when the window is resized", { tag: "@webkit" }, async ({
    page,
}) => {
    // A wide window: the page's height is what limits it.
    await page.setViewportSize({ width: 1280, height: 720 });
    const player = new PlayerPage(page);
    await player.gotoBook(kA5Book);
    const wide = await readSettledLayout(page);
    expectPageToFitTheFreeSpace(wide);
    expect(wide.page.height).toBeCloseTo(wide.freeBottom - wide.freeTop, 0);

    // A tall, narrow window: now the page's width limits it, so the player
    // scales it again to the window's width.
    await page.setViewportSize({ width: 400, height: 900 });
    await expect
        .poll(async () => (await readLayout(page)).page.width)
        .not.toBeCloseTo(wide.page.width, 0);
    const narrow = await readSettledLayout(page);
    expectPageToFitTheFreeSpace(narrow);
    expect(narrow.page.width).toBeCloseTo(400, 0);

    // Back to a wide window of another size: scaled again to its height.
    await page.setViewportSize({ width: 1100, height: 600 });
    await expect
        .poll(async () => (await readLayout(page)).page.width)
        .not.toBeCloseTo(narrow.page.width, 0);
    const shorter = await readSettledLayout(page);
    expectPageToFitTheFreeSpace(shorter);
    expect(shorter.page.height).toBeCloseTo(
        shorter.freeBottom - shorter.freeTop,
        0,
    );
});

test.describe("roundPageWidthToNearestK and roundMarginToNearestK", () => {
    // In this window the player would show the page 330.7 pixels wide, 474.6
    // pixels from the left: a multiple of neither 8 nor 4.
    test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 720 });
    });

    test("without them, the page's width and left margin are not rounded", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kA5Book);
        const layout = await readSettledLayout(page);
        // So the two tests below, in the same window, would fail if the
        // player ignored the parameters.
        expect(distanceFromMultiple(layout.page.width, 8)).toBeGreaterThan(1);
        expect(distanceFromMultiple(layout.page.x, 4)).toBeGreaterThan(1);
    });

    test("roundPageWidthToNearestK makes the page's width a multiple of K, and it still fits the window", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kA5Book, { roundPageWidthToNearestK: "8" });
        const layout = await readSettledLayout(page);
        // The player rounds the page's whole-pixel width (offsetWidth) times
        // the scale, so the box that the browser lays out from the page's
        // exact width in millimetres can differ by a fraction of a pixel.
        expect(distanceFromMultiple(layout.page.width, 8)).toBeLessThan(0.1);
        expect(layout.page.y + layout.page.height).toBeLessThanOrEqual(
            layout.freeBottom + 0.5,
        );
        expect(layout.scrollHeight).toBeLessThanOrEqual(layout.windowHeight);
    });

    test("roundMarginToNearestK puts the page's left edge on a multiple of K", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kA5Book, { roundMarginToNearestK: "4" });
        const layout = await readSettledLayout(page);
        expect(distanceFromMultiple(layout.page.x, 4)).toBeLessThan(0.01);
        expectPageToFitTheFreeSpace(layout);
    });
});

test.describe("canvas elements keep their places on the page when it is scaled", () => {
    // BL-15140: the player keeps a book's own page size when it has canvas
    // elements, because they are placed in pixels and would move on the page
    // if the page's size changed under them. No test book is an A5 book with
    // canvas elements, so this one gets a canvas element added to its cover
    // (80 x 50 pixels, at 40, 30 in the cover picture) as it is served.
    test("in an A5 book, the page keeps its A5 size and the canvas element its place, in a wide and a narrow window", async ({
        page,
    }) => {
        await page.route(/multibook-target1\/index\.htm/, async (route) => {
            const response = await route.fetch();
            const html = (await response.text()).replace(
                '<div class="bloom-imageContainer" title="">',
                '<div class="bloom-imageContainer" title="">' +
                    '<div class="bloom-canvas-element" style="position: absolute; left: 40px; top: 30px; width: 80px; height: 50px; background-color: red;"></div>',
            );
            await route.fulfill({ response, body: html });
        });
        await page.setViewportSize({ width: 1280, height: 720 });
        const player = new PlayerPage(page);
        await player.gotoBook(kA5Book);
        const wide = await readSettledLayout(page);
        expect(wide.pageSizeClass).toBe("A5Portrait");
        // A5 is 148 x 210 mm.
        expect(wide.page.width / wide.page.height).toBeCloseTo(148 / 210, 2);
        expect(wide.canvasElements).toHaveLength(1);
        // The element is 80 pixels wide on a page 148 mm (559.4 pixels) wide,
        // as the book was made: the page was not given another size.
        const a5WidthInPixels = (148 * 96) / 25.4;
        expect(wide.canvasElements[0].width).toBeCloseTo(
            80 / a5WidthInPixels,
            3,
        );

        await page.setViewportSize({ width: 500, height: 900 });
        await expect
            .poll(async () => (await readLayout(page)).page.width)
            .not.toBeCloseTo(wide.page.width, 0);
        const narrow = await readSettledLayout(page);
        expect(narrow.pageSizeClass).toBe("A5Portrait");
        expectSamePlaces(narrow.canvasElements, wide.canvasElements);
    });

    test("in a game, every canvas element keeps its place on the page in a wide and a narrow window", async ({
        page,
    }) => {
        await page.setViewportSize({ width: 1280, height: 720 });
        const player = new PlayerPage(page);
        // Page 2 of this book is a drag game made of canvas elements.
        await player.gotoBook(
            "/testBooks/Bloom 6.6 Games/Bloom 6.6 Games.htm",
            {
                "start-page": "2",
            },
        );
        const wide = await readSettledLayout(page);
        expect(wide.canvasElements.length).toBeGreaterThan(2);

        await page.setViewportSize({ width: 600, height: 900 });
        await expect
            .poll(async () => (await readLayout(page)).page.width)
            .not.toBeCloseTo(wide.page.width, 0);
        const narrow = await readSettledLayout(page);
        expect(narrow.pageSizeClass).toBe(wide.pageSizeClass);
        expectSamePlaces(narrow.canvasElements, wide.canvasElements);
    });
});

function expectSamePlaces(
    actual: Layout["canvasElements"],
    expected: Layout["canvasElements"],
) {
    expect(actual).toHaveLength(expected.length);
    actual.forEach((box, i) => {
        expect(box.x).toBeCloseTo(expected[i].x, 3);
        expect(box.y).toBeCloseTo(expected[i].y, 3);
        expect(box.width).toBeCloseTo(expected[i].width, 3);
        expect(box.height).toBeCloseTo(expected[i].height, 3);
    });
}

// COVERAGE.md row 16.3 (BL-9296, BL-7448). iOS can report a huge width for a
// document that holds the player's transformed slides, so on an iPhone, iPad or
// iPod getWindowSize (bloom-player-controls.tsx) takes the player out of the
// document while it reads the window's size, and puts it back. It decides that
// from navigator.platform, which Playwright's WebKit on Windows reports as
// "Win32" even with an iPhone's user agent, so each test gives the page the
// device's platform. These tests check that, on that path, the page still
// fills the phone's or tablet's window and the player is back in the
// document; Playwright's WebKit does not have the width bug itself.
const kAppleDevices = [
    { device: "iPhone 13", platform: "iPhone" },
    { device: "iPad (gen 7)", platform: "iPad" },
] as const;

for (const { device, platform } of kAppleDevices) {
    test.describe(`on an ${platform}`, { tag: "@webkit" }, () => {
        // A test group may not choose the browser, so this leaves out the
        // device's defaultBrowserType: the project chooses it.
        const { defaultBrowserType: _browser, ...screen } = devices[device];
        test.use(screen);

        test.beforeEach(async ({ page }) => {
            await page.addInitScript((devicePlatform) => {
                Object.defineProperty(Navigator.prototype, "platform", {
                    get: () => devicePlatform,
                });
            }, platform);
        });

        // bloomplayer.htm has no viewport meta tag, so a phone's browser lays
        // the page out in its default wide window (980 pixels in WebKit), and
        // "the window" here is that one: window.innerWidth, not the screen's.
        test(`the page fits the window of an ${platform}, held upright and turned on its side`, async ({
            page,
        }) => {
            const player = new PlayerPage(page);
            await player.gotoBook(kA5Book);
            expect(await page.evaluate(() => navigator.platform)).toBe(
                platform,
            );
            const upright = await readSettledLayout(page);
            expectPageToFitTheFreeSpace(upright);
            await expect(page.locator(".bloomPlayer")).toHaveCount(1);

            // Turned on its side: the page is scaled again, to fit the window
            // that it now has.
            await page.setViewportSize({
                width: screen.viewport.height,
                height: screen.viewport.width,
            });
            await expect
                .poll(async () => (await readLayout(page)).page.width)
                .not.toBeCloseTo(upright.page.width, 0);
            const sideways = await readSettledLayout(page);
            expectPageToFitTheFreeSpace(sideways);
            await expect(page.locator(".bloomPlayer")).toHaveCount(1);
        });
    });
}
