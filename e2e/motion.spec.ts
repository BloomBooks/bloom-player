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
// translate(-50%, -50%) scale(2). That page reads two sentences of 4.3
// seconds each, the picture's description and the page's text.
//
// A second motion page follows it, "The ball is red.", with one sentence of
// 4.3 seconds, so that the book has motion pages whose narration differs in
// length. It also starts the book's background music (play-pause.spec.ts).

const kBookUrl = "/testBooks/motion-talking-book/motion-talking-book.htm";
// 0-based: cover, inside front cover, title page, credits, then the two
// content pages with motion.
const kMotionPageIndex = "4";
const kMotionPageText = "The dog is happy.";
const kSecondMotionPageText = "The ball is red.";
const kCoverTitle = "The Picture Book";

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
        // The narration plays in #bloom-audio-player; the book's background
        // music plays in another audio element.
        const narration = document.getElementById(
            "bloom-audio-player",
        ) as HTMLAudioElement | null;
        const narrationPlaying =
            !!narration && !narration.paused && narration.currentTime > 0;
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

// Whether the active page shows its animated picture: the player's copy of
// the picture is in place, visible, has a size, and its image has loaded. A
// copy made before the lazily loaded image arrived showed a black page
// (BL-14275).
function readMotionPicture(page: Page) {
    return page.evaluate(() => {
        const background = document.querySelector(
            ".swiper-slide-active .bloom-page .bloom-animationBackground",
        ) as HTMLElement | null;
        const wrapper = background?.querySelector(
            ".bloom-ui-animationWrapper",
        ) as HTMLElement | null;
        const img = background?.querySelector("img") as HTMLImageElement | null;
        const box = wrapper?.getBoundingClientRect();
        return {
            present: !!wrapper,
            visible:
                !!wrapper && getComputedStyle(wrapper).visibility === "visible",
            width: box?.width ?? 0,
            height: box?.height ?? 0,
            imageLoaded: !!img && img.complete && img.naturalWidth > 0,
        };
    });
}

test("in a landscape window, a motion book's cover shows its title and picture, reads its narration, and moves on by itself", async ({
    page,
}) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1280, height: 720 });
    const player = new PlayerPage(page);
    await player.gotoBook(kBookUrl);
    await expect(player.activePage()).toHaveClass(/outsideFrontCover/);
    await expect(player.activePage()).toHaveClass(/Device16x9Landscape/);

    // The cover shows as a cover: its title and its picture (BL-7828).
    await expect(
        player.activePage().getByText(kCoverTitle, { exact: true }),
    ).toBeVisible();
    const coverImage = player.activePage().locator("img[data-book=coverImage]");
    await expect(coverImage).toBeVisible();
    expect(
        await coverImage.evaluate(
            (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
        ),
    ).toBe(true);

    // It reads the cover's narration, and then turns to the next page by
    // itself.
    await expect
        .poll(
            () =>
                page.evaluate(() => {
                    const narration = document.getElementById(
                        "bloom-audio-player",
                    ) as HTMLAudioElement | null;
                    return (
                        !!narration &&
                        !narration.paused &&
                        narration.currentTime > 0
                    );
                }),
            { message: "the cover's narration plays", timeout: 10_000 },
        )
        .toBe(true);
    await expect(player.activePage()).toHaveClass(/insideFrontCover/, {
        timeout: 30_000,
    });
});

test("in a landscape window, Next during a motion page's narration turns one page, and the next motion page shows its picture", async ({
    page,
}) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const player = new PlayerPage(page);
    await player.gotoBook(kBookUrl, { "start-page": kMotionPageIndex });
    await player.shouldSeePageText(kMotionPageText);
    await expect
        .poll(async () => (await readMotionFrame(page)).narrationPlaying, {
            message: "the page's narration plays",
            timeout: 10_000,
        })
        .toBe(true);

    // BL-14275: Next while the narration of an autoplaying page played used
    // to turn two pages, and the page reached could show no picture.
    await player.nextButton().click();
    await player.shouldSeePageText(kSecondMotionPageText);
    await page.waitForTimeout(1000);
    await player.shouldSeePageText(kSecondMotionPageText);
    await expect
        .poll(() => readMotionPicture(page), {
            message: "the motion page shows its picture",
        })
        .toEqual(
            expect.objectContaining({
                present: true,
                visible: true,
                imageLoaded: true,
            }),
        );
    const picture = await readMotionPicture(page);
    expect(picture.width).toBeGreaterThan(100);
    expect(picture.height).toBeGreaterThan(100);
    // And its picture moves: this page's motion starts at translate(-50%,
    // 50%) and goes towards translate(50%, -50%).
    await expect
        .poll(async () => (await readMotionFrame(page)).x, {
            message: "the picture moves",
        })
        .toBeGreaterThan(-45);
});

