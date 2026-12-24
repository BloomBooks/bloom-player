import { expect, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// The Play/Pause button, the space bar and the `paused` url parameter
// (e2e/COVERAGE.md rows 4.3, 4.4, 4.5 and 8.3): Pause stops whatever plays on
// the page, the narration, a video, the background music and the motion, and
// Play resumes each of them where it stopped, not from its start (BL-7211,
// BL-7306, BL-7507, BL-9967, BL-10006).
//
// motion-talking-book's page index 5, "The ball is red.", is a motion page
// that also starts the book's background music (audio/music.mp3, a 20-second
// tone). Its motion goes from the top-right quarter of the picture
// (data-initialrect "0.5 0 0.5 0.5") to the bottom-left one (data-finalrect
// "0 0.5 0.5 0.5"), which TransformBasedAnimator in src/shared/animation.ts
// shows as translate(-50%, 50%) scale(2) moving to translate(50%, -50%)
// scale(2). The book plays its motion only in a landscape window.
//
// sign-language-with-talking-book's page index 6, "Just Video", has one
// 1.8-second video and no narration; page index 7 is a talking page with no
// video.

const kMotionBookUrl = "/testBooks/motion-talking-book/motion-talking-book.htm";
const kMotionMusicPageIndex = "5";
const kMotionMusicPageText = "The ball is red.";
const kSignLanguageBookUrl = "/testBooks/sign-language-with-talking-book";
const kVideoPageIndex = "6";
const kTalkingPageIndex = "7";
const kTalkingPageText = "And finally, a talking page with no video.";

interface MediaState {
    // The sentence that the narration player holds, by file name, and how far
    // into it the player is.
    narrationFile: string;
    narrationTime: number;
    narrationPlaying: boolean;
    musicTime: number;
    musicPlaying: boolean;
    // Where the animated picture of the active page is; null when the page
    // shows no motion.
    motion: { x: number; y: number; scale: number } | null;
}

// What the player is playing now. The narration plays in the player's
// #bloom-audio-player, and the music in its #music-player (src/music.ts).
function readMediaState(page: Page): Promise<MediaState> {
    return page.evaluate(() => {
        const narration = document.getElementById(
            "bloom-audio-player",
        ) as HTMLAudioElement | null;
        const music = document.getElementById(
            "music-player",
        ) as HTMLAudioElement | null;
        const canvas = document.querySelector(
            ".swiper-slide-active .bloom-page .bloom-animationBackground [data-initialrect]",
        ) as HTMLElement | null;
        const match = canvas?.style.transform.match(
            /translate\((-?[\d.]+)%, (-?[\d.]+)%\) scale\(([\d.]+)\)/,
        );
        return {
            narrationFile: (narration?.currentSrc ?? "")
                .split("/")
                .pop()!
                .split("?")[0],
            narrationTime: narration?.currentTime ?? 0,
            narrationPlaying:
                !!narration && !narration.paused && narration.currentTime > 0,
            musicTime: music?.currentTime ?? 0,
            musicPlaying: !!music && !music.paused && music.currentTime > 0,
            motion: match
                ? {
                      x: parseFloat(match[1]),
                      y: parseFloat(match[2]),
                      scale: parseFloat(match[3]),
                  }
                : null,
        };
    });
}

// The icon that the Play/Pause button shows: "Pause" while the book plays,
// and the play label while it is paused ("Read Aloud" in a book with
// narration, bloom-player-controls.tsx).
function pauseIcon(player: PlayerPage) {
    return player.playPauseButton().getByRole("img", { name: "Pause" });
}
function playIcon(player: PlayerPage) {
    return player.playPauseButton().getByRole("img", { name: "Read Aloud" });
}

test("Pause stops a motion page's narration, music and motion, and Play resumes each where it stopped", async ({
    page,
}) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const player = new PlayerPage(page);
    await player.gotoBook(kMotionBookUrl, {
        "start-page": kMotionMusicPageIndex,
    });
    await player.shouldSeePageText(kMotionMusicPageText);

    // Narration, music and motion are all under way.
    await expect
        .poll(
            async () => {
                const state = await readMediaState(page);
                return (
                    state.narrationFile === "ball-text.mp3" &&
                    state.narrationTime > 0.8 &&
                    state.musicPlaying &&
                    !!state.motion &&
                    state.motion.x > -45
                );
            },
            {
                message: "narration, music and motion are all playing",
                intervals: [100],
                timeout: 10_000,
            },
        )
        .toBe(true);

    await expect(pauseIcon(player)).toBeVisible();
    await player.playPauseButton().click();
    await expect(playIcon(player)).toBeVisible();
    await expect
        .poll(async () => {
            const state = await readMediaState(page);
            return state.narrationPlaying || state.musicPlaying;
        })
        .toBe(false);

    // While paused, nothing moves on: the narration and the music hold their
    // places, and the picture holds its place between the start and the end.
    const atPause = await readMediaState(page);
    await page.waitForTimeout(1500);
    const afterWaiting = await readMediaState(page);
    expect(afterWaiting.narrationFile).toBe("ball-text.mp3");
    expect(afterWaiting.narrationTime).toBeCloseTo(atPause.narrationTime, 2);
    expect(afterWaiting.musicTime).toBeCloseTo(atPause.musicTime, 2);
    expect(atPause.motion).not.toBeNull();
    expect(afterWaiting.motion!.x).toBeCloseTo(atPause.motion!.x, 2);
    expect(afterWaiting.motion!.y).toBeCloseTo(atPause.motion!.y, 2);
    expect(atPause.motion!.x).toBeGreaterThan(-50);
    expect(atPause.motion!.x).toBeLessThan(50);
    await player.shouldSeePageText(kMotionMusicPageText);

    // Play resumes each of them from where it stopped, not from its start.
    await player.playPauseButton().click();
    await expect(pauseIcon(player)).toBeVisible();
    await expect
        .poll(async () => (await readMediaState(page)).narrationPlaying, {
            message: "the narration plays again",
        })
        .toBe(true);
    const resumed = await readMediaState(page);
    expect(resumed.narrationFile).toBe("ball-text.mp3");
    expect(resumed.narrationTime).toBeGreaterThanOrEqual(
        atPause.narrationTime - 0.05,
    );
    expect(resumed.musicTime).toBeGreaterThanOrEqual(atPause.musicTime - 0.05);
    expect(resumed.motion!.x).toBeGreaterThanOrEqual(atPause.motion!.x - 0.01);
    await expect
        .poll(async () => (await readMediaState(page)).musicPlaying, {
            message: "the music plays again",
        })
        .toBe(true);
    await expect
        .poll(async () => (await readMediaState(page)).motion?.x ?? 0, {
            message: "the picture moves on again",
        })
        .toBeGreaterThan(atPause.motion!.x + 5);
});

