import { expect, test } from "@playwright/test";
import {
    buttonsOfShownPage,
    dragPieceToTarget,
    giveWrongAnswer,
    kDragLettersPageId,
    openDragImagesPageWithSettings,
    pressButton,
} from "./gameBook";

// A game page's settings (data-game-settings, src/shared/gamePageSettings.ts) change which buttons
// its Wrong screen and its finished page show. The unit tests check the classes and buttons that the
// drag code puts on the page; this checks that the player's stylesheet really shows and hides the
// buttons over the book's own Games.css, which shows Try Again and Show Answer on every Wrong
// screen, and that Next turns the page.
//
// Each test serves the "drag and drop games" book with settings added to its Drag Images to
// Targets page (gameBook.ts).

test("a game page with no settings shows Try Again and Show Answer on a wrong answer, as before", async ({
    page,
}) => {
    await openDragImagesPageWithSettings(page, undefined);
    const buttons = buttonsOfShownPage(page);

    await pressButton(buttons.check);

    await expect(buttons.tryAgain).toBeVisible();
    await expect(buttons.showAnswer).toBeVisible();
    await expect(buttons.next).toHaveCount(0);

    await pressButton(buttons.showAnswer);
    await expect(buttons.next).toHaveCount(0);
    await expect(buttons.playAgain).toHaveCount(0);
});

test("when the tries run out, Next and Play again take the places of Try Again and Show Answer, and Next goes to the named page", async ({
    page,
}) => {
    await openDragImagesPageWithSettings(page, {
        allowTriesPerTask: 2,
        goToPageWhenFinished: kDragLettersPageId,
    });
    const buttons = buttonsOfShownPage(page);

    await giveWrongAnswer(page);
    await expect(buttons.tryAgain).toBeVisible();
    await expect(buttons.next).toHaveCount(0);
    await pressButton(buttons.tryAgain);
    await giveWrongAnswer(page);

    await expect(buttons.tryAgain).toBeHidden();
    await expect(buttons.showAnswer).toBeHidden();
    await expect(buttons.next).toBeVisible();
    await expect(buttons.next).toHaveText("Next");
    await expect(buttons.playAgain).toBeVisible();

    await pressButton(buttons.next);

    await expect(
        page.locator(".swiper-slide-active .bloom-page"),
    ).toHaveAttribute("id", kDragLettersPageId);
});

test("Play again brings back Check, with no tries used", async ({ page }) => {
    await openDragImagesPageWithSettings(page, { allowTriesPerTask: 1 });
    const buttons = buttonsOfShownPage(page);
    await giveWrongAnswer(page);
    await expect(buttons.playAgain).toBeVisible();

    await pressButton(buttons.playAgain);

    await expect(buttons.check).toBeVisible();
    await expect(buttons.next).toHaveCount(0);
    await expect(buttons.playAgain).toHaveCount(0);
});

test("a page whose settings do not offer Show Answer shows only Try Again on a wrong answer", async ({
    page,
}) => {
    await openDragImagesPageWithSettings(page, { offerShowAnswer: false });
    const buttons = buttonsOfShownPage(page);

    await pressButton(buttons.check);

    await expect(buttons.tryAgain).toBeVisible();
    await expect(buttons.showAnswer).toBeHidden();
});

test("without Check, a wrong piece goes back, right ones stay, and the last one finishes the page", async ({
    page,
}, testInfo) => {
    await openDragImagesPageWithSettings(page, { showCheckButton: false });
    const { check } = buttonsOfShownPage(page);
    const shownPage = page.locator(".swiper-slide-active .bloom-page");
    const pieces = shownPage.locator("[data-draggable-id]");
    const wrapper = shownPage.locator("..");
    await expect(check).toBeHidden();

    const start = (await pieces.first().boundingBox())!;
    await dragPieceToTarget(page, 0, "wrong");
    // The player puts a piece back to the nearest pixel.
    const back = (await pieces.first().boundingBox())!;
    expect(Math.abs(back.x - start.x)).toBeLessThan(2);
    expect(Math.abs(back.y - start.y)).toBeLessThan(2);
    await expect(wrapper).not.toHaveClass(/drag-activity-wrong/);

    const count = await pieces.count();
    for (let i = 0; i < count; i++) {
        await expect(wrapper).not.toHaveClass(/drag-activity-correct/);
        await dragPieceToTarget(page, i, "right");
        if (i === 0)
            await page.screenshot({
                path: testInfo.outputPath("one-placed.png"),
            });
    }
    await expect(wrapper).toHaveClass(/drag-activity-correct/);
    await page.screenshot({ path: testInfo.outputPath("finished.png") });
});

test("without Check and with one try, the first wrong piece ends the page", async ({
    page,
}, testInfo) => {
    await openDragImagesPageWithSettings(page, {
        showCheckButton: false,
        allowTriesPerTask: 1,
    });
    const buttons = buttonsOfShownPage(page);

    await dragPieceToTarget(page, 0, "wrong");

    await expect(buttons.next).toBeVisible();
    await expect(buttons.tryAgain).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath("over.png") });
    await pressButton(buttons.playAgain);
    await expect(buttons.next).toHaveCount(0);
    await expect(buttons.check).toBeHidden();
});
