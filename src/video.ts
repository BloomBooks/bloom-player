import LiteEvent from "./shared/event";
import { getCurrentPlayer } from "./currentPlayer";
import { isMacOrIOS } from "./utilities/osUtils";
import {
    cancelVideoFirstFramePriming,
    currentPlaybackMode,
    setCurrentPlaybackMode,
    PlaybackMode,
    hideVideoError,
    hideVideoAutoplayBlockedHint,
    isDefiniteVideoPlaybackSupportFailure,
    isPausedAtFirstFrame,
    isPrimingFirstFrame,
    isTransientVideoPlayFailure,
    PlayFailed,
    PlayUnblocked,
    showVideoFirstFrameWhenReady,
    showVideoError,
    stopPlayAllVideoPlayback,
    takeOverFromPlayAllVideo,
} from "./shared/narration";
import { getPlayIcon } from "./playIcon";
import { getPauseIcon } from "./pauseIcon";
import { getReplayIcon } from "./replayIcon";

export interface IPageVideoComplete {
    page: HTMLElement;
    videos: HTMLVideoElement[];
}

// class Video contains functionality to get videos to play properly in bloom-player
export class Video {
    private static readonly autoplayBlockedClassNames = [
        "autoplayBlocked",
        "autoplayBlockedPrimary",
        "autoplayBlockedSuppressed",
    ];

    private currentPage: HTMLDivElement;
    private currentVideoElement: HTMLVideoElement | undefined;
    private currentVideoStartTime: number = 0;
    private isPlayingSingleVideo: boolean = false;
    // The current video, when a game started it and not this class (see takeChargeOf).
    private videoStartedByGame: HTMLVideoElement | undefined;
    private videosWithButtons = new WeakSet<HTMLVideoElement>();
    private transientPlayRetryCounts = new WeakMap<HTMLVideoElement, number>();
    private playAllVideoGeneration: number = 0;
    private autoplayBlockedSequence: HTMLVideoElement[] | undefined;
    private delayedAutoplayTimeoutId: number | undefined;
    private hasStartedPlaybackOnCurrentPage: boolean = false;

    public PageVideoComplete: LiteEvent<IPageVideoComplete>;

    public static pageHasVideo(page: HTMLElement): boolean {
        return !!Video.getAllVideoElements(page).length;
    }

    // configure one of the icons we display over videos. We put a div around it and apply
    // various classes and append it to the parent of the video.
    private wrapVideoIcon(
        videoElement: HTMLVideoElement,
        icon: HTMLElement,
        iconClass: string,
    ): HTMLElement {
        const wrapper = document.createElement("div");
        wrapper.classList.add("videoControlContainer");
        wrapper.appendChild(icon);
        wrapper.classList.add(iconClass);
        icon.classList.add("videoControl");
        videoElement.parentElement?.appendChild(wrapper);
        return icon;
    }

    // A 1x1 transparent GIF to use as a poster. This gets copied into every video element in the book,
    // so I did some hunting to find the shortest possible string. Using a data-image for the poster
    // saves the browser having to load it from a file, avoids a network request, and should make
    // absolutely sure nothing is shown before the poster!
    private static onePixelTransparentPoster =
        "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=";

    // Running this on the whole document as we load it makes sure that whatever happens
    // as we switch pages, load pages, transition between pages, etc., we never see
    // anything where the video should be until we start playing it.
    // (Other code makes sure we show the first frame as soon as possible.)
    public static setAllVideoPostersTo1x1TransparentPNG(root: HTMLElement) {
        const videos = root.getElementsByTagName("video");
        for (let i = 0; i < videos.length; i++) {
            const video = videos[i];
            video.setAttribute("poster", Video.onePixelTransparentPoster);
        }
    }
    // Work we prefer to do before the page is visible. This makes sure that when the video
    // is loaded it will begin to play automatically.
    public HandlePageBeforeVisible(page: HTMLElement) {
        this.currentPage = page as HTMLDivElement;
        if (!Video.pageHasVideo(this.currentPage)) {
            this.currentVideoElement = undefined;
            return;
        }
        Video.getAllVideoElements(this.currentPage).forEach((videoElement) => {
            videoElement.removeAttribute("controls");
            videoElement.addEventListener("click", this.handleVideoClick);
            videoElement.addEventListener("play", this.markWhetherRunning);
            videoElement.addEventListener("pause", this.markWhetherRunning);
            videoElement.addEventListener("ended", this.markWhetherRunning);
            if (!this.videosWithButtons.has(videoElement)) {
                this.videosWithButtons.add(videoElement);
                this.addButtons(videoElement);
            }
            // Prevent iOS from opening the video in a fullscreen/PiP pop-up window,
            // which breaks playback (especially for draggable videos). See BL-16146.
            videoElement.setAttribute("playsinline", "");
            videoElement.setAttribute("webkit-playsinline", "");
            videoElement.setAttribute("disablePictureInPicture", "");
            // These settings are useful if we use the built-in controls.
            // videoElement.setAttribute(
            //     "controlsList",
            //     "noplaybackrate nofullscreen nodownload noremoteplayback"
            // );
            if (videoElement.currentTime !== 0) {
                // in case we previously played this video and are returning to this page...
                videoElement.currentTime = 0;
            }
        });
    }

