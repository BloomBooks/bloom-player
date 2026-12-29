import { expect, Page, test } from "@playwright/test";
import {
    kDragImagesPageId,
    openDragImagesPage,
    serveBookWithChanges,
    pressButton,
} from "./gameBook";
import { PlayerPage } from "./playerPage";

// A game page whose play comes from a script in the book's folder (data-game-script,
// src/shared/gameScript.ts): how the player loads the script, stops it, and shows a page that it
// cannot play. The tests in e2e/games play whole games that have scripts.

const kScriptName = "test game.js";

// Notes on the page and on the window what the player asks of it.
const kScript = `
export function declareWhatGameNeeds() {
    return {
        expectTaskValues: {},
        canPlayWithCheckButton: true,
        canPlayWithoutCheckButton: false,
    };
}
export function startGame(page, host, task) {
    const mark = document.createElement("div");
    mark.className = "made-by-script";
    mark.textContent = "The script is playing";
    page.appendChild(mark);
    host.enableCheckButton(true);
    return {
        isPlayersAnswerRight: () => true,
        stopGame: () => (window.timesStopped = (window.timesStopped || 0) + 1),
    };
}`;

async function serveScript(page: Page, script: string) {
    await page.route(
        (url) => decodeURIComponent(url.pathname).endsWith(`/${kScriptName}`),
        (route) =>
            route.fulfill({ contentType: "text/javascript", body: script }),
    );
}

const openScriptedPage = (page: Page) =>
    openDragImagesPage(page, [
        [
            `id="${kDragImagesPageId}"`,
            `id="${kDragImagesPageId}" data-game-script="${kScriptName}"
             data-game-settings='{"keepPlayerOnPageUntilFinished":true}'`,
        ],
    ]);

test("the script plays its page, and stops when the reader turns to another", async ({
    page,
}) => {
    await serveScript(page, kScript);
    const player = await openScriptedPage(page);
    const madeByScript = page.locator(".made-by-script");
    await expect(madeByScript).toBeVisible();
    // The pieces are not on their targets, so the ordinary check would call this wrong.
    await pressButton(player.activePage().locator(".check-button"));
    await expect(player.activePage().locator("xpath=..")).toHaveClass(
        /\bdrag-activity-correct\b/,
    );

    await player.goToNextPage();

    await expect(player.activePage()).not.toHaveAttribute(
        "id",
        kDragImagesPageId,
    );
    await expect(madeByScript).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).timesStopped)).toBe(1);
});

for (const { problem, serve } of [
    { problem: "is not in the book", serve: async () => {} },
    {
        problem: "fails to start",
        serve: (page: Page) =>
            serveScript(
                page,
                kScript.replace("page.appendChild", "page.noSuchFunction"),
            ),
    },
]) {
    test(`a page whose script ${problem} says so, and does not keep the reader`, async ({
        page,
    }) => {
        await serve(page);
        const player = await openScriptedPage(page);

        await player.shouldSeePageText(
            "The game on this page cannot be played.",
        );

        await player.goToNextPage();
        await expect(player.activePage()).not.toHaveAttribute(
            "id",
            kDragImagesPageId,
        );
    });
}

// Turns to a page that has a video and recorded text over it, which a script plays, and records the
// kind of each file played there. The browser may refuse to play a video before the reader has clicked,
// so the book opens at the page before. The video lasts 2 seconds at its own speed.
async function turnToScriptedVideoPage(
    page: Page,
    videoSpeed: number,
): Promise<PlayerPage> {
    const bookUrl =
        "/testBooks/sign-language-with-talking-book/sign-language-with-talking-book.htm";
    const pageId = "77bc9c8b-9771-4e90-b674-b510ba9d39df";
    await serveScript(page, kScript);
    await serveBookWithChanges(page, bookUrl, [
        [
            `id="${pageId}"`,
            `id="${pageId}" data-activity="drag-image-to-target" data-game-script="${kScriptName}"`,
        ],
        [
            "bloom-page numberedPage customPage bloom-combinedPage",
            "bloom-page numberedPage customPage bloom-combinedPage bloom-interactive-page",
        ],
    ]);
    await page.addInitScript((speed) => {
        const played: string[] = [];
        (window as any).played = played;
        const realPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
            const url = this.currentSrc || this.src;
            // Play also restarts the background music, which has no file on this page.
            if (url) {
                played.push(url.replace(/[?#].*/, "").replace(/.*\./, ""));
            }
            this.playbackRate = speed;
            return realPlay.call(this);
        };
    }, videoSpeed);
    const player = new PlayerPage(page);
    await player.gotoBook(bookUrl, { "start-page": "4" });
    await page.evaluate(() => ((window as any).played.length = 0));
    await player.goToNextPage();
    await expect(player.activePage()).toHaveAttribute("id", pageId);
    await expect(page.locator(".made-by-script")).toBeVisible();
    return player;
}

const filesPlayed = (page: Page) => page.evaluate(() => (window as any).played);

test("Pause and Play stop the page's video and go on with it", async ({
    page,
}) => {
    const player = await turnToScriptedVideoPage(page, 0.1);
    const isPaused = () =>
        player
            .activePage()
            .locator("video")
            .evaluate((video: HTMLVideoElement) => video.paused);
    await expect.poll(isPaused).toBe(false);

    await player.playPauseButton().click();
    await expect.poll(isPaused).toBe(true);
    await player.playPauseButton().click();

    await expect.poll(isPaused).toBe(false);
    // The book still shows, and only the video has played.
    await expect(player.activePage()).toBeVisible();
    expect(await filesPlayed(page)).toEqual(["mp4", "mp4"]);
});

test("the page's video plays once, and its recorded text is not read aloud", async ({
    page,
}) => {
    const player = await turnToScriptedVideoPage(page, 1);

    // On a page without a script, the player starts the video itself a second after the page shows,
    // and reads the text when the video ends.
    await expect
        .poll(() =>
            player
                .activePage()
                .locator("video")
                .evaluate((video: HTMLVideoElement) => video.ended),
        )
        .toBe(true);
    await page.waitForTimeout(500);
    expect(await filesPlayed(page)).toEqual(["mp4"]);
});
