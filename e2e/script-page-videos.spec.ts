import { expect, Locator, Page, test } from "@playwright/test";
import {
    buttonsOfShownPage,
    kDragImagesPageId,
    kGameBook,
    serveBookWithChanges,
    pressButton,
} from "./gameBook";
import { PlayerPage } from "./playerPage";

// The videos of a page whose play comes from a script. For a deaf reader the signing is the question,
// so it must stop, go on and play again as on any other page, whether the task, the Correct or Wrong
// screen, or the script itself started it.

const videoBox = (id: string, left: string, classes = "") =>
    `<div id="${id}" class="bloom-videoContainer ${classes}"
          style="position:absolute;z-index:10000;left:${left};width:20%;top:1%;height:40%"
     ><video><source src="../sign-language-with-talking-book/video/eecf9d8b-9134-4180-b51e-21e98218bebb.mp4"></video></div>`;
const kSigning = videoBox("signing", "1%");

const kScriptName = "test game.js";
const kScript = `
export function declareWhatGameNeeds() {
    return {
        expectTaskValues: {},
        canPlayWithCheckButton: true,
        canPlayWithoutCheckButton: false,
    };
}
export function startGame(page, host, task) {
    host.enableCheckButton(true);
    return { isPlayersAnswerRight: () => true };
}`;

// Plays every video at this speed. The video of these tests lasts 2 seconds at its own.
async function setVideoSpeed(page: Page, speed: number): Promise<void> {
    await page.addInitScript((playbackRate) => {
        const realPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
            if (this instanceof HTMLVideoElement)
                this.playbackRate = playbackRate;
            return realPlay.call(this);
        };
    }, speed);
}

// Turns to a drag page with these videos added. The browser may refuse to play a video before the reader
// has clicked, so the book opens at the page before.
async function turnToPageWithVideos(
    page: Page,
    videos: string,
    pageAttributes = "",
): Promise<PlayerPage> {
    const pageId = `id="${kDragImagesPageId}"`;
    const label =
        '<div class="pageLabel" lang="en" data-i18n="TemplateBooks.PageLabel.DragImagesTargets">';
    await serveBookWithChanges(page, kGameBook, [
        [pageId, `${pageId} ${pageAttributes}`],
        [label, videos + label],
    ]);
    const player = new PlayerPage(page);
    await player.gotoBook(kGameBook, { "start-page": "2" });
    await player.goToNextPage();
    await expect(player.activePage()).toHaveAttribute("id", kDragImagesPageId);
    return player;
}

// Turns to the page with a script that plays it.
async function turnToScriptedPage(
    page: Page,
    videoSpeed: number,
    { script = kScript, videos = kSigning } = {},
): Promise<PlayerPage> {
    await page.route(
        (url) => decodeURIComponent(url.pathname).endsWith(`/${kScriptName}`),
        (route) =>
            route.fulfill({ contentType: "text/javascript", body: script }),
    );
    await setVideoSpeed(page, videoSpeed);
    return turnToPageWithVideos(
        page,
        videos,
        `data-game-script="${kScriptName}"`,
    );
}

// A video with the buttons that show over it when it is stopped.
class VideoOnPage {
    private readonly video: Locator;
    public readonly play: Locator;
    public readonly replay: Locator;
    constructor(private readonly container: Locator) {
        this.video = container.locator("video");
        this.play = container.locator(".videoPlayIcon");
        this.replay = container.locator(".videoReplayIcon");
    }
    public press = () => this.video.click({ position: { x: 5, y: 5 } });
    public time = () =>
        this.video.evaluate((v) => (v as HTMLVideoElement).currentTime);
    private isRunning = () =>
        this.video.evaluate(
            (v) =>
                !(v as HTMLVideoElement).paused &&
                (v as HTMLVideoElement).currentTime > 0,
        );
    public async expectToPlay(): Promise<void> {
        await expect.poll(this.isRunning).toBe(true);
        await expect(this.replay).toBeHidden();
    }
    // Stopped because another plays. No video has buttons then, but a press plays it.
    public async expectToGiveWay(): Promise<void> {
        await expect.poll(this.isRunning).toBe(false);
        await expect(this.replay).toBeHidden();
    }
    // Stopped, with both buttons.
    public async expectToBeStopped(): Promise<void> {
        await expect.poll(this.isRunning).toBe(false);
        await expect(this.play).toBeVisible();
        await expect(this.replay).toBeVisible();
    }
}

