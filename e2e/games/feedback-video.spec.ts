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

// COVERAGE.md 9.6: a video that a game shows only when the answer is right, or only when it is
// wrong, stays still while it is hidden, and plays when the game shows it (BL-15833;
// Video.getVideoElements skips hidden videos, and dragActivityRuntime's showCorrectOrWrongItems
// plays the ones that it shows).
//
// No test book has such a video, so the Custom Game page of "Bloom 6.6 Games" is served with two:
// one in a "correct" feedback item and one in a "wrong" one. Both play the video of
// sign-language-with-talking-book's "Just Video" page.

const kBook = "/testBooks/Bloom 6.6 Games/Bloom 6.6 Games.htm";
const kCustomGamePageId = "6b1e8f0a-0009-4c1e-9a6e-000000000009";
const kRightVideo = "right-answer.mp4";
const kWrongVideo = "wrong-answer.mp4";

const feedbackItem = (kind: "correct" | "wrong", file: string) =>
    `<div class="bloom-canvas-element drag-item-${kind}" style="left: 20px; top: 20px; width: 160px; height: 120px; position: absolute;"><div class="bloom-videoContainer bloom-leadingElement"><video><source src="video/${file}"></source></video></div></div>`;

async function giveCustomGameFeedbackVideos(page: Page): Promise<void> {
    await page.route(
        "**/Bloom%206.6%20Games/Bloom%206.6%20Games.htm",
        async (route) => {
            const response = await route.fetch();
            const original = await response.text();
            const firstFeedbackItem = new RegExp(
                `(id="${kCustomGamePageId}"[\\s\\S]*?)(<div class="bloom-canvas-element drag-item-wrong")`,
            );
            expect(original).toMatch(firstFeedbackItem);
            const html = original.replace(
                firstFeedbackItem,
                (_, before, item) =>
                    before +
                    feedbackItem("correct", kRightVideo) +
                    feedbackItem("wrong", kWrongVideo) +
                    item,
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

async function openCustomGame(page: Page): Promise<GamePage> {
    await giveCustomGameFeedbackVideos(page);
    await recordMediaEvents(page);
    return openGamePage(page, kBook, kCustomGamePageId);
}

const kAnswers = [
    { answer: "right", shows: kRightVideo, hidden: kWrongVideo },
    { answer: "wrong", shows: kWrongVideo, hidden: kRightVideo },
] as const;

for (const { answer, shows, hidden } of kAnswers) {
    test(`a feedback video stays still until a ${answer} answer shows it, and then plays`, async ({
        page,
    }) => {
        const gamePage = await openCustomGame(page);
        const videos = gamePage.element().locator("video");
        await expect(videos).toHaveCount(2);

        // While the reader plays, both feedback videos are hidden, and neither plays, even
        // muted to show a first frame, after the second that the player waits on a new page.
        await expect(videos.first()).toBeHidden();
        await expect(videos.last()).toBeHidden();
        await page.waitForTimeout(2000);
        expect(await mediaEvents(page, kRightVideo)).toEqual([]);
        expect(await mediaEvents(page, kWrongVideo)).toEqual([]);

        if (answer === "right") {
            await gamePage.dragToItsTarget("star");
        } else {
            await gamePage.dragToTargetOf("circle", "star");
        }
        await gamePage.check();
        await gamePage.expectState(answer === "right" ? "correct" : "wrong");

        // The video that the answer shows plays with sound, to its end; the other stays still.
        const shown = gamePage
            .element()
            .locator(`video:has(source[src$="${shows}"])`);
        await expect(shown).toBeVisible();
        await waitForMediaEvent(page, shows, "play", withSound);
        await waitForMediaEvent(page, shows, "ended");
        expect(await mediaEvents(page, hidden)).toEqual([]);
    });
}
