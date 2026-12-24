import { expect, Page, test } from "@playwright/test";
import {
    clearSounds,
    expectSoundPlayed,
    GamePage,
    openGamePage,
} from "./games";

// COVERAGE.md 13.8: games that Bloom 5.4 to 6.5 made still play. The book "drag and drop games",
// which Bloom 6.2 made, has three games in that older format: their items are
// .bloom-textOverPicture elements, their pages carry no game theme, and their right and wrong
// sounds are .webm files of the book.
//
// (The other book of that time, Bloom5.4-activities, has no drag games: its choice pages and its
// quiz are played by activities.spec.ts.)

const kBook = "/testBooks/drag and drop games/index.htm";
const kRightSound = /^correct_/;
const kWrongSound = /^wrong_/;

const kPageIds = {
    dragLettersToTargets: "40432e4e-5431-4bb8-a420-d42156340b0d",
    orderWords: "b973a737-4c19-4a0d-b69b-77032f32bfd3",
    dragImagesToTargets: "4bdb4c95-1e32-4e3c-9f19-97c63cda766f",
};

function openGame(page: Page, pageId: string): Promise<GamePage> {
    return openGamePage(page, kBook, pageId);
}

// `answer` lists the items that belong on a target; `wrongMove` puts the first item on the target
// of the second.
for (const game of [
    {
        name: "Drag Letters to Targets",
        pageId: kPageIds.dragLettersToTargets,
        answer: ["d", "o", "g"],
        wrongMove: ["g", "d"],
    },
    {
        name: "Drag Images to Targets",
        pageId: kPageIds.dragImagesToTargets,
        answer: ["image1.png", "image2.png", "image.png"],
        wrongMove: ["image.png", "image1.png"],
    },
]) {
    test.describe(`${game.name} (Bloom 6.2 format)`, () => {
        test("the right answer is marked right", async ({ page }) => {
            const gamePage = await openGame(page, game.pageId);
            await gamePage.expectState("start");

            for (const item of game.answer)
                await gamePage.dragToItsTarget(item);
            await gamePage.check();

            await gamePage.expectState("correct");
            await expectSoundPlayed(page, kRightSound);
        });

        test("a wrong answer is marked wrong, and Try Again starts over", async ({
            page,
        }) => {
            const gamePage = await openGame(page, game.pageId);
            const [moved, intoPlaceOf] = game.wrongMove;
            const start = await gamePage.whereIs(moved);

            for (const item of game.answer.filter((i) => i !== intoPlaceOf))
                await gamePage.dragToItsTarget(item);
            await gamePage.dragToTargetOf(moved, intoPlaceOf);
            await gamePage.check();

            await gamePage.expectState("wrong");
            await expectSoundPlayed(page, kWrongSound);

            await gamePage.tryAgain();
            await gamePage.expectState("start");
            await gamePage.expectItemAtStart(moved, start);
        });

        test("Show Answer puts every item on its target", async ({ page }) => {
            const gamePage = await openGame(page, game.pageId);
            const [moved, intoPlaceOf] = game.wrongMove;
            await gamePage.dragToTargetOf(moved, intoPlaceOf);
            await gamePage.check();
            await gamePage.expectState("wrong");

            await gamePage.showAnswer();

            await gamePage.expectState("solution");
            for (const item of game.answer)
                await gamePage.expectItemShownOnItsTarget(item);
        });
    });
}

test.describe("Order Words (Bloom 6.2 format)", () => {
    const sentence = ["I", "see", "Spot"];

    test("the words put in order are marked right, and out of order wrong", async ({
        page,
    }) => {
        const gamePage = await openGame(page, kPageIds.orderWords);
        expect((await gamePage.words()).sort()).toEqual([...sentence].sort());

        await gamePage.arrangeWords([...sentence].reverse());
        await gamePage.check();
        await gamePage.expectState("wrong");
        await expectSoundPlayed(page, kWrongSound);

        await gamePage.tryAgain();
        await gamePage.expectState("start");
        await clearSounds(page);
        await gamePage.arrangeWords(sentence);
        await gamePage.check();
        await gamePage.expectState("correct");
        await expectSoundPlayed(page, kRightSound);
    });

    test("Show Answer shows the words in order", async ({ page }) => {
        const gamePage = await openGame(page, kPageIds.orderWords);
        await gamePage.arrangeWords([...sentence].reverse());
        await gamePage.check();
        await gamePage.expectState("wrong");

        await gamePage.showAnswer();

        await gamePage.expectState("solution");
        expect(await gamePage.words()).toEqual(sentence);
    });
});