    // The Play and Replay buttons that show over the video when it is stopped.
    private addButtons(videoElement: HTMLVideoElement) {
        const playButton = this.wrapVideoIcon(
            videoElement,
            // Alternatively, we could import the Material UI icon, make this file a TSX, and use
            // ReactDom.render to render the icon into the div. But just creating the SVG
            // ourselves (as these methods do) seems more natural to me. We would not be using
            // React for anything except to make use of an image which unfortunately is only
            // available by default as a component.
            getPlayIcon("#ffffff"),
            "videoPlayIcon",
        );
        playButton.addEventListener("click", this.handlePlayClick);
        const replayButton = this.wrapVideoIcon(
            videoElement,
            getReplayIcon("#ffffff"),
            "videoReplayIcon",
        );
        replayButton.addEventListener("click", this.handleReplayClick);
    }

    public HandlePageVisible(bloomPage: HTMLElement, isPaused: () => boolean) {
        this.pauseCurrentVideo();
        this.forgetCurrentVideo();
        this.currentPage = bloomPage as HTMLDivElement;
        this.hasStartedPlaybackOnCurrentPage = false;
        this.clearDelayedAutoplayTimeout();
        this.resetAutoplayBlockedState();
        if (!Video.pageHasVideo(this.currentPage)) {
            this.currentVideoElement = undefined;
            return;
        }
        var videoControls = this.currentPage.getElementsByClassName(
            "videoControlContainer",
        );
        if (videoControls.length === 0) {
            // We haven't initialized the video controls yet; probably because we
            // jumped to this page without a sliding transition.
            this.HandlePageBeforeVisible(this.currentPage);
        }
        if (isPaused()) {
            // This will show the on-video controls to allow them to be individually started,
            // and provide a visual clue that they are videos.
            this.markAllVideosPaused();
        }
        const videos = this.getVideoElements();
        if (videos.length === 0) {
            this.currentVideoElement = undefined;
            if (this.PageVideoComplete) {
                this.PageVideoComplete.raise({
                    page: this.currentPage,
                    videos: Video.getAllVideoElements(this.currentPage),
                });
            }
            return;
        }
        let firstVideo: HTMLVideoElement | undefined;
        let loading = true;
        for (const video of videos) {
            if (!firstVideo) {
                firstVideo = video;
            }
            // We ideally want to show the first frame of each video without starting motion
            // for a second or so to let the user take in the page as a whole, before starting
            // to play the first one.
            // This is automatic with some browsers, but not all, especially
            // the one in Android WebView that BloomReader uses.
            // To get as close as we can, we immediately tell the videos
            // to play, and quickly pause each when it starts playing.
            // That leaves it frozen on the first (or maybe second) frame.
            // Then after a second, we start playing the first one normally.
            // Just in case it takes more than a second to load the first frame,
            // we set a flag to avoid pausing it if the main playback already started.
            // Another reason for starting the video immediately is that
            // browsers are increasingly blocking videos with audio from
            // autoplaying (e.g., this was previously a problem on iOS and Mac).
            // Starting it immediately in response to a user action
            // (the page turning) seems to satisfy that requirement,
            // though a Refresh can still put us in a state where we want to play
            // video on the first page and the browser insists the user hasn't interacted.
            showVideoFirstFrameWhenReady(
                video,
                () => loading || isPaused() || video != firstVideo,
                () => {
                    if (video === firstVideo) {
                        this.enterAutoplayBlockedMode(videos);
                    }
                },
            );
        }
        // If we're not paused, we will resume playing after the initial 1s pause.
        if (firstVideo) {
            this.delayedAutoplayTimeoutId = window.setTimeout(() => {
                loading = false;
                this.delayedAutoplayTimeoutId = undefined;
                if (
                    !isPaused() &&
                    !this.autoplayBlockedSequence &&
                    !this.hasStartedPlaybackOnCurrentPage
                ) {
                    this.playAllVideo(videos);
                }
            }, 1000);
        }
    }

