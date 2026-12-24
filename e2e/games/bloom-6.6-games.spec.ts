import { expect, Page, test } from "@playwright/test";
import {
    clearSounds,
    expectSoundPlayed,
    GamePage,
    openGamePage,
} from "./games";

// Plays every kind of game that Bloom 6.6 can make, from the book "Bloom 6.6 Games", with the real
// mouse (BL-17598). scripts/make-bloom-6.6-games-book.mjs made the book from Bloom 6.6's own game
// templates and says what is on each page. Each page's pictures are plain shapes named for what
// they are (circle.svg), and its sounds say a shape's name (audio/circle.mp3).

const kBook = "/testBooks/Bloom 6.6 Games/Bloom 6.6 Games.htm";
// The right and wrong sounds of the drag games are the Game tool's, named in the book; those of
// the choice and quiz pages are bloom-player's own (ActivityContext.ts).
const kRightSound = /^correct_/;
const kWrongSound = /^wrong_/;
const kChoiceRightSound = /^right_answer/;
const kChoiceWrongSound = /^wrong_answer/;

const kPageIds = {
    dragImagesToTargets: "6b1e8f0a-0001-4c1e-9a6e-000000000001",
    dragImagesToShadows: "6b1e8f0a-0002-4c1e-9a6e-000000000002",
    matchWordWithImage: "6b1e8f0a-0003-4c1e-9a6e-000000000003",
    dragImagesToWords: "6b1e8f0a-0004-4c1e-9a6e-000000000004",
    dragSoundToWord: "6b1e8f0a-0005-4c1e-9a6e-000000000005",
    dragSoundsToWords: "6b1e8f0a-0006-4c1e-9a6e-000000000006",
    orderWords: "6b1e8f0a-0008-4c1e-9a6e-000000000008",
    customGame: "6b1e8f0a-0009-4c1e-9a6e-000000000009",
    chooseWordFromImage: "6b1e8f0a-0010-4c1e-9a6e-000000000010",
    chooseImageFromWord: "6b1e8f0a-0011-4c1e-9a6e-000000000011",
    comprehensionQuiz: "6b1e8f0a-0012-4c1e-9a6e-000000000012",
};

function openGame(page: Page, pageId: string): Promise<GamePage> {
    return openGamePage(page, kBook, pageId);
}

// The games where the reader drags items onto targets. `answer` lists the items that belong on a
// target. `wrongMove` is a move that makes the answer wrong: the first item dropped on the target
// of the second.
const dragToTargetGames = [
    {
        name: "Drag Images to Targets",
        pageId: kPageIds.dragImagesToTargets,
        answer: ["circle", "square", "triangle"],
        wrongMove: ["circle", "square"],
    },
    {
        name: "Drag Images to Shadows",
        pageId: kPageIds.dragImagesToShadows,
        answer: ["circle", "square", "triangle"],
        wrongMove: ["triangle", "circle"],
    },
    {
        name: "Match Word with Image",
        pageId: kPageIds.matchWordWithImage,
        answer: ["circle"],
        wrongMove: ["square", "circle"],
    },
    {
        name: "Drag Images to Words",
        pageId: kPageIds.dragImagesToWords,
        answer: ["circle", "square", "triangle"],
        wrongMove: ["square", "triangle"],
    },
    {
        name: "Drag Sound to Word",
        pageId: kPageIds.dragSoundToWord,
        answer: ["triangle"],
        wrongMove: ["circle", "triangle"],
    },
    {
        name: "Drag Sounds to Words",
        pageId: kPageIds.dragSoundsToWords,
        answer: ["circle", "square", "triangle", "star"],
        wrongMove: ["star", "circle"],
    },
    {
        name: "Custom Game",
        pageId: kPageIds.customGame,
        answer: ["star"],
        wrongMove: ["circle", "star"],
    },
];

