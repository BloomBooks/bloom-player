import { expect, Page, test } from "@playwright/test";
import {
    buttonsOfShownPage,
    pressButton,
    kDragImagesPageId,
    kDragLettersPageId,
    kGameBook,
    serveBookWithChanges,
} from "./gameBook";
import { PlayerPage } from "./playerPage";

// A game with a menu: the cover of the book is made the menu, and the pages up to Drag Images to Targets are its levels,
// which keep the reader until they are finished.

const kMenuPageId = "4fe6269f-9d3d-4528-8b5e-027288ae7ada";
const kSortSentencePageId = "b973a737-4c19-4a0d-b69b-77032f32bfd3";
const kPageAfterGameId = "1d9c56aa-f630-48b2-8269-d5ed8213c96a";

async function openGameWithMenu(
    page: Page,
    startPageId = kMenuPageId,
): Promise<PlayerPage> {
    const settings = `data-game-settings='{"keepPlayerOnPageUntilFinished":true}'`;
    const inGame = (id: string, more: string): [string, string] => [
        `id="${id}"`,
        `id="${id}" data-game="g" ${more}`,
    ];
    const button = (id: string, attributes: string) =>
        `<div id="${id}" class="bloom-canvas-element bloom-canvas-button" ${attributes} style="position:absolute;z-index:9999;top:200px;left:100px;width:60px;height:60px"></div>`;
    await serveBookWithChanges(page, kGameBook, [
        inGame(kMenuPageId, ""),
        inGame(kDragLettersPageId, settings),
        inGame(kSortSentencePageId, settings),
        inGame(kDragImagesPageId, settings),
        // The first margin box of the book is that of the menu.
        [
            `class="marginBox">`,
            `class="marginBox">${button("play", `data-href="#${kDragImagesPageId}"`)}`,
        ],
        [`id="${kPageAfterGameId}"`, `id="${kPageAfterGameId}" data-game="g"`],
    ]);
    const player = new PlayerPage(page);
    await player.gotoBook(kGameBook, {
        "start-page": startPageId === kMenuPageId ? "0" : "4",
    });
    await player.waitForPlayerToSettle();
    await expect(player.activePage()).toHaveAttribute("id", startPageId);
    return player;
}

test("a button of the menu starts a level, and the X of the level goes back to the menu", async ({
    page,
}) => {
    const player = await openGameWithMenu(page);
    await player.activePage().locator("#play").click();
    await expect(player.activePage()).toHaveAttribute("id", kDragImagesPageId);
    await player.activePage().locator(".game-exit-button").click();
    await expect(player.activePage()).toHaveAttribute("id", kMenuPageId);
});

test("turning the page from the menu goes past the whole game, and turning back goes to the menu", async ({
    page,
}) => {
    const player = await openGameWithMenu(page);
    await player.nextButton().click();
    await expect(player.activePage()).toHaveAttribute("data-index", "5");
    await player.prevButton().click();
    await expect(player.activePage()).toHaveAttribute("id", kMenuPageId);
});

test("the arrow of a finished level goes past the game, and its own Next goes to the next page of the game", async ({
    page,
}) => {
    const player = await openGameWithMenu(page);
    for (const useArrow of [true, false]) {
        await player.activePage().locator("#play").click();
        const level = player.activePage();
        await expect(level).toHaveAttribute("id", kDragImagesPageId);
        await pressButton(buttonsOfShownPage(page).check);
        await pressButton(buttonsOfShownPage(page).showAnswer);
        const next = level.locator(".game-next-button");
        await expect(next).toBeVisible();
        if (useArrow) {
            await player.nextButton().click();
            await expect(player.activePage()).toHaveAttribute(
                "data-index",
                "5",
            );
            await player.prevButton().click();
            await expect(player.activePage()).toHaveAttribute(
                "id",
                kMenuPageId,
            );
        } else {
            await pressButton(next);
            await expect(player.activePage()).toHaveAttribute(
                "id",
                kPageAfterGameId,
            );
        }
    }
});

test("the Menu button goes to the menu, and a press on it that moves turns no page", async ({
    page,
}) => {
    const player = await openGameWithMenu(page, kPageAfterGameId);
    await player
        .activePage()
        .locator(".marginBox")
        .evaluate((box) => {
            box.insertAdjacentHTML(
                "beforeend",
                `<div id="menu" data-game-button="menu" class="bloom-canvas-element bloom-canvas-button" style="position:absolute;z-index:9999;top:200px;left:100px;width:60px;height:60px"></div>`,
            );
        });
    const menu = player.activePage().locator("#menu");
    const box = (await menu.boundingBox())!;
    const y = box.y + 10;
    await page.mouse.move(box.x + 10, y);
    await page.mouse.down();
    await page.mouse.move(box.x - 200, y, { steps: 8 });
    await page.mouse.up();
    await expect(player.activePage()).toHaveAttribute("id", kPageAfterGameId);
    await menu.click();
    await expect(player.activePage()).toHaveAttribute("id", kMenuPageId);
});
