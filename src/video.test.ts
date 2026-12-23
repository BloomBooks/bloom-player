import { describe, expect, test, vi } from "vitest";

vi.mock("./bloom-player-core", () => ({
    BloomPlayerCore: {
        storeVideoAnalytics: () => {},
    },
}));

import { Video } from "./video";
import {
    playAllVideo,
    PlayFailed,
    PlayUnblocked,
    showVideoFirstFrameWhenReady,
} from "./shared/narration";

describe("Video.pageHasVideo", () => {
    test("returns true for a visible video container", () => {
        const page = document.createElement("div");
        const container = document.createElement("div");
        container.classList.add("bloom-videoContainer");
        container.appendChild(document.createElement("video"));
        page.appendChild(container);

        expect(Video.pageHasVideo(page)).toBe(true);
    });

    test("returns true when the video container is display:none", () => {
        const page = document.createElement("div");
        const container = document.createElement("div");
        container.classList.add("bloom-videoContainer");
        container.style.display = "none";
        container.appendChild(document.createElement("video"));
        page.appendChild(container);

        expect(Video.pageHasVideo(page)).toBe(true);
    });

    test("returns true when an ancestor of the video container is hidden", () => {
        const page = document.createElement("div");
        const hiddenWrapper = document.createElement("div");
        hiddenWrapper.style.display = "none";
        const container = document.createElement("div");
        container.classList.add("bloom-videoContainer");
        container.appendChild(document.createElement("video"));
        hiddenWrapper.appendChild(container);
        page.appendChild(hiddenWrapper);

        expect(Video.pageHasVideo(page)).toBe(true);
    });

    test("returns true when the video container has visibility:hidden", () => {
        const page = document.createElement("div");
        const container = document.createElement("div");
        container.classList.add("bloom-videoContainer");
        container.style.visibility = "hidden";
        container.appendChild(document.createElement("video"));
        page.appendChild(container);

        expect(Video.pageHasVideo(page)).toBe(true);
    });

    test("returns false when there is no video element", () => {
        const page = document.createElement("div");
        const container = document.createElement("div");
        container.classList.add("bloom-videoContainer");
        page.appendChild(container);

        expect(Video.pageHasVideo(page)).toBe(false);
    });

    test("resumes autoplay-blocked sequence and clears blocked classes", async () => {
        vi.useFakeTimers();
        const playFailed = vi.fn();
        const playUnblocked = vi.fn();
        PlayFailed.subscribe(playFailed);
        PlayUnblocked.subscribe(playUnblocked);

        try {
            const page = document.createElement("div");
            page.classList.add("bloom-page");

            const firstContainer = document.createElement("div");
            firstContainer.classList.add("bloom-videoContainer");
            const firstVideo = document.createElement("video");
            firstContainer.appendChild(firstVideo);
            page.appendChild(firstContainer);

            const secondContainer = document.createElement("div");
            secondContainer.classList.add("bloom-videoContainer");
            const secondVideo = document.createElement("video");
            secondContainer.appendChild(secondVideo);
            page.appendChild(secondContainer);

            document.body.appendChild(page);

            const firstPlay = vi.fn(() => Promise.resolve());
            const secondPlay = vi.fn(() => Promise.resolve());
            Object.defineProperty(firstVideo, "play", { value: firstPlay });
            Object.defineProperty(secondVideo, "play", { value: secondPlay });
            Object.defineProperty(secondVideo, "readyState", {
                value: HTMLMediaElement.HAVE_CURRENT_DATA,
                configurable: true,
            });

            const manager = new Video();
            manager.HandlePageBeforeVisible(page);
            (manager as any).enterAutoplayBlockedMode([
                firstVideo,
                secondVideo,
            ]);

            expect(playFailed).toHaveBeenCalledTimes(1);
            expect(firstContainer.classList.contains("autoplayBlocked")).toBe(
                true,
            );
            expect(
                firstContainer.classList.contains("autoplayBlockedPrimary"),
            ).toBe(true);
            expect(firstContainer.classList.contains("paused")).toBe(true);
            expect(
                secondContainer.classList.contains("autoplayBlockedSuppressed"),
            ).toBe(true);

            firstVideo.dispatchEvent(
                new MouseEvent("click", { bubbles: true, cancelable: true }),
            );
            await Promise.resolve();

            expect(playUnblocked).toHaveBeenCalledTimes(1);
            expect(firstContainer.classList.contains("autoplayBlocked")).toBe(
                false,
            );
            expect(
                firstContainer.classList.contains("autoplayBlockedPrimary"),
            ).toBe(false);
            expect(
                secondContainer.classList.contains("autoplayBlockedSuppressed"),
            ).toBe(false);
            expect(firstContainer.classList.contains("paused")).toBe(false);
            expect(secondContainer.classList.contains("paused")).toBe(false);
            expect(firstPlay).toHaveBeenCalledTimes(1);
            expect(secondPlay).toHaveBeenCalledTimes(1);

            firstVideo.dispatchEvent(new Event("ended"));
            await Promise.resolve();

            expect(secondPlay).toHaveBeenCalledTimes(2);

            vi.runOnlyPendingTimers();
        } finally {
            PlayFailed.unsubscribe(playFailed);
            PlayUnblocked.unsubscribe(playUnblocked);
            vi.useRealTimers();
        }
    });

    test("autoplay-unblock priming does not pause second video during real playback", async () => {
        vi.useFakeTimers();
        try {
            const page = document.createElement("div");
            page.classList.add("bloom-page");

            const firstContainer = document.createElement("div");
            firstContainer.classList.add("bloom-videoContainer");
            const firstVideo = document.createElement("video");
            firstContainer.appendChild(firstVideo);
            page.appendChild(firstContainer);

            const secondContainer = document.createElement("div");
            secondContainer.classList.add("bloom-videoContainer");
            const secondVideo = document.createElement("video");
            secondContainer.appendChild(secondVideo);
            page.appendChild(secondContainer);

            document.body.appendChild(page);

            const firstPlay = vi.fn(() => Promise.resolve());
            const secondPlay = vi.fn(() => Promise.resolve());
            const secondPause = vi.fn();
            Object.defineProperty(firstVideo, "play", { value: firstPlay });
            Object.defineProperty(secondVideo, "play", { value: secondPlay });
            Object.defineProperty(secondVideo, "pause", { value: secondPause });
            Object.defineProperty(secondVideo, "readyState", {
                value: HTMLMediaElement.HAVE_CURRENT_DATA,
                configurable: true,
            });

            const manager = new Video();
            manager.HandlePageBeforeVisible(page);
            (manager as any).enterAutoplayBlockedMode([
                firstVideo,
                secondVideo,
            ]);

            firstVideo.dispatchEvent(
                new MouseEvent("click", { bubbles: true, cancelable: true }),
            );
            await Promise.resolve();

            // First video ends quickly, so second real playback starts before the
            // priming listener timeout would remove itself.
            firstVideo.dispatchEvent(new Event("ended"));
            await Promise.resolve();

            // Simulate second video beginning actual playback.
            secondVideo.dispatchEvent(new Event("playing"));
            await Promise.resolve();

            expect(secondPlay).toHaveBeenCalledTimes(2);
            expect(secondPause).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("one video at a time", () => {
    // A page with this many videos, whose play and pause work as a browser's do.
    function makePlayingPage(count: number) {
        const page = document.createElement("div");
        page.classList.add("bloom-page");
        const videos = Array.from({ length: count }, () => {
            const container = document.createElement("div");
            container.classList.add("bloom-videoContainer");
            const video = document.createElement("video");
            let paused = true;
            Object.defineProperty(video, "paused", { get: () => paused });
            video.play = () => {
                paused = false;
                video.dispatchEvent(new Event("play"));
                return Promise.resolve();
            };
            video.pause = () => {
                if (paused) return;
                paused = true;
                video.dispatchEvent(new Event("pause"));
            };
            container.appendChild(video);
            page.appendChild(container);
            return video;
        });
        document.body.appendChild(page);
        const manager = new Video();
        manager.HandlePageBeforeVisible(page);
        const playing = () =>
            videos.map((v, i) => (v.paused ? -1 : i)).filter((i) => i >= 0);
        const click = (i: number) =>
            videos[i].dispatchEvent(
                new MouseEvent("click", { bubbles: true, cancelable: true }),
            );
        return { page, videos, manager, playing, click };
    }

    test("a click on a video stops the one that is playing", () => {
        const { manager, videos, playing, click } = makePlayingPage(2);
        manager.playAllVideo(videos);
        expect(playing()).toEqual([0]);

        click(1);

        expect(playing()).toEqual([1]);
    });

    test("a click on a video stops one that a game's Show Answer is playing, or pauses it", () => {
        const { videos, playing, click } = makePlayingPage(2);
        playAllVideo([videos[0]], () => {});
        expect(playing()).toEqual([0]);

        click(0);
        expect(playing()).toEqual([]);

        playAllVideo([videos[0]], () => {});
        click(1);
        expect(playing()).toEqual([1]);
    });

    test("the player's Pause and Play leave one video playing after a game's Show Answer", () => {
        const { videos, manager, playing } = makePlayingPage(2);
        playAllVideo([videos[1]], () => {});

        manager.pause();
        expect(playing()).toEqual([]);

        playAllVideo([videos[1]], () => {});
        manager.playAllVideo(videos);
        expect(playing()).toEqual([0]);
    });

    test("a click on a video that only shows its first frame plays it", () => {
        const { videos, playing, click } = makePlayingPage(1);
        showVideoFirstFrameWhenReady(videos[0]);
        expect(videos[0].muted).toBe(true);

        click(0);

        expect(playing()).toEqual([0]);
        expect(videos[0].muted).toBe(false);
    });

    test("a click pauses, and Play goes on with, a video that a game started", () => {
        const { videos, playing, click } = makePlayingPage(1);
        void videos[0].play();
        videos[0].currentTime = 3;

        click(0);
        expect(playing()).toEqual([]);
        expect(videos[0].currentTime).toBe(3);

        click(0);
        expect(playing()).toEqual([0]);
        expect(videos[0].currentTime).toBe(3);
    });

    test("the click that ends a tap on a draggable video leaves it playing", () => {
        const { videos, playing, click } = makePlayingPage(1);
        videos[0].parentElement!.setAttribute("data-draggable-id", "piece");
        // The game starts such a video on pointerdown.
        void videos[0].play();

        click(0);

        expect(playing()).toEqual([0]);
    });

    test("stopVideosOfPage stops the video, plays none of those after it, and leaves it playable", async () => {
        const { page, videos, manager, playing, click } = makePlayingPage(2);
        manager.playAllVideo(videos);
        await Promise.resolve();
        videos[0].currentTime = 3;

        manager.stopVideosOfPage(page);
        expect(playing()).toEqual([]);
        expect(videos[0].currentTime).toBe(0);
        videos[0].dispatchEvent(new Event("ended"));
        expect(playing()).toEqual([]);

        click(0);
        expect(playing()).toEqual([0]);
    });
});
