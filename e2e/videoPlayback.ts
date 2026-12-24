import { expect, Locator, Page } from "@playwright/test";

// Helpers for the tests of how the player plays videos (COVERAGE.md, group 9).
//
// The videos of sign-language-with-talking-book last 1.8 seconds, and Playwright's Chromium
// plays them to their end (video-first-frame.spec.ts checks that their frames decode).

export const kSignLanguageBook = "/testBooks/sign-language-with-talking-book";
// Pages of that book, by index: 5 "Text Over Video" has a video and then a recorded sentence; 6
// "Just Video" has only a video; 7 "Just Text" has only a recorded sentence.
export const kTextOverVideoPage = 5;
export const kJustVideoPage = 6;
export const kTextOverVideoFile = "64a73a8e-a50b-4b3f-8665-a608e17eff83.mp4";
export const kJustVideoFile = "eecf9d8b-9134-4180-b51e-21e98218bebb.mp4";
export const kTextOverVideoNarration =
    "i500c0088-a46b-4ee1-980c-82fb2b10c3c7.mp3";
export const kJustTextNarration = "i8cfdc51a-ef47-479e-b166-2b82c8b623de.mp3";

export interface IMediaEvent {
    type: "play" | "playing" | "pause" | "ended";
    tag: "VIDEO" | "AUDIO";
    // The name of the file that the element plays, without the query.
    file: string;
    muted: boolean;
    currentTime: number;
    at: number;
}

export interface IPageTurn {
    // The page label of the page that became the shown one ("Just Video").
    label: string;
    at: number;
}

/**
 * Before the book opens, start recording in the page every play, playing, pause and ended event
 * of every video and audio element (window.__mediaEvents), and each page that becomes the shown
 * one (window.__pageTurns). With `videoRate`, every video plays at that rate, so that a test has
 * time to act while a video plays, or can tell a wait for the video from a fixed delay.
 */
export async function recordMediaEvents(
    page: Page,
    options: { videoRate?: number } = {},
): Promise<void> {
    await page.addInitScript((videoRate) => {
        const events: unknown[] = [];
        (window as any).__mediaEvents = events;
        for (const type of ["play", "playing", "pause", "ended"]) {
            document.addEventListener(
                type,
                (ev) => {
                    const media = ev.target;
                    if (!(media instanceof HTMLMediaElement)) {
                        return;
                    }
                    if (
                        type === "play" &&
                        videoRate &&
                        media instanceof HTMLVideoElement
                    ) {
                        media.playbackRate = videoRate;
                    }
                    events.push({
                        type,
                        tag: media.tagName,
                        file: (media.currentSrc || media.src || "")
                            .split("?")[0]
                            .split("/")
                            .pop(),
                        muted: media.muted,
                        currentTime: media.currentTime,
                        at: performance.now(),
                    });
                },
                true,
            );
        }
        const turns: unknown[] = [];
        (window as any).__pageTurns = turns;
        new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                const slide = mutation.target as Element;
                if (
                    slide.classList.contains("swiper-slide-active") &&
                    !(mutation.oldValue ?? "").includes("swiper-slide-active")
                ) {
                    turns.push({
                        label:
                            slide
                                .querySelector(".bloom-page .pageLabel")
                                ?.textContent?.trim() ?? "",
                        at: performance.now(),
                    });
                }
            }
        }).observe(document, {
            attributes: true,
            attributeFilter: ["class"],
            attributeOldValue: true,
            subtree: true,
        });
    }, options.videoRate);
}

export async function mediaEvents(
    page: Page,
    file?: string,
): Promise<IMediaEvent[]> {
    const events: IMediaEvent[] = await page.evaluate(
        () => (window as any).__mediaEvents,
    );
    return file ? events.filter((e) => e.file === file) : events;
}

export async function pageTurns(page: Page): Promise<IPageTurn[]> {
    return page.evaluate(() => (window as any).__pageTurns);
}

/** The first event of `type` for `file` that matches `filter`, waiting until there is one. */
export async function waitForMediaEvent(
    page: Page,
    file: string,
    type: IMediaEvent["type"],
    filter: (e: IMediaEvent) => boolean = () => true,
    timeout = 15_000,
): Promise<IMediaEvent> {
    const find = async () =>
        (await mediaEvents(page, file)).find(
            (e) => e.type === type && filter(e),
        );
    await expect
        .poll(async () => !!(await find()), {
            message: `${file} should have a "${type}" event`,
            timeout,
        })
        .toBe(true);
    return (await find())!;
}

/** The player's real playback of a video, as against its muted start to show the first frame. */
export const withSound = (e: IMediaEvent) => !e.muted;

/** Wait until the video plays with sound and has got past `seconds`. */
export async function expectVideoPlaying(
    video: Locator,
    seconds = 0.2,
): Promise<void> {
    await expect
        .poll(
            () =>
                video.evaluate(
                    (v: HTMLVideoElement, seconds) =>
                        !v.paused && !v.muted && v.currentTime > seconds,
                    seconds,
                ),
            { message: `the video should play past ${seconds}s` },
        )
        .toBe(true);
}

/**
 * Serve the book with a second video on its "Just Video" page, after the page's own: the video of
 * "Text Over Video", so that the two videos' events can be told apart by file name.
 */
export async function giveJustVideoPageASecondVideo(page: Page): Promise<void> {
    await page.route(
        "**/sign-language-with-talking-book/sign-language-with-talking-book.htm",
        async (route) => {
            const response = await route.fetch();
            const original = await response.text();
            const justVideo = new RegExp(
                `<source src="video/${kJustVideoFile}"></source></video>\\s*</div>`,
            );
            expect(original).toMatch(justVideo);
            const html = original.replace(
                justVideo,
                (first) =>
                    first +
                    `<div class="bloom-videoContainer bloom-leadingElement"><video><source src="video/${kTextOverVideoFile}"></source></video></div>`,
            );
            await route.fulfill({ response, body: html });
        },
    );
}
