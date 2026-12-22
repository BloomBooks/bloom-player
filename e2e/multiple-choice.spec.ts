import { expect, Locator, Page, test } from "@playwright/test";
import { serveBookWithChanges } from "./gameBook";
import {
    clearSounds,
    expectSoundPlayed,
    GamePage,
    openGamePage,
} from "./games/games";

// The Game tool's Multiple Choice pages (data-activity="multiple-choice"), played with the real
// mouse, from the book "multiple-choice-games". Its four game pages are those of the book that
// scripts/make-bloom-games-2027-book.mjs makes from BloomDesktop's templates: Multiple Choice with
// Text, Multiple Choice with Pictures (where the reader may choose several), Choose Word from
// Image and Choose Image from Word. Each picture is a plain shape named for what it is
// (circle.svg), and each word is the name of a shape.

const kBook = "/testBooks/multiple-choice-games/multiple-choice-games.htm";

const games = [
    {
        name: "Multiple Choice with Text",
        pageId: "7c2e9b1d-0001-4d2a-8b7f-000000000001",
        right: ["triangle"],
        wrong: ["square"],
    },
    {
        name: "Multiple Choice with Pictures",
        pageId: "7c2e9b1d-0002-4d2a-8b7f-000000000002",
        right: ["square", "triangle", "star"],
        wrong: ["square", "circle"],
    },
    {
        name: "Choose Word from Image",
        pageId: "7c2e9b1d-0003-4d2a-8b7f-000000000003",
        right: ["circle"],
        wrong: ["triangle"],
    },
    {
        name: "Choose Image from Word",
        pageId: "7c2e9b1d-0004-4d2a-8b7f-000000000004",
        right: ["square"],
        wrong: ["circle"],
    },
];

// The right and wrong sounds that the book names.
const kRightSound = /^correct_/;
const kWrongSound = /^wrong_/;

/** The answer whose picture is `name`.svg or whose whole text is `name`. */
function choice(gamePage: GamePage, name: string): Locator {
    const choices = gamePage.element().locator(".game-choice");
    return choices
        .filter({
            has: gamePage.page.locator(
                `img[src$="/${name}.svg"], img[src="${name}.svg"]`,
            ),
        })
        .or(choices.filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }));
}

/** Click each answer, as a reader does to select it. */
async function choose(gamePage: GamePage, ...names: string[]): Promise<void> {
    for (const name of names) await choice(gamePage, name).click();
}

/** Check that these answers, and no others, are selected. */
async function expectChosen(
    gamePage: GamePage,
    names: string[],
): Promise<void> {
    for (const name of names) {
        await expect(
            choice(gamePage, name),
            `"${name}" should be selected`,
        ).toHaveClass(/\bgame-choice-selected\b/);
    }
    await expect(
        gamePage.element().locator(".game-choice-selected"),
        `only ${names.join(", ") || "nothing"} should be selected`,
    ).toHaveCount(names.length);
}

function openGame(page: Page, pageId: string): Promise<GamePage> {
    return openGamePage(page, kBook, pageId);
}

for (const game of games) {
    test.describe(game.name, () => {
        test("the right answer is marked right", async ({ page }) => {
            const gamePage = await openGame(page, game.pageId);

            await choose(gamePage, ...game.right);
            await expectChosen(gamePage, game.right);
            await gamePage.check();

            await gamePage.expectState("correct");
            await expectSoundPlayed(page, kRightSound);
        });

        test("a wrong answer is marked wrong, and Try Again starts over", async ({
            page,
        }) => {
            const gamePage = await openGame(page, game.pageId);

            await choose(gamePage, ...game.wrong);
            await gamePage.check();
            await gamePage.expectState("wrong");
            await expectSoundPlayed(page, kWrongSound);

            await gamePage.tryAgain();
            await gamePage.expectState("start");
            await expectChosen(gamePage, []);

            await clearSounds(page);
            await choose(gamePage, ...game.right);
            await gamePage.check();
            await gamePage.expectState("correct");
            await expectSoundPlayed(page, kRightSound);
        });

        test("Show Answer selects the right answer", async ({ page }) => {
            const gamePage = await openGame(page, game.pageId);
            await choose(gamePage, ...game.wrong);
            await gamePage.check();
            await gamePage.expectState("wrong");

            await gamePage.showAnswer();

            await gamePage.expectState("solution");
            await expectChosen(gamePage, game.right);
        });
    });
}

