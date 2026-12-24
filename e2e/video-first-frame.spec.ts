import { expect, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// Manual case TC-705 "BL-14077 - Bloom Reader video still image": on arriving at
// a video page, the reader sees a still frame of the video, not a grey
// placeholder, before the video starts to play.
//
// bloom-player does its part of that in two steps. As it loads a book, it gives
// every video a 1x1 transparent poster (Video.setAllVideoPostersTo1x1TransparentPNG),
// so that nothing shows where the video is until it has a frame. When a video
// page becomes visible, it starts each video muted and pauses it as soon as a
// frame is painted (showVideoFirstFrameWhenReady), then starts real playback a
// second later (Video.HandlePageVisible). These tests check both steps in the
// real player. Whether Bloom Reader's Android WebView then draws that paused
// frame needs Bloom Reader on a device, so that part of the case stays manual.
//
// sign-language-with-talking-book's pages, by index: 5 is "Text Over Video"
// (video/64a73a8e-...mp4, then narration), 6 is "Just Video"
// (video/eecf9d8b-...mp4), and 4 and 5 come before them.

const kBookUrl = "/testBooks/sign-language-with-talking-book";
const kTransparentPoster =
    "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=";

interface IVideoEvent {
    type: string;
    file: string;
    poster: string | null;
    muted: boolean;
    paused: boolean;
    readyState: number;
    currentTime: number;
    at: number;
    // For a pause: how much the luminance varies across the frame that the
    // video holds, 0 for a frame of one color (or no frame at all).
    frameContrast?: number;
}

// Records each play, playing and pause of every video in the page, with the
// video's state at that moment, in window.__videoEvents.
async function recordVideoEvents(page: Page): Promise<void> {
    await page.addInitScript(() => {
        const events: unknown[] = [];
        (window as any).__videoEvents = events;
        const frameContrast = (video: HTMLVideoElement): number => {
            const canvas = document.createElement("canvas");
            canvas.width = 32;
            canvas.height = 32;
            const context = canvas.getContext("2d");
            if (!context || video.readyState < 2) {
                return 0;
            }
            context.drawImage(video, 0, 0, 32, 32);
            const pixels = context.getImageData(0, 0, 32, 32).data;
            let min = 255;
            let max = 0;
            for (let i = 0; i < pixels.length; i += 4) {
                const luminance =
                    0.299 * pixels[i] +
                    0.587 * pixels[i + 1] +
                    0.114 * pixels[i + 2];
                min = Math.min(min, luminance);
                max = Math.max(max, luminance);
            }
            return max - min;
        };
        for (const type of ["play", "playing", "pause"]) {
            document.addEventListener(
                type,
                (ev) => {
                    const video = ev.target;
                    if (!(video instanceof HTMLVideoElement)) {
                        return;
                    }
                    events.push({
                        type,
                        file: (video.currentSrc || "").split("/").pop(),
                        poster: video.getAttribute("poster"),
                        muted: video.muted,
                        paused: video.paused,
                        readyState: video.readyState,
                        currentTime: video.currentTime,
                        at: performance.now(),
                        frameContrast:
                            type === "pause" ? frameContrast(video) : undefined,
                    });
                },
                true,
            );
        }
    });
}

async function videoEvents(page: Page, file: string): Promise<IVideoEvent[]> {
    const events: IVideoEvent[] = await page.evaluate(
        () => (window as any).__videoEvents,
    );
    return events.filter((event) => event.file === file);
}

const kVideoPages = [
    {
        name: "Text Over Video",
        pageBefore: 4,
        file: "64a73a8e-a50b-4b3f-8665-a608e17eff83.mp4",
    },
    {
        name: "Just Video",
        pageBefore: 5,
        file: "eecf9d8b-9134-4180-b51e-21e98218bebb.mp4",
    },
];

for (const videoPage of kVideoPages) {
    test(`TC-705: turning to the "${videoPage.name}" page shows the video's first frame, paused, before it plays`, { tag: "@webkit" }, async ({
        page,
        browserName,
    }) => {
        test.skip(
            browserName === "webkit",
            "In Playwright's WebKit on Windows, a video that has not played reports the currentTime of the video that played last (seen on a plain page without the player), so the times that this test reads mean nothing there",
        );
        await recordVideoEvents(page);
        const player = new PlayerPage(page);
        await player.gotoBook(kBookUrl, {
            "start-page": String(videoPage.pageBefore),
        });

        // The book's videos have the transparent poster from the time it
        // loads, before their page is visited, so the browser's default
        // placeholder never shows.
        const video = page.locator(
            `video:has(source[src$="${videoPage.file}"])`,
        );
        await expect(video).toHaveAttribute("poster", kTransparentPoster);
        expect(await videoEvents(page, videoPage.file)).toEqual([]);

        await player.goToNextPage();
        await expect(player.activePage().locator("video")).toHaveCount(1);

        // The player starts the video muted to get a frame, while the
        // transparent poster still hides the video, and pauses it on the
        // first frame that is painted.
        await expect
            .poll(async () =>
                (await videoEvents(page, videoPage.file)).map((e) => e.type),
            )
            .toEqual(expect.arrayContaining(["play", "playing", "pause"]));
        const [priming, ...rest] = await videoEvents(page, videoPage.file);
        expect(priming.type).toBe("play");
        expect(priming.muted).toBe(true);
        expect(priming.poster).toBe(kTransparentPoster);
        const firstPause = rest.find((e) => e.type === "pause")!;
        expect(firstPause.readyState).toBeGreaterThanOrEqual(2);
        // "the first (or maybe second) frame" (Video.HandlePageVisible)
        expect(firstPause.currentTime).toBeLessThan(0.25);
        // A frame of the video, with its picture in it, and not a frame of
        // one color.
        expect(firstPause.frameContrast).toBeGreaterThan(30);

        // While the video is paused on that frame, it shows the frame: the
        // poster is gone and the video is not muted any more.
        const activeVideo = player.activePage().locator("video");
        await expect(activeVideo).not.toHaveAttribute("poster");
        expect(
            await activeVideo.evaluate((v: HTMLVideoElement) => v.muted),
        ).toBe(false);

        // About a second later, the video plays for real, from that frame.
        await expect
            .poll(
                async () =>
                    (await videoEvents(page, videoPage.file)).filter(
                        (e) => e.type === "play" && !e.muted,
                    ).length,
                { timeout: 10_000 },
            )
            .toBeGreaterThan(0);
        const realPlay = (await videoEvents(page, videoPage.file)).find(
            (e) => e.type === "play" && !e.muted,
        )!;
        // Real playback waits a second from when the page became visible,
        // which is when the priming started.
        expect(realPlay.at - priming.at).toBeGreaterThan(900);
        expect(realPlay.currentTime).toBeLessThan(0.25);
        await expect
            .poll(() =>
                activeVideo.evaluate((v: HTMLVideoElement) => v.currentTime),
            )
            .toBeGreaterThan(0.5);
    });
}