test("Pause stops a video, and Play resumes it where it stopped", async ({
    page,
}) => {
    const player = new PlayerPage(page);
    await player.gotoBook(kSignLanguageBookUrl, {
        "start-page": kVideoPageIndex,
    });
    const video = player.activePage().locator("video");
    const readVideo = () =>
        video.evaluate((v: HTMLVideoElement) => ({
            playing: !v.paused,
            time: v.currentTime,
            duration: v.duration,
        }));

    // The player shows the video's first frame, then plays it.
    await expect
        .poll(
            async () => {
                const state = await readVideo();
                return state.playing && state.time > 0.3;
            },
            {
                message: "the video is playing",
                intervals: [50],
                timeout: 10_000,
            },
        )
        .toBe(true);

    await player.playPauseButton().click();
    await expect.poll(async () => (await readVideo()).playing).toBe(false);
    const atPause = await readVideo();
    expect(atPause.time).toBeLessThan(atPause.duration);
    await page.waitForTimeout(1000);
    expect((await readVideo()).time).toBeCloseTo(atPause.time, 2);

    // Play resumes the video from where it stopped, and it plays on to its
    // end.
    await player.playPauseButton().click();
    await expect.poll(async () => (await readVideo()).playing).toBe(true);
    expect((await readVideo()).time).toBeGreaterThanOrEqual(
        atPause.time - 0.05,
    );
    await expect
        .poll(async () => (await readVideo()).time, {
            message: "the video plays on from where it stopped",
            intervals: [50],
        })
        .toBeGreaterThan(atPause.time + 0.2);
});

