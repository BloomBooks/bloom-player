import { expect, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// A reader who clicks Next again before the previous page turn is over must
// land on a page that shows its content (BL-17188). The player gives a slide
// its page only when the slide is within one of the current page, so a second
// turn reaches a slide that has content only if the first turn moved the
// current page along.
//
// multibook-target1's pages, in order: front cover (0), inside front cover (1),
// title page (2), credits (3), the crab content page (4), inside back cover (5),
// outside back cover (6).
const kBook = "/testBooks/multibook-target1/index.htm";

// After the startup window, each turn moves the current page along as it
// starts, so this test guards the ordinary quick double click; the next test
// is the one that the code before BL-17177's fix failed.
test("a second Next during a page turn lands on a page with its content", async ({
    page,
}) => {
    const player = new PlayerPage(page);
    await player.gotoBook(kBook);
    await expect(player.activePage()).toHaveClass(/outsideFrontCover/);

    // The second click usually goes in while the first 300 ms turn is still
    // animating; the page must have its content either way.
    await player.nextButton().click();
    await player.nextButton().click();

    await expect(player.activePage()).toHaveClass(/titlePage/);
    await expect(player.activePage()).toBeVisible();
});

// Bloom's BloomPUB preview met this when the two turns came in the player's
// 500ms startup window, where page turns start nothing on the new page. The
// test holds the player's clock still so that both turns are certain to land
// inside the window, then lets the window end.
test("two Nexts during the player's startup window land on a page with its content", async ({
    page,
}) => {
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 60_000));
    const player = new PlayerPage(page);
    await player.openBook(kBook);
    await expect(
        player.activePage(),
        "test setup: the book should open on its cover",
    ).toHaveClass(/outsideFrontCover/);

    await player.nextButton().click();
    await player.nextButton().click();

    await page.clock.runFor(2000);
    await expect(
        player.activePage(),
        "The title page that the reader turned to should show its content once the startup window ends",
    ).toHaveClass(/titlePage/);
    await expect(player.activePage()).toBeVisible();
});
