import { expect, test } from "@playwright/test";
import {
    buttonsOfShownPage,
    giveWrongAnswer,
    kDragLettersPageId,
    openDragImagesPageWithSettings,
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

    await buttons.check.click();

    await expect(buttons.tryAgain).toBeVisible();
    await expect(buttons.showAnswer).toBeVisible();
    await expect(buttons.next).toHaveCount(0);

    await buttons.showAnswer.click();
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
    await buttons.tryAgain.click();
    await giveWrongAnswer(page);

    await expect(buttons.tryAgain).toBeHidden();
    await expect(buttons.showAnswer).toBeHidden();
    await expect(buttons.next).toBeVisible();
    await expect(buttons.next).toHaveText("Next");
    await expect(buttons.playAgain).toBeVisible();

    await buttons.next.click();

    await expect(
        page.locator(".swiper-slide-active .bloom-page"),
    ).toHaveAttribute("id", kDragLettersPageId);
});

test("Play again brings back Check, with no tries used", async ({ page }) => {
    await openDragImagesPageWithSettings(page, { allowTriesPerTask: 1 });
    const buttons = buttonsOfShownPage(page);
    await giveWrongAnswer(page);
    await expect(buttons.playAgain).toBeVisible();

    await buttons.playAgain.click();

    await expect(buttons.check).toBeVisible();
    await expect(buttons.next).toHaveCount(0);
    await expect(buttons.playAgain).toHaveCount(0);
});

test("a page whose settings do not offer Show Answer shows only Try Again on a wrong answer", async ({
    page,
}) => {
    await openDragImagesPageWithSettings(page, { offerShowAnswer: false });
    const buttons = buttonsOfShownPage(page);

    await buttons.check.click();

    await expect(buttons.tryAgain).toBeVisible();
    await expect(buttons.showAnswer).toBeHidden();
});