    private clearDelayedAutoplayTimeout(): void {
        if (this.delayedAutoplayTimeoutId !== undefined) {
            window.clearTimeout(this.delayedAutoplayTimeoutId);
            this.delayedAutoplayTimeoutId = undefined;
        }
    }

    private static getAllVideoElements(page: HTMLElement): HTMLVideoElement[] {
        return Array.from(page.getElementsByClassName("bloom-videoContainer"))
            .map((container) => container.getElementsByTagName("video")[0])
            .filter((video) => video !== undefined);
    }

    private static getVideoElements(page: HTMLElement): HTMLVideoElement[] {
        return Video.getAllVideoElements(page)
            .filter((container) =>
                Video.isElementVisible(
                    container.closest(".bloom-videoContainer") as HTMLElement,
                ),
            )
            .filter((video) => video !== undefined);
    }

    // Hidden feedback elements (for example drag-item-correct/drag-item-wrong)
    // can contain videos that should not autoplay until made visible.
    private static isElementVisible(element: HTMLElement): boolean {
        let current: HTMLElement | null = element;
        while (current) {
            const style = window.getComputedStyle(current);
            if (style.display === "none" || style.visibility === "hidden") {
                return false;
            }
            current = current.parentElement;
        }
        return true;
    }
    private getVideoElements(): HTMLVideoElement[] {
        return Video.getVideoElements(this.currentPage);
    }

    // Handles a click on the play button, or simply a click on the video itself.
    private handlePlayClick = (ev: MouseEvent) => {
        ev.stopPropagation(); // we don't want the navigation bar to toggle on and off
        ev.preventDefault();
        if (this.resumeAutoplayBlockedSequenceIfNeeded()) {
            return;
        }
        const video = (ev.target as HTMLElement)
            ?.closest(".bloom-videoContainer")
            ?.getElementsByTagName("video")[0];
        if (!video) {
            return; // should not happen
        }
        this.fadePlayButton(video);
        if (video === this.currentVideoElement) {
            this.play(); // we may have paused before all videos played, resume the sequence.
        } else {
            // a video we were not currently playing, start from the beginning.
            this.replaySingleVideo(video);
        }
    };

    private handleVideoClick = (ev: MouseEvent) => {
        const video = ev.currentTarget as HTMLVideoElement;
        // One that plays only until its first frame shows looks stopped to the reader.
        if (video.paused || isPrimingFirstFrame(video)) {
            this.handlePlayClick(ev);
        } else {
            this.handlePauseClick(ev);
        }
    };

    // Whatever plays the video, this class or a game (its Show Answer, its Correct and Wrong screens, or
    // its script), its container has the class "running" while it plays, so that the stylesheet keeps the
    // Play and Replay buttons off it. The class "paused", which shows them, comes once it stops, and is on
    // no video of the page while one plays.
    private markWhetherRunning = (ev: Event) => {
        const video = ev.currentTarget as HTMLVideoElement;
        const container = video.closest(".bloom-videoContainer");
        const isRunning = !video.paused && !video.ended;
        if (isRunning) {
            container?.classList.add("running");
        } else {
            container?.classList.remove("running");
        }
        if (
            // The game plays its pieces, which have no buttons.
            video.closest("[data-draggable-id]") ||
            isPrimingFirstFrame(video) ||
            isPausedAtFirstFrame(video)
        ) {
            return;
        }
        if (isRunning) {
            cancelVideoFirstFramePriming(video); // a script may have played it without this
            this.removePausedClasses();
            if (video !== this.currentVideoElement) this.takeChargeOf(video);
            return;
        }
        const isAnotherRunning = Array.from(
            this.currentPage.getElementsByClassName("running"),
        ).some((element) => !element.closest("[data-draggable-id]"));
        if (!isAnotherRunning) {
            container?.classList.add("paused");
        }
        if (video.ended && video === this.videoStartedByGame) {
            this.markAllVideosPaused();
            this.reportCurrentVideoPlayed();
            this.forgetCurrentVideo();
        }
    };

