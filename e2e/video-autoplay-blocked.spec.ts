import { expect, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";
import {
    expectVideoPlaying,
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

// COVERAGE.md 9.5: when the browser will not play a video before the reader has touched the
// page, the player marks the video as one to tap, and after the reader's tap it plays the page's
// videos in order (BL-16146; Video.enterAutoplayBlockedMode, resumeAfterAutoplayBlockedUserClick).
//
// Chromium's new headless mode allows autoplay, so, as audio.spec.ts does, the test makes
// HTMLMediaElement.play refuse with NotAllowedError, as a browser does, until the reader's tap.
// iOS refuses even a muted play; Chrome and Android refuse only a play with sound, so the
// player's muted start that shows the first frame works there and its real play is refused.
//
// The page is opened without PlayerPage.gotoBook, which would tap the big play button itself.

const kPolicies = [
    { name: "every play, as iOS does", mutedToo: true },
    { name: "only a play with sound, as Chrome does", mutedToo: false },
];

for (const policy of kPolicies) {
    test(`when the browser blocks ${policy.name}, the videos play in order after the reader taps`, { tag: "@webkit" }, async ({
        page,
    }) => {
        await giveJustVideoPageASecondVideo(page);
        await recordMediaEvents(page);
        await page.addInitScript((mutedToo) => {
            const realPlay = HTMLMediaElement.prototype.play;
            (window as any).__allowMediaPlay = false;
            HTMLMediaElement.prototype.play = function () {
                if (
                    (window as any).__allowMediaPlay ||
                    (this.muted && !mutedToo)
                ) {
                    return realPlay.call(this);
                }
                return Promise.reject(
                    new DOMException(
                        "play() failed because the user didn't interact with the document first.",
                        "NotAllowedError",
                    ),
                );
            };
        }, policy.mutedToo);
        const query = new URLSearchParams({
            url: kSignLanguageBook,
            "start-page": String(kJustVideoPage),
        });
        await page.goto(`/bloomplayer.htm?${query.toString()}`);
        const player = new PlayerPage(page);
        await player.shouldShowAPage();

        // The first video is marked as one to tap, with its Play button and no Replay; the
        // second is held back; and the big play button covers the page.
        const containers = player.activePage().locator(".bloom-videoContainer");
        const first = containers.nth(0);
        const second = containers.nth(1);
        await expect(first).toHaveClass(/\bautoplayBlockedPrimary\b/);
        await expect(first).toHaveClass(/\bautoplayBlocked\b/);
        await expect(first.locator(".videoPlayIcon svg")).toBeVisible();
        await expect(first.locator(".videoReplayIcon svg")).toBeHidden();
        await expect(second).toHaveClass(/\bautoplayBlockedSuppressed\b/);
        await expect(second.locator(".videoPlayIcon svg")).toBeHidden();
        const bigPlayButton = page.locator(".bigButtonOverlay .bigPlayButton");
        await expect(bigPlayButton).toBeVisible();
        // Nothing plays with sound while the reader waits.
        await page.waitForTimeout(1500);
        expect(
            (await mediaEvents(page)).filter(
                (e) => e.type === "playing" && withSound(e),
            ),
        ).toEqual([]);

        // The reader's tap lets the browser play (the stub's flag stands for that), and the
        // videos play from the first, with sound, one after the other.
        await page.evaluate(() => ((window as any).__allowMediaPlay = true));
        await bigPlayButton.click();
        await expect(bigPlayButton).toBeHidden();
        await expectVideoPlaying(first.locator("video"));
        await expect(first).not.toHaveClass(/\bautoplayBlocked\b/);
        await expect(second).not.toHaveClass(/autoplayBlocked/);
        const firstEnds = await waitForMediaEvent(
            page,
            kJustVideoFile,
            "ended",
        );
        const secondPlays = await waitForMediaEvent(
            page,
            kTextOverVideoFile,
            "play",
            withSound,
        );
        expect(secondPlays.at).toBeGreaterThanOrEqual(firstEnds.at);
        await waitForMediaEvent(page, kTextOverVideoFile, "ended");
    });
}
