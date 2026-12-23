import { expect, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// The most basic end-to-end check: the built player loads a book from a folder
// of files and displays its first page, without throwing.

test("loads a book and shows its cover", async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on("pageerror", (error) => pageErrors.push(error));

    const player = new PlayerPage(page);
    await player.gotoBook("/testBooks/multibook-target1/index.htm");
    await player.shouldShowAPage();
    await player.shouldSeePageText("multibook-target1");

    expect(pageErrors).toEqual([]);
});

test.describe("in a browser that calls itself HeadlessChrome", () => {
    // The page-turn buttons lie over the page in this window, which is when the player looks for the
    // version of Chrome.
    test.use({
        userAgent:
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/140.0.0.0 Safari/537.36",
        viewport: { width: 1024, height: 768 },
    });

    test("a book shows and turns", async ({ page }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(
            "/testBooks/multiple-choice-games/multiple-choice-games.htm",
        );
        const cover = await player.activePage().getAttribute("id");
        await player.goToNextPage();
        await expect(player.activePage()).not.toHaveAttribute("id", cover!);
    });
});
