import { expect, Page, test } from "@playwright/test";
import {
    clearSounds,
    expectSoundPlayed,
    GamePage,
    openGamePage,
} from "./games";
import { serveBookWithChanges } from "../gameBook";

// Plays the games that Bloom's games-2027 branch can make beyond what Bloom 6.6 makes, from the
// book "Bloom games-2027 Games", with the real mouse (BL-17599): Multiple Choice pages, the page
// settings of the Game tool's Advanced controls, the marks on targets and pieces, and a page whose
// play comes from a script. scripts/make-bloom-games-2027-book.mjs made the book from that branch's
// own templates and says what is on each page. Each page's pictures are plain shapes named for what
// they are (circle.svg).
//
// Where bloom-player cannot yet play what the editor makes, the test is marked as an expected
// failure (test.fail) with the reason. When bloom-player learns to play it, the test will pass, and
// Playwright will report that as a failure until the mark is taken away.

const kBook = "/testBooks/Bloom games-2027 Games/Bloom games-2027 Games.htm";
// The Game tool's right and wrong sounds, named in the book.
const kRightSound = /^correct_/;
const kWrongSound = /^wrong_/;

const kPageIds = {
    multipleChoiceWithText: "7c2e9b1d-0001-4d2a-8b7f-000000000001",
    multipleChoiceWithPictures: "7c2e9b1d-0002-4d2a-8b7f-000000000002",
    chooseWordFromImage: "7c2e9b1d-0003-4d2a-8b7f-000000000003",
    chooseImageFromWord: "7c2e9b1d-0004-4d2a-8b7f-000000000004",
    twoTriesThenNext: "7c2e9b1d-0005-4d2a-8b7f-000000000005",
    tryAgainKeepsWork: "7c2e9b1d-0006-4d2a-8b7f-000000000006",
    keepPlayerOnPage: "7c2e9b1d-0007-4d2a-8b7f-000000000007",
    targetThatCounts: "7c2e9b1d-0008-4d2a-8b7f-000000000008",
    scriptedGame: "7c2e9b1d-0009-4d2a-8b7f-000000000009",
};

function openGame(page: Page, pageId: string): Promise<GamePage> {
    return openGamePage(page, kBook, pageId);
}

// ---------- Multiple Choice ----------

// The Game tool's Multiple Choice pages. `right` is the answer, all of whose choices the reader
// must select; `wrong` is a wrong selection.
const multipleChoiceGames = [
    {
        name: "Multiple Choice with Text",
        pageId: kPageIds.multipleChoiceWithText,
        right: ["triangle"],
        wrong: ["square"],
    },
    {
        // The author let the reader choose several.
        name: "Multiple Choice with Pictures",
        pageId: kPageIds.multipleChoiceWithPictures,
        right: ["square", "triangle", "star"],
        wrong: ["square", "circle"],
    },
    {
        name: "Choose Word from Image",
        pageId: kPageIds.chooseWordFromImage,
        right: ["circle"],
        wrong: ["triangle"],
    },
    {
        name: "Choose Image from Word",
        pageId: kPageIds.chooseImageFromWord,
        right: ["square"],
        wrong: ["circle"],
    },
];

for (const game of multipleChoiceGames) {
    test.describe(game.name, () => {
        test("the right answer is marked right", async ({ page }) => {
            const gamePage = await openGame(page, game.pageId);

            await gamePage.choose(...game.right);
            await gamePage.expectChosen(game.right);
            await gamePage.check();

            await gamePage.expectState("correct");
            await expectSoundPlayed(page, kRightSound);
        });

        test("a wrong answer is marked wrong, and Try Again starts over", async ({
            page,
        }) => {
            const gamePage = await openGame(page, game.pageId);

            await gamePage.choose(...game.wrong);
            await gamePage.check();
            await gamePage.expectState("wrong");
            await expectSoundPlayed(page, kWrongSound);
            await gamePage.expectButtonsShowing(["try-again", "show-correct"]);

            await gamePage.tryAgain();
            await gamePage.expectState("start");
            await gamePage.expectChosen([]);

            await clearSounds(page);
            await gamePage.choose(...game.right);
            await gamePage.check();
            await gamePage.expectState("correct");
            await expectSoundPlayed(page, kRightSound);
        });

        test("Show Answer selects the right answer", async ({ page }) => {
            const gamePage = await openGame(page, game.pageId);
            await gamePage.choose(...game.wrong);
            await gamePage.check();
            await gamePage.expectState("wrong");

            await gamePage.showAnswer();

            await gamePage.expectState("solution");
            await gamePage.expectChosen(game.right);
        });
    });
}