const videoOf = (page: Page, id: string) =>
    new VideoOnPage(page.locator(`#${id}`));

test("a press pauses the video that a task started, and Play goes on from there", async ({
    page,
}) => {
    await turnToScriptedPage(page, 0.1);
    const video = videoOf(page, "signing");
    await video.expectToPlay();
    await expect.poll(video.time).toBeGreaterThan(0.05);

    await video.press();
    await video.expectToBeStopped();
    const pausedAt = await video.time();
    expect(pausedAt).toBeGreaterThan(0.05);

    await video.play.click();
    await video.expectToPlay();
    expect(await video.time()).toBeGreaterThanOrEqual(pausedAt);
    await video.press();
    await video.expectToBeStopped();
});

test("Play and Replay show when the video ends, and each plays it again", async ({
    page,
}) => {
    await turnToScriptedPage(page, 1);
    const video = videoOf(page, "signing");
    await video.expectToPlay();
    await video.expectToBeStopped();

    await video.replay.click();
    await video.expectToPlay();
    await video.expectToBeStopped();

    await video.play.click();
    await video.expectToPlay();
    await video.expectToBeStopped();
});

test("Check stops the video, and it can be played on the Correct screen and in a task that follows", async ({
    page,
}) => {
    await turnToScriptedPage(page, 0.1);
    const video = videoOf(page, "signing");
    const game = buttonsOfShownPage(page);
    await video.expectToPlay();

    await pressButton(game.check);
    await video.expectToBeStopped();
    expect(await video.time()).toBe(0);

    await video.play.click();
    await video.expectToPlay();
    await video.press();
    await video.expectToBeStopped();

    await pressButton(game.playAgain);
    await video.expectToPlay();
    await video.press();
    await video.expectToBeStopped();
});

test("on the Wrong screen its own video and the page's play one at a time, and Try Again stops them", async ({
    page,
}) => {
    await turnToScriptedPage(page, 0.1, {
        script: kScript.replace(
            "isPlayersAnswerRight: () => true",
            "isPlayersAnswerRight: () => false",
        ),
        videos: kSigning + videoBox("hint", "70%", "drag-item-wrong"),
    });
    const video = videoOf(page, "signing");
    const hint = videoOf(page, "hint");
    const game = buttonsOfShownPage(page);
    await video.expectToPlay();
    await pressButton(game.check);
    await hint.expectToPlay();
    await video.expectToGiveWay();
    await expect.poll(hint.time).toBeGreaterThan(0.05);

    await hint.press();
    await hint.expectToBeStopped();
    expect(await hint.time()).toBeGreaterThan(0.05);
    await hint.play.click();
    await hint.expectToPlay();

    await video.press();
    await video.expectToPlay();
    await hint.expectToGiveWay();

    await hint.press();
    await hint.expectToPlay();
    await video.expectToGiveWay();
    await pressButton(game.tryAgain);
    await video.expectToPlay(); // the task starts over
    expect(await hint.time()).toBe(0);
});

test("a task plays its videos one after the other, unless the reader plays one", async ({
    page,
}) => {
    await turnToScriptedPage(page, 1, {
        videos: videoBox("first", "70%") + kSigning,
    });
    const first = videoOf(page, "first");
    const second = videoOf(page, "signing");
    await first.expectToPlay();
    // The one that waits shows its first frame, and not the transparent poster that hides it.
    await expect
        .poll(() => page.locator("#signing video").getAttribute("poster"))
        .toBeNull();
    await expect.poll(second.time).toBeGreaterThan(0.5);
    await second.expectToPlay();
    await first.expectToGiveWay();
    await second.expectToBeStopped();
    await first.expectToBeStopped();

    await pressButton(buttonsOfShownPage(page).check);
    await pressButton(buttonsOfShownPage(page).playAgain);
    await first.expectToPlay();
    await second.press();
    await second.expectToPlay();
    await first.expectToGiveWay();
    await second.expectToBeStopped();
    await page.waitForTimeout(500);
    await first.expectToBeStopped();
});

