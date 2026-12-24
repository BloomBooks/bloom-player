import { expect, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";
import {
    expectVideoPlaying,
    kJustVideoFile,
    kJustVideoPage,
    kSignLanguageBook,
    mediaEvents,
    recordMediaEvents,
    withSound,
} from "./videoPlayback";

// COVERAGE.md 9.2: a click on a playing video pauses it, and the Play and Replay buttons that
// then show on the video play it again, from where it stopped or from the start
// (Video.handleVideoClick, handlePlayClick, handleReplayClick).

test("a click on a playing video pauses it; Play goes on from where it stopped, and Replay plays it from the start", { tag: "@webkit" }, async ({
    page,
    browserName,
}) => {
    test.skip(
        browserName === "webkit" && process.platform === "linux",
        "On the nightly's Linux runner, Playwright's WebKit went on advancing a paused video's currentTime (from 0.39 to 0.52 in half a second, at a quarter of its speed, on all three tries); in WebKit on Windows the video stays where it stopped",
    );
    // A quarter of its speed gives the 1.8-second video time to be clicked while it plays.
    await recordMediaEvents(page, { videoRate: 0.25 });
    const player = new PlayerPage(page);
    await player.gotoBook(kSignLanguageBook, {
        "start-page": String(kJustVideoPage),
    });
    const container = player.activePage().locator(".bloom-videoContainer");
    const video = container.locator("video");
    const playButton = container.locator(".videoPlayIcon svg");
    const replayButton = container.locator(".videoReplayIcon svg");

    await expectVideoPlaying(video);
    await expect(replayButton).toBeHidden();

    // A click on the playing video pauses it, and shows both buttons on it.
    await video.click();
    await expect
        .poll(() => video.evaluate((v: HTMLVideoElement) => v.paused))
        .toBe(true);
    await expect(container).toHaveClass(/\bpaused\b/);
    await expect(playButton).toBeVisible();
    await expect(replayButton).toBeVisible();
    const stoppedAt = await video.evaluate(
        (v: HTMLVideoElement) => v.currentTime,
    );
    expect(stoppedAt).toBeGreaterThan(0.2);
    // It stays where it stopped.
    await page.waitForTimeout(500);
    expect(await video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBe(
        stoppedAt,
    );

    // Play goes on from where the video stopped.
    const playsBefore = (await mediaEvents(page, kJustVideoFile)).length;
    await playButton.click();
    await expectVideoPlaying(video, stoppedAt + 0.1);
    const resumed = (await mediaEvents(page, kJustVideoFile))
        .slice(playsBefore)
        .find((e) => e.type === "play" && withSound(e))!;
    expect(resumed.currentTime).toBeCloseTo(stoppedAt, 1);
    await expect(container).not.toHaveClass(/\bpaused\b/);
    await expect(replayButton).toBeHidden();

    // Paused again, Replay plays it from the start.
    await video.click();
    await expect(replayButton).toBeVisible();
    const pausedAt = await video.evaluate(
        (v: HTMLVideoElement) => v.currentTime,
    );
    expect(pausedAt).toBeGreaterThan(stoppedAt);
    const eventsBefore = (await mediaEvents(page, kJustVideoFile)).length;
    await replayButton.click();
    await expect
        .poll(async () =>
            (await mediaEvents(page, kJustVideoFile))
                .slice(eventsBefore)
                .some((e) => e.type === "play" && withSound(e)),
        )
        .toBe(true);
    const replayed = (await mediaEvents(page, kJustVideoFile))
        .slice(eventsBefore)
        .find((e) => e.type === "play" && withSound(e))!;
    expect(replayed.currentTime).toBeLessThan(0.1);
    await expectVideoPlaying(video, 0.1);
    await expect(container).not.toHaveClass(/\bpaused\b/);
});