test.describe("Multiple Choice with Text", () => {
    test("choosing another answer takes the choice away from the first", async ({
        page,
    }) => {
        const gamePage = await openGame(page, kPageIds.multipleChoiceWithText);

        await gamePage.choose("square", "triangle");

        await gamePage.expectChosen(["triangle"]);
    });
});

// ---------- page settings ----------

test.describe("A page with two tries, no Show Answer, and Next to a named page", () => {
    test("two wrong tries finish the page, and Next goes to the page the author named", async ({
        page,
    }) => {
        const gamePage = await openGame(page, kPageIds.twoTriesThenNext);

        await gamePage.dragToTargetOf("circle", "square");
        await gamePage.check();
        await gamePage.expectState("wrong");
        await gamePage.expectButtonsShowing(["try-again"]);

        await gamePage.tryAgain();
        await gamePage.dragToTargetOf("circle", "square");
        await gamePage.check();
        await gamePage.expectState("wrong");
        await gamePage.expectButtonsShowing(["next", "play-again"]);

        await gamePage.next();
        await gamePage.expectPlayerOnPage(kPageIds.targetThatCounts);
    });

    test("a right answer finishes the page, and Play again starts it over", async ({
        page,
    }) => {
        const gamePage = await openGame(page, kPageIds.twoTriesThenNext);
        const start = await gamePage.whereIs("circle");
        for (const shape of ["circle", "square", "triangle"])
            await gamePage.dragToItsTarget(shape);
        await gamePage.check();
        await gamePage.expectState("correct");
        await gamePage.expectButtonsShowing(["next", "play-again"]);

        await gamePage.playAgain();

        await gamePage.expectState("start");
        await gamePage.expectButtonsShowing(["check"]);
        await gamePage.expectItemAtStart("circle", start);
    });
});

test.describe("A page whose Try Again keeps the reader's work", () => {
    test("Try Again leaves the shapes where the reader put them", async ({
        page,
    }) => {
        const gamePage = await openGame(page, kPageIds.tryAgainKeepsWork);
        await gamePage.dragToItsTarget("circle");
        await gamePage.dragToTargetOf("square", "triangle");
        await gamePage.check();
        await gamePage.expectState("wrong");

        await gamePage.tryAgain();

        await gamePage.expectState("start");
        await gamePage.expectItemOn(
            "circle",
            await gamePage.targetOf("circle"),
        );
        await gamePage.expectItemOn(
            "square",
            await gamePage.targetOf("triangle"),
        );
        await gamePage.dragToItsTarget("square");
        await gamePage.dragToItsTarget("triangle");
        await gamePage.check();
        await gamePage.expectState("correct");
    });
});

test.describe("A page that keeps the player on it until it is finished", () => {
    test("the reader cannot turn the page until the game is finished", async ({
        page,
    }) => {
        const gamePage = await openGame(page, kPageIds.keepPlayerOnPage);
        await expect(gamePage.player.nextButton()).toBeHidden();
        await page.keyboard.press("ArrowRight");
        await gamePage.expectPlayerOnPage(kPageIds.keepPlayerOnPage);

        for (const shape of ["circle", "square", "triangle"])
            await gamePage.dragToItsTarget(shape);
        await gamePage.check();
        await gamePage.expectState("correct");

        await gamePage.player.nextButton().click();
        await gamePage.expectPlayerOnPage(kPageIds.targetThatCounts);
    });
});