test("a video that the script plays tells the script when it ends, though the reader paused it", async ({
    page,
}) => {
    await turnToScriptedPage(page, 1, {
        videos:
            kSigning +
            videoBox("feedback", "70%").replace(
                "<video>",
                '<video style="visibility:hidden">',
            ),
        script: kScript.replace(
            "host.enableCheckButton(true);",
            `host.enableCheckButton(true);
            const video = page.querySelector("#feedback video");
            window.endings = 0;
            video.addEventListener("ended", () => window.endings++);
            window.playFeedback = () => {
                video.style.visibility = "visible";
                video.play();
            };`,
        ),
    });
    const video = videoOf(page, "signing");
    const feedback = videoOf(page, "feedback");
    await video.expectToPlay();

    await page.evaluate(() => (window as any).playFeedback());
    await feedback.expectToPlay();
    await video.expectToGiveWay();
    await feedback.press();
    await feedback.expectToBeStopped();
    await feedback.play.click();
    await feedback.expectToPlay();
    await feedback.expectToBeStopped();

    expect(await page.evaluate(() => (window as any).endings)).toBe(1);
});

test("a video that the script starts as it judges the answer plays to its end on the Correct screen", async ({
    page,
}) => {
    await turnToScriptedPage(page, 1, {
        script: kScript.replace(
            "isPlayersAnswerRight: () => true",
            `isPlayersAnswerRight: () => {
                const video = page.querySelector("#signing video");
                video.addEventListener("ended", () => (window.endings = 1));
                return video.play().then(() => true);
            }`,
        ),
    });
    await videoOf(page, "signing").expectToPlay();
    await pressButton(buttonsOfShownPage(page).check);

    await expect
        .poll(() => page.evaluate(() => (window as any).endings))
        .toBe(1);
    await expect(buttonsOfShownPage(page).playAgain).toBeVisible();
    await videoOf(page, "signing").expectToBeStopped();
});

test("after the player's own Pause and Play, a press still pauses the video", async ({
    page,
}) => {
    const player = await turnToScriptedPage(page, 0.1);
    const video = videoOf(page, "signing");
    await video.expectToPlay();
    await video.press();
    await video.expectToBeStopped();
    await video.replay.click();
    await video.expectToPlay();
    await player.playPauseButton().click();
    await video.expectToBeStopped();
    await player.playPauseButton().click();
    await video.expectToPlay();

    await video.press();
    await video.expectToBeStopped();
    await video.play.click();
    await video.expectToPlay();
});

test("a Check pressed before a page's video starts leaves it with its buttons", async ({
    page,
}) => {
    await setVideoSpeed(page, 0.1);
    // An ordinary drag page starts its video a second after the page shows. Until then the video only
    // plays to its first frame. This presses Check then.
    await page.addInitScript(() => {
        const pressCheck = () => {
            const video = document.querySelector<HTMLVideoElement>(
                ".swiper-slide-active #signing video",
            );
            if (!video?.paused || !video.currentTime) {
                requestAnimationFrame(pressCheck);
                return;
            }
            document
                .querySelector<HTMLElement>(
                    ".swiper-slide-active .check-button",
                )!
                .click();
        };
        requestAnimationFrame(pressCheck);
    });
    const player = await turnToPageWithVideos(page, kSigning);
    await expect(player.activePage().locator("xpath=..")).toHaveClass(
        /\bdrag-activity-wrong\b/,
    );
    await videoOf(page, "signing").expectToBeStopped();
});