    // Makes a video that a game started the current one, so that a tap pauses it, Play goes on with it,
    // and stopVideosOfPage stops it, as for a video that this class started. The game still hears when it
    // ends.
    private takeChargeOf(video: HTMLVideoElement) {
        this.reportCurrentVideoPlayed();
        this.currentVideoElement = video;
        this.videoStartedByGame = video;
        this.isPlayingSingleVideo = true;
        this.currentVideoStartTime = video.currentTime || 0;
    }

    private forgetCurrentVideo() {
        this.currentVideoElement = undefined;
        this.videoStartedByGame = undefined;
        this.isPlayingSingleVideo = false;
    }

    // After a click on the video or Play (or even Replay) button, the Play button
    // fades out over a second.
    // I think this code would do so even if the button wasn't visible before calling this,
    // (that is, it would flash on and then fade out). Youtube does something like that
    // so it's probably a good thing. But I don't think this function can currently
    // be called in a situation where the button is not visible.
    private fadePlayButton(video: HTMLVideoElement) {
        const playIconContainer = this.getPlayIconContainer(video);
        if (!playIconContainer) {
            return;
        }

        this.stopPlayButtonContainerFade(playIconContainer);
        // Restart the animation by forcing a reflow before re-adding the class.
        void playIconContainer.offsetWidth;
        playIconContainer.classList.add("videoPlayIcon-flash");

        const timeoutId = window.setTimeout(() => {
            this.stopPlayButtonContainerFade(playIconContainer);
        }, 1000);
        playIconContainer.dataset.fadeTimeout = timeoutId.toString();
    }

    private getPlayIconContainer(video: HTMLVideoElement): HTMLElement | null {
        return (
            video
                .closest(".bloom-videoContainer")
                ?.querySelector<HTMLElement>(
                    ".videoControlContainer.videoPlayIcon",
                ) ?? null
        );
    }

    // Remove all traces of a fade in progress or completed.
    // This allows us to use animation-fill-mode: forwards in the CSS,
    // which leaves the button invisible at the end of the fade, but
    // also allows us to cancel an in-progress fade.
    private stopPlayButtonContainerFade(playIconContainer: HTMLElement) {
        const existingTimeout = playIconContainer.dataset.fadeTimeout;
        if (existingTimeout) {
            window.clearTimeout(Number(existingTimeout));
            delete playIconContainer.dataset.fadeTimeout;
        }
        playIconContainer.classList.remove("videoPlayIcon-flash");
        playIconContainer.style.removeProperty("opacity");
    }

    private stopPlayButtonFade(video: HTMLVideoElement) {
        const playIconContainer = this.getPlayIconContainer(video);
        if (playIconContainer) {
            this.stopPlayButtonContainerFade(playIconContainer);
        }
    }

    private handleReplayClick = (ev: MouseEvent) => {
        ev.stopPropagation(); // we don't want the navigation bar to toggle on and off
        ev.preventDefault();
        const video = (ev.target as HTMLElement)
            ?.closest(".bloom-videoContainer")
            ?.getElementsByTagName("video")[0];
        if (!video) {
            return; // should not happen
        }
        this.replaySingleVideo(video);
    };

    public play() {
        if (
            currentPlaybackMode === PlaybackMode.VideoPlaying &&
            // A game may have paused it.
            !this.currentVideoElement?.paused
        ) {
            return; // no change.
        }
        if (this.resumeAutoplayBlockedSequenceIfNeeded()) {
            return;
        }
        setCurrentPlaybackMode(PlaybackMode.VideoPlaying);
        if (this.isPlayingSingleVideo)
            this.playAllVideo([this.currentVideoElement!]);
        else this.resumePlayAllVideo();
    }