test.describe("Pages that add to one score", () => {
    test("each page shows the score above it, clear of the page, and Play again returns it to the start", async ({
        page,
    }) => {
        // Neither page has settings of its own in the book.
        await serveBookWithChanges(
            page,
            kBook,
            [
                kPageIds.multipleChoiceWithText,
                kPageIds.multipleChoiceWithPictures,
            ].map((id) => [
                `id="${id}"`,
                `id="${id}" data-game-settings='{"addScoreTo":"shapes"}'`,
            ]),
        );
        const gamePage = await openGame(page, kPageIds.multipleChoiceWithText);
        await gamePage.expectScore("0 / 0");

        await gamePage.choose("triangle");
        await gamePage.check();
        await gamePage.expectScore("1 / 1");

        await gamePage.next();
        await gamePage.expectPlayerOnPage(kPageIds.multipleChoiceWithPictures);
        await gamePage.expectScore("1 / 1");
        await gamePage.choose("circle");
        await gamePage.check();
        await gamePage.showAnswer();
        await gamePage.expectScore("1 / 2");

        await gamePage.playAgain();
        await gamePage.expectScore("0 / 0");
    });

    test("the score stays clear of the page when the reader turns the device", async ({
        page,
    }) => {
        const ids = [
            kPageIds.multipleChoiceWithText,
            kPageIds.multipleChoiceWithPictures,
            kPageIds.chooseWordFromImage,
        ];
        await serveBookWithChanges(page, kBook, [
            ["<body", '<body data-bfcanrotate="allOrientations;bloomReader"'],
            ...ids.map((id): [string, string] => [
                `id="${id}"`,
                `id="${id}" data-game-settings='{"addScoreTo":"shapes"}'`,
            ]),
        ]);
        const gamePage = await openGame(page, ids[0]);
        await gamePage.expectScore("0 / 0");

        await page.setViewportSize({ width: 600, height: 1000 });
        await expect(gamePage.element()).toHaveClass(/Portrait/);
        await gamePage.expectScore("0 / 0");
        for (const id of ids.slice(1)) {
            await gamePage.player.goToNextPage();
            await gamePage.expectPlayerOnPage(id);
            await expect(gamePage.element()).toHaveClass(/Portrait/);
            await gamePage.expectScore("0 / 0");
        }

        await page.setViewportSize({ width: 1000, height: 600 });
        await expect(gamePage.element()).toHaveClass(/Landscape/);
        await gamePage.expectScore("0 / 0");
    });
});

// ---------- marks on targets and pieces ----------

// The box holds any number of circles, takes only circles, and is right when it holds two. The
// square belongs nowhere, and the star stays where it is let go.
test.describe("A target that counts its pieces", () => {
    const circle = (nth: number) => ({ name: "circle", nth });

    test("two circles in the box is right", async ({ page }) => {
        const gamePage = await openGame(page, kPageIds.targetThatCounts);

        await gamePage.dragToItsTarget(circle(0));
        await gamePage.dragToItsTarget(circle(1));
        await gamePage.check();

        await gamePage.expectState("correct");
        await expectSoundPlayed(page, kRightSound);
    });

    test("three circles in the box is wrong", async ({ page }) => {
        const gamePage = await openGame(page, kPageIds.targetThatCounts);

        for (const nth of [0, 1, 2])
            await gamePage.dragToItsTarget(circle(nth));
        await gamePage.check();

        await gamePage.expectState("wrong");
        await expectSoundPlayed(page, kWrongSound);
    });

    test("the box sends back a piece that is not a circle", async ({
        page,
    }) => {
        const gamePage = await openGame(page, kPageIds.targetThatCounts);
        const start = await gamePage.whereIs("square");

        await gamePage.dropOnTargetOf("square", "circle");

        await gamePage.expectItemAtStart("square", start);
    });

    test("the star stays where it is let go", async ({ page }) => {
        const gamePage = await openGame(page, kPageIds.targetThatCounts);

        const letGoAt = await gamePage.dragAwayFromTargets("star");

        await gamePage.expectItemWhereLetGo("star", letGoAt);
    });
});

// ---------- a page whose play comes from a script ----------

// The make-bloom-game skill's "Fill the bowl" script: the reader drags beans into the bowl, and
// Check counts them. This page asks for two.
test.describe("A scripted game", () => {
    async function putBeansInBowl(gamePage: GamePage, count: number) {
        const bowl = gamePage.pictures("bowl");
        for (let i = 0; i < count; i++)
            await gamePage.dragOnto(gamePage.pictures("bean").nth(i), bowl);
        await expect
            .poll(() => gamePage.countPicturesInside("bean", bowl), {
                message: `${count} beans should show in the bowl`,
            })
            .toBe(count);
    }

    test("two beans in the bowl is right", async ({ page }) => {
        const gamePage = await openGame(page, kPageIds.scriptedGame);

        await putBeansInBowl(gamePage, 2);
        await gamePage.check();

        await gamePage.expectState("correct");
    });

    test("one bean in the bowl is wrong", async ({ page }) => {
        const gamePage = await openGame(page, kPageIds.scriptedGame);

        await putBeansInBowl(gamePage, 1);
        await gamePage.check();

        await gamePage.expectState("wrong");
    });

    test("Show Answer puts two beans in the bowl", async ({ page }) => {
        const gamePage = await openGame(page, kPageIds.scriptedGame);
        await putBeansInBowl(gamePage, 1);
        await gamePage.check();
        await gamePage.expectState("wrong");

        await gamePage.showAnswer();

        await gamePage.expectState("solution");
        await gamePage.expectButtonsShowing(["next", "play-again"]);
        await expect
            .poll(() =>
                gamePage.countPicturesInside("bean", gamePage.pictures("bowl")),
            )
            .toBe(2);
    });
});