test("in a landscape window, each motion page's motion lasts as long as that page's narration", async ({
    page,
}) => {
    test.setTimeout(60_000);
    // Each media element's play and ended, and, on every animation frame,
    // when the active page's animated picture first moved and last moved.
    await page.addInitScript(() => {
        const w = window as any;
        w.__narration = [];
        for (const type of ["play", "ended"]) {
            document.addEventListener(
                type,
                (e) => {
                    const media = e.target as HTMLMediaElement;
                    if (media.id === "bloom-audio-player") {
                        w.__narration.push({
                            type,
                            file: media.currentSrc
                                .split("/")
                                .pop()!
                                .split("?")[0],
                            at: performance.now(),
                        });
                    }
                },
                true,
            );
        }
        w.__motion = {};
        const watch = () => {
            const bloomPage = document.querySelector(
                ".swiper-slide-active .bloom-page",
            );
            const canvas = bloomPage?.querySelector(
                ".bloom-animationBackground [data-initialrect]",
            ) as HTMLElement | null;
            const transform = canvas?.style.transform;
            if (bloomPage && transform) {
                const now = performance.now();
                const record = (w.__motion[bloomPage.id] ??= {
                    firstMoved: now,
                    lastMoved: now,
                    transform,
                });
                if (record.transform !== transform) {
                    record.transform = transform;
                    record.lastMoved = now;
                }
            }
            requestAnimationFrame(watch);
        };
        requestAnimationFrame(watch);
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    const player = new PlayerPage(page);
    await player.gotoBook(kBookUrl, { "start-page": kMotionPageIndex });
    await player.shouldSeePageText(kMotionPageText);

    // The first motion page plays, turns by itself to the second, which
    // plays, and turns by itself to the inside back cover.
    await player.shouldSeePageText(kSecondMotionPageText);
    await expect(player.activePage()).toHaveClass(/insideBackCover/, {
        timeout: 20_000,
    });

    const { narration, motion } = await page.evaluate(() => ({
        narration: (window as any).__narration as {
            type: string;
            file: string;
            at: number;
        }[],
        motion: (window as any).__motion as Record<
            string,
            { firstMoved: number; lastMoved: number }
        >,
    }));
    // How long each page read aloud, from the start of its first sentence to
    // the end of its last.
    const span = (first: string, last: string) => {
        const start = narration.find(
            (e) => e.type === "play" && e.file === first,
        );
        const end = narration.find(
            (e) => e.type === "ended" && e.file === last,
        );
        expect(start, `${first} played`).toBeDefined();
        expect(end, `${last} ended`).toBeDefined();
        return (end!.at - start!.at) / 1000;
    };
    const motionLength = (pageId: string) => {
        const record = motion[pageId];
        expect(record, `page ${pageId} showed motion`).toBeDefined();
        return (record.lastMoved - record.firstMoved) / 1000;
    };
    const firstNarration = span("page-description.mp3", "page-text.mp3");
    const secondNarration = span("ball-text.mp3", "ball-text.mp3");
    const firstMotion = motionLength("c377a798-4397-427d-8d8b-79ed96a3119b");
    const secondMotion = motionLength("3453969b-03db-4550-b8ca-44e231968897");

    // BL-9361: the motion took a fixed 3 or 4 seconds whatever the narration.
    // Now each page's motion lasts about as long as its own narration: the
    // first page reads two sentences and the second one.
    expect(firstNarration - secondNarration).toBeGreaterThan(3);
    expect(Math.abs(firstMotion - firstNarration)).toBeLessThan(1.2);
    expect(Math.abs(secondMotion - secondNarration)).toBeLessThan(1.2);
});
