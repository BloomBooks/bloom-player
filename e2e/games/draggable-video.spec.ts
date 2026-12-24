import { expect, Page, test } from "@playwright/test";
import { GamePage, openGamePage } from "./games";
import {
    kJustVideoFile,
    kSignLanguageBook,
    mediaEvents,
    recordMediaEvents,
    waitForMediaEvent,
    withSound,
} from "../videoPlayback";

// COVERAGE.md 13.7: a video that the reader drags in a game plays when they drag it or tap it,
// and not as soon as the page shows (BL-14661: draggable videos could not be dragged in Bloom
// Player; dragActivityRuntime's prepareActivity makes a draggable video play on pointerdown).
//
// No test book has a draggable video, so the Drag Images to Targets page of "Bloom 6.6 Games" is
// served with one more draggable item, a video, and a target for it. The video is the one on
// sign-language-with-talking-book's "Just Video" page.

const kBook = "/testBooks/Bloom 6.6 Games/Bloom 6.6 Games.htm";
const kDragImagesToTargetsPageId = "6b1e8f0a-0001-4c1e-9a6e-000000000001";
const kVideoName = "drag-me";
const kVideoFile = `${kVideoName}.mp4`;

// Right of the page's three pictures (at left 140, 270 and 400) and their targets, as Bloom
// writes a draggable video and its target.
const kVideoItemAndTarget = `<div class="bloom-canvas-element" data-draggable-id="vid1" style="left: 500px; top: 100px; width: 96px; height: 72px; position: absolute;"><div class="bloom-videoContainer bloom-leadingElement"><video><source src="video/${kVideoFile}"></source></video></div></div><div data-target-of="vid1" tabindex="0" style="left: 500px; top: 230px; width: 96px; height: 72px;"></div>`;

async function giveDragImagesToTargetsAVideo(page: Page): Promise<void> {
    await page.route(
        "**/Bloom%206.6%20Games/Bloom%206.6%20Games.htm",
        async (route) => {
            const response = await route.fetch();
            const original = await response.text();
            const firstTarget = new RegExp(
                `(id="${kDragImagesToTargetsPageId}"[\\s\\S]*?)(<div data-target-of=)`,
            );
            expect(original).toMatch(firstTarget);
            const html = original.replace(
                firstTarget,
                (_, before, target) => before + kVideoItemAndTarget + target,
            );
            await route.fulfill({ response, body: html });
        },
    );
    await page.route("**/Bloom%206.6%20Games/video/*.mp4", async (route) =>
        route.fulfill({
            response: await route.fetch({
                url: new URL(
                    `${kSignLanguageBook}/video/${kJustVideoFile}`,
                    route.request().url(),
                ).href,
            }),
        }),
    );
}

async function openGameWithDraggableVideo(page: Page): Promise<GamePage> {
    await giveDragImagesToTargetsAVideo(page);
    await recordMediaEvents(page);
    const gamePage = await openGamePage(
        page,
        kBook,
        kDragImagesToTargetsPageId,
    );
    await expect(gamePage.item(kVideoName)).toBeVisible();
    return gamePage;
}

/** Check that the video has not played with sound, and stands still, since the page showed. */
async function expectVideoStill(page: Page, gamePage: GamePage): Promise<void> {
    // The player may play the video muted for a moment to show its first frame
    // (showVideoFirstFrameWhenReady), but never with sound, and leaves it paused.
    expect(
        (await mediaEvents(page, kVideoFile)).filter(
            (e) => e.type === "play" && withSound(e),
        ),
    ).toEqual([]);
    expect(
        await gamePage
            .item(kVideoName)
            .locator("video")
            .evaluate((v: HTMLVideoElement) => v.paused),
    ).toBe(true);
}

test("a draggable video stays still when the page shows, and plays when tapped", async ({
    page,
}) => {
    const gamePage = await openGameWithDraggableVideo(page);
    // Longer than the second that the player waits on a new page before it plays anything.
    await page.waitForTimeout(2000);
    await expectVideoStill(page, gamePage);

    await gamePage.item(kVideoName).click();

    await waitForMediaEvent(page, kVideoFile, "play", withSound);
    await waitForMediaEvent(page, kVideoFile, "playing", withSound);
});

test("a draggable video can be dragged onto its target, and plays when dragged", async ({
    page,
}) => {
    const gamePage = await openGameWithDraggableVideo(page);
    await page.waitForTimeout(2000);
    await expectVideoStill(page, gamePage);

    await gamePage.dragToItsTarget(kVideoName);

    await waitForMediaEvent(page, kVideoFile, "play", withSound);
});
