import { expect, Locator, Page } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// The "drag and drop games" test book, served with game page settings (data-game-settings,
// src/shared/gamePageSettings.ts) added to one of its pages.
//
// Page index 3 is a Drag Images to Targets page whose pieces start away from their targets, so a
// Check without moving anything is a wrong answer.

export const kGameBook = "/testBooks/drag and drop games/index.htm";
export const kDragImagesPageIndex = "3";
export const kDragImagesPageId = "4bdb4c95-1e32-4e3c-9f19-97c63cda766f";
// The Drag Letters to Targets page, index 1.
export const kDragLettersPageId = "40432e4e-5431-4bb8-a420-d42156340b0d";

// Opens the book at the Drag Images to Targets page, with these settings on that page, or with
// none when settings is undefined.
export async function openDragImagesPageWithSettings(
    page: Page,
    settings: object | undefined,
): Promise<PlayerPage> {
    const pageIdAttribute = `id="${kDragImagesPageId}"`;
    return openDragImagesPage(
        page,
        settings
            ? [
                  [
                      pageIdAttribute,
                      `${pageIdAttribute} data-game-settings='${JSON.stringify(settings)}'`,
                  ],
              ]
            : [],
    );
}

// Opens the book at the Drag Images to Targets page, serving the book with each [text, new text]
// change made; each text must be in the book.
export async function openDragImagesPage(
    page: Page,
    changes: [string, string][],
): Promise<PlayerPage> {
    if (changes.length) await serveBookWithChanges(page, kGameBook, changes);
    const player = new PlayerPage(page);
    await player.gotoBook(kGameBook, { "start-page": kDragImagesPageIndex });
    await expect(player.activePage()).toHaveAttribute("id", kDragImagesPageId);
    return player;
}

// Serves the book at bookUrl with each [text, new text] change made; each text must be in the book.
export async function serveBookWithChanges(
    page: Page,
    bookUrl: string,
    changes: [string, string][],
): Promise<void> {
    await page.route(
        (url) => decodeURIComponent(url.pathname).endsWith(bookUrl),
        async (route) => {
            const response = await route.fetch();
            let html = await response.text();
            for (const [text, newText] of changes) {
                expect(html).toContain(text);
                html = html.replace(text, newText);
            }
            await route.fulfill({ response, body: html });
        },
    );
}

// The game buttons of the page that the player shows.
export function buttonsOfShownPage(page: Page) {
    const shownPage = page.locator(".swiper-slide-active .bloom-page");
    return {
        check: shownPage.locator(".check-button"),
        tryAgain: shownPage.locator(".try-again-button"),
        showAnswer: shownPage.locator(".show-correct-button"),
        next: shownPage.locator(".game-next-button"),
        playAgain: shownPage.locator(".game-play-again-button"),
    };
}

// Presses a button of a game page as a reader does who has seen it: the buttons do nothing for a moment after they
// come (src/shared/doubleTap.ts).
export async function pressButton(button: Locator): Promise<void> {
    await expect(button).toBeVisible();
    await expect(button).not.toHaveAttribute("data-waits");
    await button.click();
}

// On the Drag Images to Targets page, drags the first piece onto the target of another with the real
// mouse, and presses Check.
export async function giveWrongAnswer(page: Page): Promise<void> {
    await dragPieceToTarget(page, 0, "wrong");
    await pressButton(buttonsOfShownPage(page).check);
}

// Drags one of the pieces of the page that the player shows onto its own target, or onto that of another
// piece, with the real mouse.
export async function dragPieceToTarget(
    page: Page,
    index: number,
    which: "right" | "wrong",
): Promise<void> {
    const shownPage = page.locator(".swiper-slide-active .bloom-page");
    const piece = shownPage.locator("[data-draggable-id]").nth(index);
    const id = await piece.getAttribute("data-draggable-id");
    const target = shownPage
        .locator(
            which === "right"
                ? `[data-target-of="${id}"]`
                : `[data-target-of]:not([data-target-of="${id}"])`,
        )
        .first();
    const from = (await piece.boundingBox())!;
    const to = (await target.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
        steps: 8,
    });
    await page.mouse.up();
}