    private resumePlayAllVideo() {
        const allVideoElements = this.getVideoElements();
        let videoElements = allVideoElements;
        if (this.currentVideoElement) {
            // get subset of allVideoElements starting with currentVideoElement
            const startIndex = allVideoElements.indexOf(
                this.currentVideoElement,
            );
            videoElements = allVideoElements.slice(startIndex);
        }
        this.playAllVideo(videoElements);
    }

    // This is called when the user clicks a playing video (previously also from an on-video
    // pause button, but we removed that).
    // Unlike when pause is done from the control bar, we add a class that shows some buttons.
    public handlePauseClick = (ev: MouseEvent) => {
        ev.stopPropagation(); // we don't want the navigation bar to toggle on and off
        ev.preventDefault();
        this.pause();
    };

    public pause() {
        // A video that a game plays, for Show Answer or its Correct and Wrong screens, pauses where it
        // is, like any other.
        const video = this.currentVideoElement;
        if (video) {
            takeOverFromPlayAllVideo(video);
        } else {
            stopPlayAllVideoPlayback();
        }
        if (
            currentPlaybackMode == PlaybackMode.VideoPaused &&
            // A game starts a video without changing the mode.
            (!video || video.paused)
        ) {
            return;
        }
        this.pauseCurrentVideo();
        // A scripted game may play a recording along with its video, which goes on.
        if (currentPlaybackMode !== PlaybackMode.AudioPlaying) {
            setCurrentPlaybackMode(PlaybackMode.VideoPaused);
        }
    }

    private pauseCurrentVideo() {
        // This also cleans up after the last one finishes.
        if (this.currentPage) {
            Array.from(
                this.currentPage.getElementsByClassName("playing"),
            ).forEach((element) => element.classList.remove("playing"));
        }
        const videoElement = this.currentVideoElement;
        if (!videoElement) {
            return; // no change
        }
        if (
            videoElement.currentTime > 0 &&
            !videoElement.paused &&
            !videoElement.ended
        ) {
            // It's playing, and we're about to stop it...report how long it's been going.
            this.reportCurrentVideoPlayed();
        }
        const container = videoElement?.closest(
            ".bloom-videoContainer",
        ) as HTMLDivElement | null;
        container?.classList.add("paused");
        this.stopPlayButtonFade(videoElement);
        videoElement.pause();
    }

    // Reports what has played of the current video since it started or was last reported.
    private reportCurrentVideoPlayed() {
        const time = this.currentVideoElement?.currentTime ?? 0;
        if (time > this.currentVideoStartTime) {
            this.reportVideoPlayed(time - this.currentVideoStartTime);
            this.currentVideoStartTime = time;
        }
    }

    private reportVideoPlayed(duration: number) {
        getCurrentPlayer()?.storeVideoAnalytics(duration);
    }

    public hidingPage() {
        this.clearDelayedAutoplayTimeout();
        this.hasStartedPlaybackOnCurrentPage = false;
        this.resetAutoplayBlockedState();
        this.pauseCurrentVideo(); // but don't set paused state.
    }

    /**
     * Stops whichever of the page's own videos is playing and any that are waiting for their turn,
     * and puts the stopped one back at its start. The reader can still play each of them.
     */
    public stopVideosOfPage(page: HTMLElement) {
        if (page !== this.currentPage || !Video.pageHasVideo(page)) {
            return;
        }
        this.playAllVideoGeneration++; // the videos waiting for their turn don't get it
        this.clearDelayedAutoplayTimeout();
        const video = this.currentVideoElement;
        if (this.autoplayBlockedSequence) {
            return; // nothing is playing
        }
        // In the first second of a page its videos only show their first frame. They will not start by
        // themselves now, so they too need their buttons.
        if (video) {
            this.pauseCurrentVideo();
            video.currentTime = 0;
        }
        this.forgetCurrentVideo();
        this.markAllVideosPaused();
    }

    public replaySingleVideo(video: HTMLVideoElement) {
        // Only one video plays at a time (see also playAllVideo).
        if (video !== this.currentVideoElement) {
            this.pauseCurrentVideo();
        }
        video.currentTime = 0;
        this.isPlayingSingleVideo = true;
        this.playAllVideo([video]);
    }

    private removePausedClasses(): void {
        Array.from(this.currentPage.getElementsByClassName("paused")).forEach(
            (element) => element.classList.remove("paused"),
        );
    }

