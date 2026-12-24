import { expect, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";
import {
    kJustTextNarration,
    kJustVideoFile,
    kSignLanguageBook,
    kTextOverVideoFile,
    kTextOverVideoNarration,
    kTextOverVideoPage,
    pageTurns,
    recordMediaEvents,
    waitForMediaEvent,
    withSound,
} from "./videoPlayback";

// COVERAGE.md 9.4: on a sign-language page, the video plays and then the page's narration, and
// autoplay turns the page only when both have ended (bloom-player-core's
// handlePageVideoComplete, then handlePageNarrationComplete).
//
// The videos play at half speed, so that each lasts 3.7 seconds: longer than the 3 seconds that
// autoplay gives a page without narration, so a turn that did not wait for the video would come
// before the video ended.

test("autoplay plays a page's video, then its narration, and turns the page only after both", async ({
    page,
}) => {
    await recordMediaEvents(page, { videoRate: 0.5 });
    const player = new PlayerPage(page);
    await player.gotoBook(kSignLanguageBook, {
        "start-page": String(kTextOverVideoPage),
        autoplay: "yes",
    });

    // "Text Over Video": the video with sound, to its end, then the narration, to its end.
    const videoPlays = await waitForMediaEvent(
        page,
        kTextOverVideoFile,
        "play",
        withSound,
    );
    const videoEnds = await waitForMediaEvent(
        page,
        kTextOverVideoFile,
        "ended",
    );
    const narrationPlays = await waitForMediaEvent(
        page,
        kTextOverVideoNarration,
        "play",
    );
    const narrationEnds = await waitForMediaEvent(
        page,
        kTextOverVideoNarration,
        "ended",
    );
    expect(videoEnds.at).toBeGreaterThan(videoPlays.at);
    expect(narrationPlays.at).toBeGreaterThanOrEqual(videoEnds.at);
    expect(narrationEnds.at).toBeGreaterThan(narrationPlays.at);

    // Then autoplay turns to "Just Video", whose video plays to its end before the next turn.
    const justVideoEnds = await waitForMediaEvent(
        page,
        kJustVideoFile,
        "ended",
        undefined,
        20_000,
    );
    await waitForMediaEvent(
        page,
        kJustTextNarration,
        "play",
        undefined,
        20_000,
    );
    const turns = await pageTurns(page);
    const toJustVideo = turns.find((t) => t.label === "Just Video")!;
    const toJustText = turns.find(
        (t) => t.label === "Just Text" && t.at > toJustVideo.at,
    )!;
    expect(toJustVideo, "autoplay should turn to Just Video").toBeTruthy();
    expect(toJustText, "autoplay should turn to Just Text").toBeTruthy();
    expect(toJustVideo.at).toBeGreaterThanOrEqual(narrationEnds.at);
    expect(toJustText.at).toBeGreaterThanOrEqual(justVideoEnds.at);
    await player.shouldSeePageText(
        "And finally, a talking page with no video.",
    );
});
