import { expect, Page, test } from "@playwright/test";
import {
    buttonsOfShownPage,
    giveWrongAnswer,
    kDragImagesPageId,
    openDragImagesPageWithSettings,
    pressButton,
} from "./gameBook";

// A game page whose settings ask for keepPlayerOnPageUntilFinished keeps the player on it until it
// is finished: the page-turn buttons and the keys (arrows, Home, End) turn no page, and once the
// page is finished, both the page-turn buttons and the page's own Next work. The page chooser turns
// pages all the time, so that someone can look through the book without playing every game. A swipe on a game page already turns no page (the drag code takes the pointer),
// with or without the setting.
//
// Swiper moves its active-slide class as soon as it starts to turn a page, so checking the shown
// page straight after a blocked try is enough to see that no turn began. The player hides a
// disabled page-turn button, so the tests send its click event straight to it.

// The bar under the page that shows the page number and takes the reader to a page.
const pageChooser = (page: Page) =>
    page.locator("#pageNumberControl .MuiSlider-root");

test("a game page that keeps the player turns no page until Show Answer finishes it", async ({
    page,
}) => {
    const player = await openDragImagesPageWithSettings(page, {
        keepPlayerOnPageUntilFinished: true,
    });
    const buttons = buttonsOfShownPage(page);
    await player.waitForPlayerToSettle();

    await expect(player.nextButton()).toBeHidden();
    await expect(player.prevButton()).toBeHidden();
    await player.nextButton().dispatchEvent("click");
    await player.prevButton().dispatchEvent("click");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Home");
    await page.keyboard.press("End");
    await expect(player.activePage()).toHaveAttribute("id", kDragImagesPageId);

    // A wrong answer does not finish the page.
    await pressButton(buttons.check);
    await expect(buttons.showAnswer).toBeVisible();
    await player.nextButton().dispatchEvent("click");
    await expect(player.activePage()).toHaveAttribute("id", kDragImagesPageId);

    await pressButton(buttons.showAnswer);

    await expect(player.nextButton()).toBeVisible();
    await player.nextButton().click();
    await expect(player.activePage()).not.toHaveAttribute(
        "id",
        kDragImagesPageId,
    );
});

for (const { direction, x } of [
    { direction: "back", x: 0 },
    { direction: "ahead", x: 1 },
])
    test(`the page chooser goes ${direction} from a game page that keeps the player`, async ({
        page,
    }) => {
        const player = await openDragImagesPageWithSettings(page, {
            keepPlayerOnPageUntilFinished: true,
        });
        await player.waitForPlayerToSettle();
        await expect(player.nextButton()).toBeHidden();
        await expect(pageChooser(page)).not.toHaveClass(/Mui-disabled/);

        const { width, height } = (await pageChooser(page).boundingBox())!;
        await pageChooser(page).click({
            position: { x: x * (width - 1), y: height / 2 },
        });

        await expect(player.activePage()).toHaveClass(
            x === 0 ? /outsideFrontCover/ : /outsideBackCover/,
        );
        // The page that shows now keeps nobody.
        await expect(
            x === 0 ? player.nextButton() : player.prevButton(),
        ).toBeVisible();
    });

test("the page's own Next turns the page once the last try finishes it", async ({
    page,
}) => {
    const player = await openDragImagesPageWithSettings(page, {
        keepPlayerOnPageUntilFinished: true,
        allowTriesPerTask: 1,
    });
    const buttons = buttonsOfShownPage(page);
    await player.waitForPlayerToSettle();

    await giveWrongAnswer(page);
    await pressButton(buttons.next);

    await expect(player.activePage()).not.toHaveAttribute(
        "id",
        kDragImagesPageId,
    );
});

test("Play again keeps the player on the page again", async ({ page }) => {
    const player = await openDragImagesPageWithSettings(page, {
        keepPlayerOnPageUntilFinished: true,
        allowTriesPerTask: 1,
    });
    const buttons = buttonsOfShownPage(page);
    await player.waitForPlayerToSettle();
    await giveWrongAnswer(page);
    await expect(player.nextButton()).toBeVisible();

    await pressButton(buttons.playAgain);

    await expect(player.nextButton()).toBeHidden();
    await player.nextButton().dispatchEvent("click");
    await expect(player.activePage()).toHaveAttribute("id", kDragImagesPageId);
});

test("a game page without the setting lets the player turn the page before it is finished, as before", async ({
    page,
}) => {
    const player = await openDragImagesPageWithSettings(page, undefined);
    await player.waitForPlayerToSettle();

    await expect(player.nextButton()).toBeVisible();
    await player.nextButton().click();

    await expect(player.activePage()).not.toHaveAttribute(
        "id",
        kDragImagesPageId,
    );
});