    private markAllVideosPaused(): void {
        Array.from(
            this.currentPage.getElementsByClassName("bloom-videoContainer"),
        ).forEach((element) => {
            if (!element.closest(".bloom-canvas-element[data-draggable-id]"))
                element.classList.add("paused");
            const video = element.getElementsByTagName("video")[0];
            if (video) {
                this.stopPlayButtonFade(video);
            }
        });
    }

    private setContainerClasses(
        video: HTMLVideoElement,
        classesToAdd: string[],
    ): void {
        const container = video.closest(".bloom-videoContainer");
        if (!container) {
            return;
        }
        container.classList.remove(...Video.autoplayBlockedClassNames);
        classesToAdd.forEach((className) => container.classList.add(className));
    }

    private clearAutoplayBlockedUi(): void {
        if (!this.currentPage) {
            return;
        }
        Array.from(
            this.currentPage.getElementsByClassName("bloom-videoContainer"),
        ).forEach((element) => {
            element.classList.remove(...Video.autoplayBlockedClassNames);
        });
    }

    private resetAutoplayBlockedState(): void {
        this.clearAutoplayBlockedUi();
        this.autoplayBlockedSequence = undefined;
    }

    private resumeAutoplayBlockedSequenceIfNeeded(): boolean {
        if (!this.autoplayBlockedSequence?.length) {
            return false;
        }
        this.resumeAfterAutoplayBlockedUserClick();
        return true;
    }

    private enterAutoplayBlockedMode(videos: HTMLVideoElement[]): void {
        if (!videos.length || this.autoplayBlockedSequence) {
            return;
        }
        this.clearDelayedAutoplayTimeout();
        this.autoplayBlockedSequence = videos;
        const firstVideo = videos[0];
        this.currentVideoElement = firstVideo;
        this.isPlayingSingleVideo = false;
        setCurrentPlaybackMode(PlaybackMode.VideoPaused);
        PlayFailed?.raise();

        videos.forEach((video, index) => {
            if (index === 0) {
                this.setContainerClasses(video, [
                    "autoplayBlocked",
                    "autoplayBlockedPrimary",
                    "paused",
                ]);
            } else {
                this.setContainerClasses(video, ["autoplayBlockedSuppressed"]);
                video
                    .closest(".bloom-videoContainer")
                    ?.classList.remove("paused");
            }
        });
    }

    private resumeAfterAutoplayBlockedUserClick(): void {
        const videos = this.autoplayBlockedSequence;
        if (!videos || !videos.length) {
            return;
        }

        this.autoplayBlockedSequence = undefined;
        this.clearDelayedAutoplayTimeout();
        this.clearAutoplayBlockedUi();
        PlayUnblocked?.raise();

        const firstVideo = videos[0];
        videos.forEach((video) => {
            if (video !== firstVideo) {
                // Start later videos so their first frame can appear, but do not let a
                // lingering listener that is waiting for the first frame to play
                // pause the video's real turn in the sequence.
                showVideoFirstFrameWhenReady(
                    video,
                    () => this.currentVideoElement !== video,
                );
            }
        });

        this.isPlayingSingleVideo = false;
        this.playAllVideo(videos);
    }

    // Play the specified elements, one after the other. When the last completes, raise the PageVideoComplete event.
    //
    // Note, there is a very similar function in narration.ts. It would be nice to combine them, but
    // this one must be here and must be part of the Video class so it can handle play/pause, analytics, etc.
    /**
     * Play the specified elements, one after the other. When the last completes, raise the PageVideoComplete event.
     * This method is the public API and hides the generation argument from external callers.
     */
    public playAllVideo(elements: HTMLVideoElement[]) {
        // Stop any video that a game is playing (playAllVideo in narration.ts).
        stopPlayAllVideoPlayback();
        this.playAllVideoWithGeneration(
            elements,
            ++this.playAllVideoGeneration,
        );
    }

