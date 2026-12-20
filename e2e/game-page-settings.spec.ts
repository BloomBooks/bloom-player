import { expect, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// A game page's settings (data-game-settings, src/shared/gamePageSettings.ts) change which buttons
// its Wrong screen and its finished page show. The unit tests check the classes and buttons that the
// drag code puts on the page; this checks that the player's stylesheet really shows and hides the
// buttons over the book's own Games.css, which shows Try Again and Show Answer on every Wrong
// screen, and that Next turns the page.
//
// The fixture is the "drag and drop games" book. Page index 3 is a Drag Images to Targets page whose
// pieces start away from their targets, so a Check without moving anything is a wrong answer. Each
// test serves the book with settings added to that page.

const kBook = "/testBooks/drag and drop games/index.htm";
const kDragImagesPageIndex = "3";
const kDragImagesPageId = "4bdb4c95-1e32-4e3c-9f19-97c63cda766f";
// The Drag Letters to Targets page, index 1, which a setting names as where Next goes.
const kDragLettersPageId = "40432e4e-5431-4bb8-a420-d42156340b0d";

async function openDragImagesPageWithSettings(
    page: Page,
    settings: object | undefined,
): Promise<PlayerPage> {
    if (settings) {
        await page.route(
            (url) =>
                decodeURIComponent(url.pathname).endsWith(
                    "/drag and drop games/index.htm",
                ),
            async (route) => {
                const response = await route.fetch();
                const html = await response.text();
                const pageIdAttribute = `id="${kDragImagesPageId}"`;
                expect(html).toContain(pageIdAttribute);
                await route.fulfill({
                    response,
                    body: html.replace(
                        pageIdAttribute,
                        `${pageIdAttribute} data-game-settings='${JSON.stringify(settings)}'`,
                    ),
                });
            },
        );
    }
    const player = new PlayerPage(page);
    await player.gotoBook(kBook, { "start-page": kDragImagesPageIndex });
    await expect(
        page.locator(".swiper-slide-active .bloom-page"),
    ).toHaveAttribute("id", kDragImagesPageId);
    return player;
}

function buttonsOfShownPage(page: Page) {
    const shownPage = page.locator(".swiper-slide-active .bloom-page");
    return {
        check: shownPage.locator(".check-button"),
        tryAgain: shownPage.locator(".try-again-button"),
        showAnswer: shownPage.locator(".show-correct-button"),
        next: shownPage.locator(".game-next-button"),
        playAgain: shownPage.locator(".game-play-again-button"),
    };
}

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

    await buttons.check.click();
    await expect(buttons.tryAgain).toBeVisible();
    await expect(buttons.next).toHaveCount(0);
    await buttons.tryAgain.click();
    await buttons.check.click();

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
    await buttons.check.click();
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
