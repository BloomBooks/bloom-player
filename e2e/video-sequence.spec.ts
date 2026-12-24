import { expect, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";
import {
    giveJustVideoPageASecondVideo,
    kJustVideoFile,
    kJustVideoPage,
    kSignLanguageBook,
    kTextOverVideoFile,
    mediaEvents,
    recordMediaEvents,
    waitForMediaEvent,
    withSound,
} from "./videoPlayback";

// COVERAGE.md 9.3: the videos of a page play one after another, and a video whose play fails
// for a moment is tried again before the player shows an error (Video.playAllVideo).
//
// The "Just Video" page is served with a second video after its own (giveJustVideoPageASecondVideo).

const kFirst = kJustVideoFile;
const kSecond = kTextOverVideoFile;

test("the videos of a page play one after the other", { tag: "@webkit" }, async ({ page }) => {
    await giveJustVideoPageASecondVideo(page);
    await recordMediaEvents(page);
    const player = new PlayerPage(page);
    await player.gotoBook(kSignLanguageBook, {
        "start-page": String(kJustVideoPage),
    });
    await expect(player.activePage().locator("video")).toHaveCount(2);

    const firstPlays = await waitForMediaEvent(page, kFirst, "play", withSound);
    const firstEnds = await waitForMediaEvent(page, kFirst, "ended");
    const secondPlays = await waitForMediaEvent(
        page,
        kSecond,
        "play",
        withSound,
    );
    await waitForMediaEvent(page, kSecond, "ended");

    // The second starts, from its start, only when the first has ended.
    expect(firstEnds.at).toBeGreaterThan(firstPlays.at);
    expect(secondPlays.at).toBeGreaterThanOrEqual(firstEnds.at);
    expect(secondPlays.currentTime).toBeLessThan(0.25);
    // Until then it played only to show its first frame, without sound.
    const secondBefore = (await mediaEvents(page, kSecond)).filter(
        (e) => e.at < firstEnds.at && e.type === "play",
    );
    expect(secondBefore.every((e) => e.muted)).toBe(true);
    await expect(
        player.activePage().locator(".video-error-message"),
    ).toHaveCount(0);
});

// Before the book opens, make the first `failures` plays with sound of the video `file` fail as a
// play that a pause interrupted fails (AbortError), and count every play with sound of it in
// window.__playsWithSound.
async function failPlaysOf(page: Page, file: string, failures: number) {
    await page.addInitScript(
        ({ file, failures }) => {
            const realPlay = HTMLMediaElement.prototype.play;
            let left = failures;
            (window as any).__playsWithSound = 0;
            HTMLMediaElement.prototype.play = function () {
                const src = (this.currentSrc || "").split("?")[0];
                if (
                    this instanceof HTMLVideoElement &&
                    !this.muted &&
                    src.endsWith(file)
                ) {
                    (window as any).__playsWithSound++;
                    if (left > 0) {
                        left--;
                        return Promise.reject(
                            new DOMException(
                                "The play() request was interrupted by a call to pause().",
                                "AbortError",
                            ),
                        );
                    }
                }
                return realPlay.call(this);
            };
        },
        { file, failures },
    );
}

const playsWithSound = (page: Page) =>
    page.evaluate(() => (window as any).__playsWithSound as number);

test("a video whose play is interrupted once is tried again, and plays without an error", { tag: "@webkit" }, async ({
    page,
}) => {
    await giveJustVideoPageASecondVideo(page);
    await recordMediaEvents(page);
    await failPlaysOf(page, kFirst, 1);
    const player = new PlayerPage(page);
    await player.gotoBook(kSignLanguageBook, {
        "start-page": String(kJustVideoPage),
    });

    await waitForMediaEvent(page, kFirst, "ended");
    expect(await playsWithSound(page)).toBe(2);
    await waitForMediaEvent(page, kSecond, "ended");
    await expect(
        player.activePage().locator(".video-error-message"),
    ).toHaveCount(0);
});

test("a video whose play keeps failing shows an error after three tries, and the next video plays", { tag: "@webkit" }, async ({
    page,
}) => {
    await giveJustVideoPageASecondVideo(page);
    await recordMediaEvents(page);
    await failPlaysOf(page, kFirst, 1000);
    const player = new PlayerPage(page);
    await player.gotoBook(kSignLanguageBook, {
        "start-page": String(kJustVideoPage),
    });

    const containers = player.activePage().locator(".bloom-videoContainer");
    await expect(containers.nth(0).locator(".video-error-message")).toHaveText(
        "Sorry, this video cannot be played in this browser.",
    );
    // The first try and two more (Video.playAllVideoWithGeneration).
    expect(await playsWithSound(page)).toBe(3);
    await waitForMediaEvent(page, kSecond, "ended");
    expect(
        (await mediaEvents(page, kFirst)).filter(
            (e) => e.type === "play" && withSound(e),
        ),
    ).toEqual([]);
    await expect(containers.nth(1).locator(".video-error-message")).toHaveCount(
        0,
    );
});