    /**
     * Internal: Handles the actual playback logic, using the provided generation for retry safety.
     * Only this method should recurse for retries; external callers should use playAllVideo().
     */
    private playAllVideoWithGeneration(
        elements: HTMLVideoElement[],
        generation: number,
    ) {
        // Guard: only proceed if this is the latest generation
        if (generation !== this.playAllVideoGeneration) {
            return;
        }
        Array.from(this.currentPage.getElementsByClassName("playing")).forEach(
            (element) => element.classList.remove("playing"),
        );
        if (elements.length === 0) {
            this.currentVideoElement = undefined;
            this.isPlayingSingleVideo = false;
            if (this.PageVideoComplete) {
                this.PageVideoComplete.raise({
                    page: this.currentPage,
                    videos: this.getVideoElements(),
                });
            }
            // Add the paused class to all videos on the page, so those controls can be used to replay.
            this.markAllVideosPaused();
            return;
        }

        this.hasStartedPlaybackOnCurrentPage = true;

        // Remove the paused class from all videos on the page. We're playing.
        this.removePausedClasses();

        const video = elements[0];

        // If we somehow get into a state where the video is not on the current page, don't continue.
        const pageForVideo = video.closest(".bloom-page") as HTMLDivElement;
        if (this.currentPage !== pageForVideo) {
            this.currentVideoElement = undefined;
            return;
        }

        // Don't autoplay draggable videos.  (BL-15833)
        const dragContainer = video.closest(
            ".bloom-canvas-element[data-draggable-id]",
        ) as HTMLDivElement | null;
        if (dragContainer) {
            this.playAllVideoWithGeneration(elements.slice(1), generation);
            return;
        }

        this.currentVideoElement = video;
        this.videoStartedByGame = undefined;

        // If there is an error, try to continue with the next video.
        if (isDefiniteVideoPlaybackSupportFailure(video)) {
            this.transientPlayRetryCounts.delete(video);
            showVideoError(video);
            this.playAllVideoWithGeneration(elements.slice(1), generation);
        } else {
            hideVideoError(video);
            hideVideoAutoplayBlockedHint(video);
            setCurrentPlaybackMode(PlaybackMode.VideoPlaying);
            // This is real playback; a pending first-frame priming attempt
            // must not mute or pause it.
            cancelVideoFirstFramePriming(video);
            this.currentVideoStartTime = video.currentTime || 0;
            video.closest(".bloom-videoContainer")?.classList.add("playing");
            const promise = video.play();
            promise
                .then(() => {
                    this.transientPlayRetryCounts.delete(video);
                    hideVideoAutoplayBlockedHint(video);
                    // The promise resolves when the video starts playing. We want to know when it ends.
                    video.addEventListener(
                        "ended",
                        () => {
                            this.reportVideoPlayed(
                                video.currentTime - this.currentVideoStartTime,
                            );
                            // reset it, to make it obvious it can be replayed.
                            // Note: if we decide to show a play (or any) button here, we should do it only if
                            // bloom-player-core's props.hideSwiperButtons is false, to make sure we don't
                            // get it when auto-playing to make a video.
                            video.currentTime = 0;
                            this.playAllVideoWithGeneration(
                                elements.slice(1),
                                generation,
                            );
                        },
                        { once: true },
                    );
                })
                .catch((reason) => {
                    if (reason?.name === "NotAllowedError") {
                        console.debug(
                            "Video autoplay blocked until user interaction",
                        );
                        // Remove 'playing' class from all elements on the page
                        if (this.currentPage) {
                            Array.from(
                                this.currentPage.getElementsByClassName(
                                    "playing",
                                ),
                            ).forEach((element) =>
                                element.classList.remove("playing"),
                            );
                        }
                        this.enterAutoplayBlockedMode(elements);
                        return;
                    }

                    const retries =
                        this.transientPlayRetryCounts.get(video) ?? 0;

                    if (isTransientVideoPlayFailure(reason)) {
                        if (retries < 2) {
                            this.transientPlayRetryCounts.set(
                                video,
                                retries + 1,
                            );
                            const myGeneration = generation;
                            window.setTimeout(() => {
                                if (
                                    myGeneration === this.playAllVideoGeneration
                                ) {
                                    this.playAllVideoWithGeneration(
                                        elements,
                                        myGeneration,
                                    );
                                }
                            }, 50);
                            return;
                        }
                    }

                    console.error("Video play failed", reason);

                    this.transientPlayRetryCounts.delete(video);
                    showVideoError(video);
                    this.playAllVideoWithGeneration(
                        elements.slice(1),
                        generation,
                    );
                });
        }
    }
}
