import { expect, Locator, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// Ways to turn pages other than the Next and Previous buttons (which
// navigation.spec.ts tests), and how a right-to-left book turns its pages.
//
// multibook-target1's pages, in order: front cover (0), inside front cover (1),
// title page (2), credits (3), the crab content page (4), inside back cover (5),
// outside back cover (6). Only the crab page has a page number printed on it:
// "1". rtl-book is the same book, marked right-to-left (isRtl in meta.json).

const kLtrBook = "/testBooks/multibook-target1/index.htm";
const kRtlBook = "/testBooks/rtl-book/index.htm";

async function openOnCover(bookUrl: string, player: PlayerPage) {
    await player.gotoBook(bookUrl);
    await expect(
        player.activePage(),
        "test setup: the book should open on its cover",
    ).toHaveClass(/outsideFrontCover/);
}

async function centerX(locator: Locator): Promise<number> {
    const box = await locator.boundingBox();
    if (!box) throw new Error("the element has no box");
    return box.x + box.width / 2;
}

test.describe("on a touch screen", { tag: "@webkit" }, () => {
    test.use({ hasTouch: true });

    test("a swipe to the left turns to the next page, and one to the right turns back", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await openOnCover(kLtrBook, player);

        await player.swipeFrom(player.activePage(), "left");
        await expect(player.activePage()).toHaveClass(/insideFrontCover/);

        await player.waitForPlayerToSettle();
        await player.swipeFrom(player.activePage(), "left");
        await expect(player.activePage()).toHaveClass(/titlePage/);

        await player.waitForPlayerToSettle();
        await player.swipeFrom(player.activePage(), "right");
        await expect(player.activePage()).toHaveClass(/insideFrontCover/);
    });

    test("the player hides the Next and Previous buttons", async ({ page }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kLtrBook, { "start-page": "2" });
        await expect(
            player.activePage(),
            "test setup: the book should open on its title page, where both buttons work",
        ).toHaveClass(/titlePage/);

        await expect(player.nextButton()).toBeHidden();
        await expect(player.prevButton()).toBeHidden();
    });

    test("in a right-to-left book, a swipe to the right turns to the next page", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await openOnCover(kRtlBook, player);

        await player.swipeFrom(player.activePage(), "right");
        await expect(player.activePage()).toHaveClass(/insideFrontCover/);

        await player.waitForPlayerToSettle();
        await player.swipeFrom(player.activePage(), "left");
        await expect(player.activePage()).toHaveClass(/outsideFrontCover/);
    });
});

test("without a touch screen, the player shows the Next and Previous buttons", async ({
    page,
}) => {
    const player = new PlayerPage(page);
    await player.gotoBook(kLtrBook, { "start-page": "2" });
    await expect(
        player.activePage(),
        "test setup: the book should open on its title page",
    ).toHaveClass(/titlePage/);

    await expect(player.nextButton()).toBeVisible();
    await expect(player.prevButton()).toBeVisible();
});

test("the arrow keys turn pages, and Home and End go to the first and last page", async ({
    page,
}) => {
    const player = new PlayerPage(page);
    await openOnCover(kLtrBook, player);

    await page.keyboard.press("ArrowRight");
    await expect(player.activePage()).toHaveClass(/insideFrontCover/);

    await player.waitForPlayerToSettle();
    await page.keyboard.press("ArrowRight");
    await expect(player.activePage()).toHaveClass(/titlePage/);

    await player.waitForPlayerToSettle();
    await page.keyboard.press("ArrowLeft");
    await expect(player.activePage()).toHaveClass(/insideFrontCover/);

    await player.waitForPlayerToSettle();
    await page.keyboard.press("End");
    await expect(player.activePage()).toHaveClass(/outsideBackCover/);
    await player.shouldSeePageText("This is the back cover of the green book");

    await player.waitForPlayerToSettle();
    await page.keyboard.press("Home");
    await expect(player.activePage()).toHaveClass(/outsideFrontCover/);
});

test("the page slider's label is the page number printed on the page, not the page's position", async ({
    page,
}) => {
    const player = new PlayerPage(page);
    await openOnCover(kLtrBook, player);

    // The cover has no page number, so the label is empty.
    await expect(player.pageSliderKnob()).toHaveAttribute("aria-valuenow", "1");
    await expect(player.pageSliderLabel()).toHaveText("");

    // The crab page is the fifth page of the book, and the first numbered one.
    await player.gotoBook(kLtrBook, { "start-page": "4" });
    await player.shouldSeePageText("This is the crab page the green book");
    await expect(player.activePage()).toHaveAttribute("data-page-number", "1");
    await expect(player.pageSliderKnob()).toHaveAttribute("aria-valuenow", "5");
    await expect(player.pageSliderLabel()).toHaveText("1");

    // The label follows a page turn to a page with no number.
    await player.goToNextPage();
    await expect(player.activePage()).toHaveClass(/insideBackCover/);
    await expect(player.pageSliderKnob()).toHaveAttribute("aria-valuenow", "6");
    await expect(player.pageSliderLabel()).toHaveText("");
});

test.describe("a right-to-left book", () => {
    test("puts Next on the left and the next page to the left of the one showing", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kRtlBook, { "start-page": "2" });
        await expect(
            player.activePage(),
            "test setup: the book should open on its title page, where both buttons show",
        ).toHaveClass(/titlePage/);

        expect(
            await centerX(player.nextButton()),
            "Next should be left of Previous",
        ).toBeLessThan(await centerX(player.prevButton()));

        // Swiper keeps the neighboring slides in the DOM: the next slide is
        // laid out to the left of the active one, and the previous to its right.
        const active = await centerX(page.locator(".swiper-slide-active"));
        expect(
            await centerX(page.locator(".swiper-slide-next")),
            "the next page should lie to the left of the page showing",
        ).toBeLessThan(active);
        expect(
            await centerX(page.locator(".swiper-slide-prev")),
            "the previous page should lie to the right of the page showing",
        ).toBeGreaterThan(active);

        await player.goToNextPage();
        await expect(player.activePage()).toHaveClass(/credits/);
        await player.goToPreviousPage();
        await expect(player.activePage()).toHaveClass(/titlePage/);
    });

    test("turns to the next page on the Left arrow key", async ({ page }) => {
        const player = new PlayerPage(page);
        await openOnCover(kRtlBook, player);

        await page.keyboard.press("ArrowLeft");
        await expect(player.activePage()).toHaveClass(/insideFrontCover/);

        await player.waitForPlayerToSettle();
        await page.keyboard.press("ArrowRight");
        await expect(player.activePage()).toHaveClass(/outsideFrontCover/);
    });

    test("has its page slider start at the right", async ({ page }) => {
        const player = new PlayerPage(page);
        await openOnCover(kRtlBook, player);

        const bar = await player.pageSlider().boundingBox();
        if (!bar) throw new Error("the page slider has no box");
        expect(
            await centerX(player.pageSliderKnob()),
            "on the cover, the knob should be at the right end of the bar",
        ).toBeGreaterThan(bar.x + bar.width * 0.9);

        // Clicking the left end of the bar goes to the last page.
        await page.mouse.click(bar.x + 2, bar.y + bar.height / 2);
        await expect(player.activePage()).toHaveClass(/outsideBackCover/);
    });
});
