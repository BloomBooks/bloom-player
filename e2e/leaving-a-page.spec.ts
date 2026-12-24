import { expect, Locator, Page, test } from "@playwright/test";
import {
    giveThePageManySentences,
    kManySentencesBookUrl,
    kManySentencesPageIndex,
    manySentenceId,
    manySentenceText,
    narrationStarts,
    recordNarrationStartsAndHighlights,
} from "./manySentences";
import { PlayerPage } from "./playerPage";

// Turning the page stops what the page left was playing (e2e/COVERAGE.md row
// 6.9, BL-13905, BL-14341): its narration, including the sentences that it
// had not read yet, its video, and its background music when the page turned
// to has none. (Music that the page turned to goes on with is row 10.1.)

const narrationState = (page: Page) =>
    page.evaluate(() => {
        const narration = document.getElementById(
            "bloom-audio-player",
        ) as HTMLAudioElement;
        return { paused: narration.paused, time: narration.currentTime };
    });

test("turning the page stops the narration of the page left, and its sentences not yet read", async ({
    page,
}) => {
    // Four sentences of 1.5 seconds each.
    await giveThePageManySentences(page, 4, 1.5);
    await page.addInitScript(recordNarrationStartsAndHighlights);
    const player = new PlayerPage(page);
    await player.gotoBook(kManySentencesBookUrl, {
        "start-page": kManySentencesPageIndex,
    });
    await player.shouldSeePageText(manySentenceText(1));

    // Turn the page while the second sentence plays.
    await expect
        .poll(async () => (await narrationStarts(page)).length, {
            timeout: 10_000,
        })
        .toBe(2);
    expect((await narrationState(page)).paused).toBe(false);
    await player.nextButton().click();
    await expect(player.activePage()).toHaveClass(/insideBackCover/);

    // The narration stops at once and stays stopped: neither the rest of the
    // second sentence nor the third and fourth play. (The player may also
    // rewind its narration player, so its position is not checked.)
    await expect
        .poll(async () => (await narrationState(page)).paused, {
            timeout: 1000,
        })
        .toBe(true);
    await page.waitForTimeout(4000);
    expect((await narrationState(page)).paused).toBe(true);
    expect((await narrationStarts(page)).map((s) => s.file)).toEqual([
        `${manySentenceId(1)}.mp3`,
        `${manySentenceId(2)}.mp3`,
    ]);
});

// sign-language-with-talking-book's page index 6, "Just Video", has one
// 1.8-second video and no narration; page index 7 is a talking page with no
// video.
test("turning the page stops the video of the page left", async ({ page }) => {
    const player = new PlayerPage(page);
    await player.gotoBook("/testBooks/sign-language-with-talking-book", {
        "start-page": "6",
    });
    // Swiper keeps the neighboring pages in the DOM, so the video stays
    // findable by its file after the page turns.
    const video: Locator = page.locator(
        'video:has(source[src*="eecf9d8b-9134-4180-b51e-21e98218bebb"])',
    );
    const readVideo = () =>
        video.evaluate((v: HTMLVideoElement) => ({
            playing: !v.paused,
            time: v.currentTime,
            duration: v.duration,
        }));
    await expect
        .poll(
            async () => {
                const state = await readVideo();
                return state.playing && state.time > 0.2;
            },
            {
                message: "the video is playing",
                intervals: [50],
                timeout: 10_000,
            },
        )
        .toBe(true);

    await player.nextButton().click();
    await player.shouldSeePageText(
        "And finally, a talking page with no video.",
    );
    await expect
        .poll(async () => (await readVideo()).playing, { timeout: 1000 })
        .toBe(false);
    const stopped = await readVideo();
    expect(stopped.time).toBeLessThan(stopped.duration);
    await page.waitForTimeout(1000);
    expect((await readVideo()).time).toBeCloseTo(stopped.time, 2);
});

// motion-talking-book's page index 5, "The ball is red.", starts the book's
// background music (audio/music.mp3, a 20-second tone); the page before it
// has no music.
test("turning to a page without music stops the music of the page left", async ({
    page,
}) => {
    const player = new PlayerPage(page);
    await player.gotoBook(
        "/testBooks/motion-talking-book/motion-talking-book.htm",
        {
            "start-page": "5",
        },
    );
    await player.shouldSeePageText("The ball is red.");
    const music = () =>
        page.evaluate(() => {
            const player = document.getElementById(
                "music-player",
            ) as HTMLAudioElement | null;
            return {
                playing: !!player && !player.paused && player.currentTime > 0,
                time: player?.currentTime ?? 0,
            };
        });
    await expect
        .poll(async () => (await music()).playing, {
            message: "the music is playing",
            timeout: 10_000,
        })
        .toBe(true);

    await player.prevButton().click();
    await expect
        .poll(async () => (await music()).playing, { timeout: 1000 })
        .toBe(false);
    const stoppedAt = (await music()).time;
    expect(stoppedAt).toBeLessThan(20);
    await page.waitForTimeout(1000);
    expect((await music()).time).toBeCloseTo(stoppedAt, 2);
});