test("on a page with one answer, choosing another takes the choice away from the first", async ({
    page,
}) => {
    const gamePage = await openGame(page, games[0].pageId);

    await choose(gamePage, "square", "triangle");

    await expectChosen(gamePage, ["triangle"]);
});

// The unit tests check each page setting (data-game-settings) one by one; this checks that the
// player's stylesheet shows and hides the right buttons on a Multiple Choice page, and that the
// player turns no page until the game is finished.
test("page settings: two tries, no Show Answer, and the reader kept on the page until it is finished", async ({
    page,
}) => {
    const { pageId, wrong } = games[0];
    await serveBookWithChanges(page, kBook, [
        [
            `id="${pageId}"`,
            `id="${pageId}" data-game-settings='${JSON.stringify({
                allowTriesPerTask: 2,
                offerShowAnswer: false,
                keepPlayerOnPageUntilFinished: true,
            })}'`,
        ],
    ]);
    const gamePage = await openGame(page, pageId);
    await expect(gamePage.player.nextButton()).toBeHidden();

    await choose(gamePage, ...wrong);
    await gamePage.check();
    await gamePage.expectButtonsShowing(["try-again"]);
    await expect(gamePage.player.nextButton()).toBeHidden();

    await gamePage.tryAgain();
    await choose(gamePage, ...wrong);
    await gamePage.check();
    await gamePage.expectButtonsShowing(["next", "play-again"]);
    await expect(gamePage.player.nextButton()).toBeVisible();

    await gamePage.playAgain();
    await gamePage.expectButtonsShowing(["check"]);
    await expectChosen(gamePage, []);
    await expect(gamePage.player.nextButton()).toBeHidden();

    await choose(gamePage, ...wrong);
    await gamePage.check();
    await gamePage.tryAgain();
    await choose(gamePage, ...wrong);
    await gamePage.check();
    await gamePage.next();
    await gamePage.expectPlayerOnPage(games[1].pageId);
});

// The book's fifth game page: its answers are four short videos of a square moving up, down, left
// and right, with no radio buttons, so a click on a video both plays it and selects it. The page
// allows two tries.
test("video answers: one plays at a time, and the game's buttons stop it", async ({
    page,
}) => {
    const gamePage = await openGame(
        page,
        "7c2e9b1d-0005-4d2a-8b7f-000000000005",
    );
    const answer = (name: string) =>
        gamePage.element().locator(".game-choice", {
            has: page.locator(`source[src$="/${name}.mp4"]`),
        });
    // Each video lasts 6 seconds, so a shorter wait cannot be satisfied by one that ran to its end.
    const expectPlaying = (names: string[], timeout = 2000) =>
        expect
            .poll(
                () =>
                    gamePage.element().evaluate((element) =>
                        Array.from(element.querySelectorAll("video"))
                            .filter((video) => !video.paused)
                            .map((video) =>
                                video.currentSrc.replace(/^.*\/|\.mp4$/g, ""),
                            ),
                    ),
                { timeout },
            )
            .toEqual(names);
    // The player plays the videos by itself, in turn, when the page shows.
    await expectPlaying(["down"], 10_000);

    await answer("left").click();
    await expectPlaying(["left"]);
    await expect(answer("left")).toHaveClass(/\bgame-choice-selected\b/);

    await gamePage.check();
    await gamePage.expectState("wrong");
    await expectPlaying([]);

    await gamePage.showAnswer();
    await expectPlaying(["up"]);
    await expect(answer("up")).toHaveClass(/\bgame-choice-selected\b/);
    // The Play and Replay buttons would cover the video while it plays.
    await expect(answer("up").locator(".videoReplayIcon")).toBeHidden();

    await gamePage.playAgain();
    await expectPlaying([]);
    // A video that the game stopped can still be played.
    await answer("left").click();
    await expectPlaying(["left"]);
});