test("the space bar pauses the narration without turning the page, and resumes it", async ({
    page,
}) => {
    const player = new PlayerPage(page);
    await player.gotoBook(kSignLanguageBookUrl, {
        "start-page": kTalkingPageIndex,
    });
    await player.shouldSeePageText(kTalkingPageText);
    await expect
        .poll(
            async () => {
                const state = await readMediaState(page);
                return state.narrationPlaying && state.narrationTime > 0.3;
            },
            {
                message: "the narration is playing",
                intervals: [100],
                timeout: 10_000,
            },
        )
        .toBe(true);

    // Swiper would turn the page on the space bar; the player takes the key
    // for Pause instead.
    await page.keyboard.press(" ");
    await expect(playIcon(player)).toBeVisible();
    await expect
        .poll(async () => (await readMediaState(page)).narrationPlaying)
        .toBe(false);
    const atPause = await readMediaState(page);
    await page.waitForTimeout(1000);
    expect((await readMediaState(page)).narrationTime).toBeCloseTo(
        atPause.narrationTime,
        2,
    );
    await player.shouldSeePageText(kTalkingPageText);

    await page.keyboard.press(" ");
    await expect(pauseIcon(player)).toBeVisible();
    await expect
        .poll(async () => (await readMediaState(page)).narrationPlaying)
        .toBe(true);
    const resumed = await readMediaState(page);
    expect(resumed.narrationFile).toBe(atPause.narrationFile);
    expect(resumed.narrationTime).toBeGreaterThanOrEqual(
        atPause.narrationTime - 0.05,
    );
    await player.shouldSeePageText(kTalkingPageText);
});

test("paused=true opens a motion page with nothing playing and the picture still at its start, until Play", async ({
    page,
}) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const player = new PlayerPage(page);
    await player.gotoBook(kMotionBookUrl, {
        "start-page": kMotionMusicPageIndex,
        paused: "true",
    });
    await player.shouldSeePageText(kMotionMusicPageText);
    await expect(playIcon(player)).toBeVisible();
    await expect(
        page.locator(".bigButtonOverlay .bigPlayButton"),
    ).not.toBeVisible();

    // For longer than the page's narration would take to begin, nothing
    // plays, and the picture stays on the motion's first frame.
    await expect
        .poll(async () => (await readMediaState(page)).motion, {
            message: "the page shows the motion's first frame",
        })
        .not.toBeNull();
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
        const state = await readMediaState(page);
        expect(state.narrationPlaying).toBe(false);
        expect(state.musicPlaying).toBe(false);
        expect(state.motion!.x).toBeCloseTo(-50, 1);
        expect(state.motion!.y).toBeCloseTo(50, 1);
        expect(state.motion!.scale).toBeCloseTo(2, 1);
        await page.waitForTimeout(250);
    }

    await player.playPauseButton().click();
    await expect(pauseIcon(player)).toBeVisible();
    await expect
        .poll(
            async () => {
                const state = await readMediaState(page);
                return (
                    state.narrationFile === "ball-text.mp3" &&
                    state.narrationPlaying &&
                    state.musicPlaying &&
                    (state.motion?.x ?? -50) > -45
                );
            },
            {
                message: "Play starts the narration, the music and the motion",
                intervals: [100],
                timeout: 10_000,
            },
        )
        .toBe(true);
});