for (const game of dragToTargetGames) {
    test.describe(game.name, () => {
        test("the right answer is marked right", async ({ page }) => {
            const gamePage = await openGame(page, game.pageId);
            await gamePage.expectState("start");
            await gamePage.expectButtonsShowing(["check"]);

            for (const item of game.answer)
                await gamePage.dragToItsTarget(item);
            await gamePage.check();

            await gamePage.expectState("correct");
            await expectSoundPlayed(page, kRightSound);
            await gamePage.expectButtonsShowing([]);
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
            await gamePage.expectButtonsShowing(["try-again", "show-correct"]);

            await gamePage.tryAgain();
            await gamePage.expectState("start");
            await gamePage.expectButtonsShowing(["check"]);
            await gamePage.expectItemAtStart(moved, start);

            await clearSounds(page);
            for (const item of game.answer)
                await gamePage.dragToItsTarget(item);
            await gamePage.check();
            await gamePage.expectState("correct");
            await expectSoundPlayed(page, kRightSound);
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

test.describe("Drag Images to Targets", () => {
    test("an item let go away from every target goes back where it started", async ({
        page,
    }) => {
        const gamePage = await openGame(page, kPageIds.dragImagesToTargets);
        const start = await gamePage.whereIs("circle");

        await gamePage.dragAwayFromTargets("circle");

        await gamePage.expectItemAtStart("circle", start);
    });

    test("an item dropped on a target that holds another sends that one back", async ({
        page,
    }) => {
        const gamePage = await openGame(page, kPageIds.dragImagesToTargets);
        const squareStart = await gamePage.whereIs("square");
        await gamePage.dragToItsTarget("square");

        await gamePage.dragToTargetOf("circle", "square");

        await gamePage.expectItemAtStart("square", squareStart);
    });
});

test.describe("Drag Images to Shadows", () => {
    test("each target shows the shadow of its picture", async ({ page }) => {
        const gamePage = await openGame(page, kPageIds.dragImagesToShadows);
        for (const shape of ["circle", "square", "triangle"])
            await gamePage.expectTargetShowsShadow(shape);
    });
});

// The games whose targets show as outlined boxes while the reader plays (BL-14709, BL-14710: the
// boxes were missing in Bloom Player). Drag Images to Shadows hides its boxes
// (data-show-targets-during-play="false") and shows shadows instead.
for (const game of [
    {
        name: "Match Word with Image",
        pageId: kPageIds.matchWordWithImage,
        items: ["circle"],
    },
    {
        name: "Drag Images to Words",
        pageId: kPageIds.dragImagesToWords,
        items: ["circle", "square", "triangle"],
    },
    {
        name: "Drag Sound to Word",
        pageId: kPageIds.dragSoundToWord,
        items: ["triangle"],
    },
    {
        name: "Drag Sounds to Words",
        pageId: kPageIds.dragSoundsToWords,
        items: ["circle", "square", "triangle", "star"],
    },
]) {
    test.describe(game.name, () => {
        test("each target shows as an empty box", async ({ page }) => {
            const gamePage = await openGame(page, game.pageId);
            for (const item of game.items)
                await gamePage.expectTargetShowsEmptyBox(item);
        });
    });
}

for (const game of [
    { name: "Drag Sound to Word", pageId: kPageIds.dragSoundToWord },
    { name: "Drag Sounds to Words", pageId: kPageIds.dragSoundsToWords },
]) {
    test.describe(game.name, () => {
        test("clicking a sound item plays its sound", async ({ page }) => {
            const gamePage = await openGame(page, game.pageId);
            await clearSounds(page);
            await gamePage.item("circle").click();
            await expectSoundPlayed(page, /^circle\.mp3$/);
        });
    });
}

test.describe("Order Words", () => {
    const sentence = ["I", "see", "a", "red", "circle"];

    test("the words put in order are marked right", async ({ page }) => {
        const gamePage = await openGame(page, kPageIds.orderWords);
        expect((await gamePage.words()).sort()).toEqual([...sentence].sort());

        await gamePage.arrangeWords(sentence);
        await gamePage.check();

        await gamePage.expectState("correct");
        await expectSoundPlayed(page, kRightSound);
    });

    test("words out of order are marked wrong, and Try Again lets the reader fix them", async ({
        page,
    }) => {
        const gamePage = await openGame(page, kPageIds.orderWords);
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

for (const game of [
    {
        name: "Choose Word from Image",
        pageId: kPageIds.chooseWordFromImage,
        right: "circle",
        wrong: "triangle",
    },
    {
        name: "Choose Image from Word",
        pageId: kPageIds.chooseImageFromWord,
        right: "square",
        wrong: "circle",
    },
]) {
    test.describe(game.name, () => {
        test("a wrong choice is marked wrong, and the right one then is marked right", async ({
            page,
        }) => {
            const gamePage = await openGame(page, game.pageId);
            await expect(
                gamePage.element().locator("button.player-button"),
            ).toHaveCount(3);

            await gamePage.choice(game.wrong).click();
            await expect(gamePage.choice(game.wrong)).toHaveClass(
                /\bchosen-wrong\b/,
            );
            await expectSoundPlayed(page, kChoiceWrongSound);

            await clearSounds(page);
            await gamePage.choice(game.right).click();
            await expect(gamePage.choice(game.right)).toHaveClass(
                /\bchosen-correct\b/,
            );
            await expectSoundPlayed(page, kChoiceRightSound);
        });
    });
}

test.describe("Comprehension Quiz", () => {
    test("a wrong answer is not checked, and the right one is", async ({
        page,
    }) => {
        const gamePage = await openGame(page, kPageIds.comprehensionQuiz);
        await expect(
            gamePage
                .element()
                .locator(".checkbox-and-textbox-choice:not(.empty)"),
        ).toHaveCount(3);

        await gamePage.quizAnswer("square").click();
        await expect(gamePage.quizAnswer("square")).toHaveClass(
            /\bwasSelectedAtOnePoint\b/,
        );
        await expect(
            gamePage.quizAnswer("square").locator("input"),
        ).not.toBeChecked();
        await expectSoundPlayed(page, kChoiceWrongSound);

        await clearSounds(page);
        await gamePage.quizAnswer("triangle").click();
        await expect(
            gamePage.quizAnswer("triangle").locator("input"),
        ).toBeChecked();
        await expectSoundPlayed(page, kChoiceRightSound);
    });
});
