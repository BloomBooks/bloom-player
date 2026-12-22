import { expect, Page, test } from "@playwright/test";
import { serveBookWithChanges } from "./gameBook";
import { GamePage, openGamePage } from "./games/games";

// The page setting shuffleOptions (src/shared/optionShuffling.ts), played with the real mouse. The
// books' own pages do not have it, so the tests add it as they serve the book, and they fix the order
// by saying what Math.random gives.

const kChoiceBook =
    "/testBooks/multiple-choice-games/multiple-choice-games.htm";
const kDragBook =
    "/testBooks/Bloom games-2027 Games/Bloom games-2027 Games.htm";
// Multiple Choice with Text: circle, triangle, square and star, from the top. Triangle is right.
const kTextChoices = "7c2e9b1d-0001-4d2a-8b7f-000000000001";
// Its pieces are a circle, a square and a triangle, from the left. Nothing else is set on it but that
// it allows two tries.
const kDragPage = "7c2e9b1d-0005-4d2a-8b7f-000000000005";

// With this, the second option goes first, the third second, and so on, and the first goes last.
const kTurnedByOne = 0;
// With this, the options show in an order that is neither the author's nor that one.
const kAnotherOrder = 0.4;

async function setRandom(page: Page, value: number) {
    await page.addInitScript((v) => {
        (window as any).nextRandom = v;
        Math.random = () => (window as any).nextRandom;
    }, value);
}

async function openShuffled(
    page: Page,
    book: string,
    pageId: string,
    random: number,
    otherSettings: object = {},
): Promise<GamePage> {
    await setRandom(page, random);
    const settings = JSON.stringify({
        shuffleOptions: true,
        allowTriesPerTask: 2,
        ...otherSettings,
    });
    await serveBookWithChanges(page, book, [
        [
            `id="${pageId}"`,
            // A second data-game-settings, further on in the tag, is ignored.
            `id="${pageId}" data-game-settings='${settings}'`,
        ],
    ]);
    return openGamePage(page, book, pageId);
}

// Changes the order that the page draws next.
const setNextRandom = (page: Page, value: number) =>
    page.evaluate((v) => ((window as any).nextRandom = v), value);

const choicesFromTheTop = (gamePage: GamePage) =>
    gamePage
        .element()
        .locator(".game-choice")
        .evaluateAll((choices) =>
            choices
                .sort(
                    (a, b) =>
                        a.getBoundingClientRect().top -
                        b.getBoundingClientRect().top,
                )
                .map((choice) => choice.textContent?.trim()),
        );

test("the choices of a page show in another order, and the right one stays right", async ({
    page,
}) => {
    const gamePage = await openShuffled(
        page,
        kChoiceBook,
        kTextChoices,
        kTurnedByOne,
    );
    const turned = ["triangle", "square", "star", "circle"];
    expect(await choicesFromTheTop(gamePage)).toEqual(turned);

    await gamePage.choose("circle");
    await gamePage.check();
    await gamePage.expectState("wrong");
    await setNextRandom(page, kAnotherOrder);
    await gamePage.tryAgain();
    expect(
        await choicesFromTheTop(gamePage),
        "Try Again should draw another order",
    ).toEqual(["square", "circle", "star", "triangle"]);

    await gamePage.choose("triangle");
    await gamePage.check();
    await gamePage.expectState("correct");

    await setNextRandom(page, kTurnedByOne);
    await gamePage.playAgain();
    expect(
        await choicesFromTheTop(gamePage),
        "Play again should draw another order",
    ).toEqual(turned);
});

test("a Try Again that keeps the reader's work keeps the order of the choices", async ({
    page,
}) => {
    const gamePage = await openShuffled(
        page,
        kChoiceBook,
        kTextChoices,
        kTurnedByOne,
        { tryAgainKeepsPlayersWork: true },
    );
    await gamePage.choose("circle");
    await gamePage.check();
    await setNextRandom(page, kAnotherOrder);

    await gamePage.tryAgain();

    await gamePage.expectChosen(["circle"]);
    expect(await choicesFromTheTop(gamePage)).toEqual([
        "triangle",
        "square",
        "star",
        "circle",
    ]);
});

test("Show Answer selects the right choice where it landed", async ({
    page,
}) => {
    const gamePage = await openShuffled(
        page,
        kChoiceBook,
        kTextChoices,
        kTurnedByOne,
    );
    await gamePage.choose("star");
    await gamePage.check();

    await gamePage.showAnswer();

    await gamePage.expectState("solution");
    await gamePage.expectChosen(["triangle"]);
});

test("the pieces of a drag page start in each other's places, and go back there", async ({
    page,
}) => {
    const gamePage = await openShuffled(
        page,
        kDragBook,
        kDragPage,
        kTurnedByOne,
    );
    const starts = {
        circle: await gamePage.whereIs("circle"),
        square: await gamePage.whereIs("square"),
        triangle: await gamePage.whereIs("triangle"),
    };
    expect(starts.square.x).toBeLessThan(starts.triangle.x);
    expect(starts.triangle.x).toBeLessThan(starts.circle.x);

    await gamePage.dragAwayFromTargets("circle");
    await gamePage.expectItemAtStart("circle", starts.circle);

    await gamePage.dragToTargetOf("circle", "square");
    await gamePage.check();
    await gamePage.expectState("wrong");
    // Try Again draws new starting places: triangle, circle, square.
    await setNextRandom(page, kAnotherOrder);
    await gamePage.tryAgain();
    const newStart = await gamePage.whereIs("triangle");
    expect(newStart.x).toBeCloseTo(starts.square.x, 0);
    await gamePage.dragAwayFromTargets("triangle");
    await gamePage.expectItemAtStart("triangle", newStart);

    for (const shape of ["circle", "square", "triangle"])
        await gamePage.dragToItsTarget(shape);
    await gamePage.check();
    await gamePage.expectState("correct");

    await setNextRandom(page, kTurnedByOne);
    await gamePage.playAgain();
    await gamePage.expectItemAtStart("circle", starts.circle);
    await gamePage.dragAwayFromTargets("circle");
    await gamePage.expectItemAtStart("circle", starts.circle);
});

test("a Try Again that keeps the reader's work keeps the pieces where they are", async ({
    page,
}) => {
    const gamePage = await openShuffled(
        page,
        kDragBook,
        kDragPage,
        kTurnedByOne,
        { tryAgainKeepsPlayersWork: true },
    );
    const start = await gamePage.whereIs("triangle");
    await gamePage.dragToTargetOf("circle", "square");
    await gamePage.check();
    await setNextRandom(page, kAnotherOrder);

    await gamePage.tryAgain();

    await gamePage.expectItemOn("circle", await gamePage.targetOf("square"));
    await gamePage.expectItemAtStart("triangle", start);
    await gamePage.dragAwayFromTargets("triangle");
    await gamePage.expectItemAtStart("triangle", start);
});

test("the reader does not see the author's order as the page slides in", async ({
    page,
}) => {
    const opacityOfChoices = (gamePage: GamePage) =>
        gamePage.page
            .locator(`[id="${kTextChoices}"] .game-choice`)
            .first()
            .evaluate((choice) => getComputedStyle(choice).opacity);
    const gamePage = await openShuffled(
        page,
        kChoiceBook,
        kTextChoices,
        kTurnedByOne,
    );
    expect(await opacityOfChoices(gamePage)).toBe("1");

    // The page is still beside the one shown, as it is before the reader turns to it.
    await gamePage.player.goToNextPage();

    await expect.poll(() => opacityOfChoices(gamePage)).toBe("0");
});
