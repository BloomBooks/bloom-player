import { expect, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// What a host that shows bloom-player in a phone's WebView (Bloom Reader,
// Reading App Builder's apps, BloomReader-Lite) relies on bloom-player's own
// page to get right.

// A book made with Bloom 4.0 (2017). Its previewMode.css has
// `button { display: none !important; }`, meant for the book's own pages.
const kBloom4Book =
    "/testBooks/Bloom4.0-moon-and-cap/The Moon and the Cap.htm";

test("a book's CSS does not hide the player's own buttons", async ({
    page,
}) => {
    const player = new PlayerPage(page);
    await player.gotoBook(kBloom4Book);

    await expect(
        player.playPauseButton(),
        "The book's `button { display: none !important }` should apply only to its pages, not to the control bar",
    ).toBeVisible();
    await expect(player.languageMenuButton()).toBeVisible();
});

test.describe("on a phone", () => {
    // isMobile makes Chromium lay the page out the way a phone's WebView
    // does: as wide as the page's viewport meta tag says, or 980 pixels wide
    // without one (see src/bloomplayer.htm).
    test.use({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
    });

    test("the player lays out as wide as the phone's screen", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kBloom4Book);

        expect(await page.evaluate(() => window.innerWidth)).toBe(390);
    });
});
