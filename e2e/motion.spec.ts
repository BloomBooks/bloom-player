import { expect, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// Test Case 552, "Motion Works In BR": a motion book (one that Bloom's Motion
// Tool made) plays its motion in Bloom Reader. Bloom Reader runs this player,
// so the test runs the player as Bloom Reader would show the book: in a
// landscape window, the picture on a page with motion pans and zooms from the
// Motion Tool's start rectangle to its end rectangle while the page's
// narration plays, and the page then turns by itself. In a portrait window
// the book is an ordinary talking book with a still picture.
//
// The fixture is a talking book with the body attributes that Bloom gives a
// motion book, and a content page whose picture has the Motion Tool's
// rectangles: it starts on the top-left quarter of the picture
// (data-initialrect "0 0 0.5 0.5") and ends on the bottom-right quarter
// (data-finalrect "0.5 0.5 0.5 0.5"). TransformBasedAnimator in
// src/shared/animation.ts shows those as translate(50%, 50%) scale(2) and
// translate(-50%, -50%) scale(2).

const kBookUrl = "/testBooks/motion-talking-book/motion-talking-book.htm";
// 0-based: cover, inside front cover, title page, credits, then the content
// page with motion.
const kMotionPageIndex = "4";
const kMotionPageText = "The dog is happy.";

interface MotionFrame {
    // The player's copy of the picture that it animates, inside
    // .bloom-animationBackground; null when the page shows no motion.
    animated: boolean;
    x: number;
    y: number;
    scale: number;
    narrationPlaying: boolean;
}

// What the active page shows now: where the animated picture is, and whether
// narration is playing.
function readMotionFrame(page: Page): Promise<MotionFrame> {
    return page.evaluate(() => {
        const bloomPage = document.querySelector(
            ".swiper-slide-active .bloom-page",
        );
        const narrationPlaying = Array.from(
            document.querySelectorAll("audio"),
        ).some((audio) => !audio.paused && audio.currentTime > 0);
        const canvas = bloomPage?.querySelector(
            ".bloom-animationBackground [data-initialrect]",
        ) as HTMLElement | null;
        const match = canvas?.style.transform.match(
            /translate\((-?[\d.]+)%, (-?[\d.]+)%\) scale\(([\d.]+)\)/,
        );
        if (!match) {
            return {
                animated: false,
                x: 0,
                y: 0,
                scale: 1,
                narrationPlaying,
            };
        }
        return {
            animated: true,
            x: parseFloat(match[1]),
            y: parseFloat(match[2]),
            scale: parseFloat(match[3]),
            narrationPlaying,
        };
    });
}

test("[Test Case ID 552] in a landscape window, a motion book's picture moves from its start to its end while the page's narration plays, then the page turns", async ({
    page,
}) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const player = new PlayerPage(page);
    // gotoBook taps the big play button if the browser blocked autoplay.
    await player.gotoBook(kBookUrl, { "start-page": kMotionPageIndex });
    await player.shouldSeePageText(kMotionPageText);
    await expect(player.activePage()).toHaveClass(/Device16x9Landscape/);

    // Sample the motion while the narration plays.
    const frames: MotionFrame[] = [];
    await expect
        .poll(
            async () => {
                const frame = await readMotionFrame(page);
                if (frame.animated && frame.narrationPlaying) {
                    frames.push(frame);
                }
                return frames.length;
            },
            {
                message: "the picture is animated while narration plays",
                intervals: [250],
                timeout: 15_000,
            },
        )
        .toBeGreaterThanOrEqual(12);

    // The picture is zoomed in to the Motion Tool's quarter-size rectangles
    // throughout, and it moves from the top-left quarter towards the
    // bottom-right one: each sample is no further back than the one before,
    // and the motion covers ground while the narration plays.
    for (const frame of frames) {
        expect(frame.scale).toBeCloseTo(2, 1);
    }
    for (let i = 1; i < frames.length; i++) {
        expect(frames[i].x).toBeLessThanOrEqual(frames[i - 1].x + 0.01);
        expect(frames[i].y).toBeLessThanOrEqual(frames[i - 1].y + 0.01);
    }
    expect(frames[0].x).toBeGreaterThan(0);
    expect(frames[0].x - frames[frames.length - 1].x).toBeGreaterThan(20);

    // When the narration and its pause end, the motion has reached the end
    // rectangle, and the player turns to the next page by itself.
    await expect
        .poll(
            async () => {
                const frame = await readMotionFrame(page);
                return frame.animated ? Math.round(frame.x) : "turned";
            },
            {
                message: "the motion reaches the end rectangle",
                intervals: [100],
                timeout: 15_000,
            },
        )
        .toBe(-50);
    await expect(player.activePage()).not.toContainText(kMotionPageText, {
        timeout: 15_000,
    });
});

test("[Test Case ID 552] in a portrait window, a motion book's picture stays still and the page does not turn by itself", async ({
    page,
}) => {
    await page.setViewportSize({ width: 720, height: 1280 });
    const player = new PlayerPage(page);
    await player.gotoBook(kBookUrl, { "start-page": kMotionPageIndex });
    await player.shouldSeePageText(kMotionPageText);
    await expect(player.activePage()).toHaveClass(/Device16x9Portrait/);

    // Through the whole narration and more, nothing animates the picture and
    // the page stays.
    const deadline = Date.now() + 12_000;
    let sawNarration = false;
    while (Date.now() < deadline) {
        const frame = await readMotionFrame(page);
        expect(frame.animated).toBe(false);
        sawNarration ||= frame.narrationPlaying;
        await page.waitForTimeout(250);
    }
    expect(sawNarration).toBe(true);
    await player.shouldSeePageText(kMotionPageText);
});
