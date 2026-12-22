import { expect, Page, test } from "@playwright/test";
import { serveBookWithChanges } from "./gameBook";
import { GamePage, openGamePage } from "./games/games";

// Several targets with one id: each asks for a piece with that id, and any of them will do. No test
// book has such a page, so these tests make one from a page of "Bloom games-2027 Games" as they serve
// it: the square and the triangle become interchangeable, in the left and the middle place. The circle
// belongs on the right.

const kBook = "/testBooks/Bloom games-2027 Games/Bloom games-2027 Games.htm";
const kPageId = "7c2e9b1d-0005-4d2a-8b7f-000000000005";
// The ids that the square and the triangle have in the book.
const kSquareId = "muozas1";
const kTriangleId = "lkbg233";

async function openPage(page: Page): Promise<GamePage> {
    const settings = JSON.stringify({
        tryAgainKeepsPlayersWork: true,
        addScoreTo: "shapes",
    });
    await serveBookWithChanges(page, kBook, [
        [
            `data-draggable-id="${kTriangleId}"`,
            `data-draggable-id="${kSquareId}"`,
        ],
        [`data-target-of="${kTriangleId}"`, `data-target-of="${kSquareId}"`],
        [
            `id="${kPageId}"`,
            // The page's own data-game-settings, further on in the tag, is ignored.
            `id="${kPageId}" data-game-settings='${settings}'`,
        ],
    ]);
    return openGamePage(page, kBook, kPageId);
}

// The places from the left.
const [LEFT, MIDDLE, RIGHT] = [160, 270, 380].map((left) => `left: ${left}px`);
const place = (gamePage: GamePage, left: string) =>
    gamePage.element().locator(`[data-target-of][style*="${left}"]`);

async function putIn(gamePage: GamePage, shape: string, left: string) {
    await gamePage.dragOnto(gamePage.item(shape), place(gamePage, left));
    await gamePage.expectItemOn(shape, place(gamePage, left));
}

test.describe("Two targets that share an id", () => {
    for (const [first, second] of [
        ["square", "triangle"],
        ["triangle", "square"],
    ]) {
        test(`the ${first} on the left and the ${second} in the middle is right`, async ({
            page,
        }) => {
            const gamePage = await openPage(page);
            await putIn(gamePage, first, LEFT);
            await putIn(gamePage, second, MIDDLE);
            await putIn(gamePage, "circle", RIGHT);
            await gamePage.check();
            await gamePage.expectState("correct");
            await gamePage.expectScore("1 / 1");
        });
    }

    test("a wrong shape in one of them is wrong, and Try Again keeps the shapes there", async ({
        page,
    }) => {
        const gamePage = await openPage(page);
        await putIn(gamePage, "triangle", LEFT);
        await putIn(gamePage, "circle", MIDDLE);
        await putIn(gamePage, "square", RIGHT);
        await gamePage.check();
        await gamePage.expectState("wrong");

        await gamePage.tryAgain();
        await gamePage.expectItemOn("triangle", place(gamePage, LEFT));
        // Each target holds one shape, so these send each other back.
        await putIn(gamePage, "square", MIDDLE);
        await putIn(gamePage, "circle", RIGHT);
        await gamePage.check();
        await gamePage.expectState("correct");
    });

    test("Show Answer puts one shape in each, and the score counts the page wrong", async ({
        page,
    }) => {
        const gamePage = await openPage(page);
        await putIn(gamePage, "circle", LEFT);
        await gamePage.check();
        await gamePage.expectState("wrong");

        await gamePage.showAnswer();

        await gamePage.expectState("solution");
        const middleOf = async (shape: string) => {
            const box = await gamePage.whereIs(shape);
            return box.x + box.width / 2;
        };
        const middleOfPlace = async (left: string) => {
            const box = (await place(gamePage, left).boundingBox())!;
            return box.x + box.width / 2;
        };
        for (const [shape, left] of [
            ["square", LEFT],
            ["triangle", MIDDLE],
            ["circle", RIGHT],
        ]) {
            expect(
                Math.abs((await middleOf(shape)) - (await middleOfPlace(left))),
                `the ${shape} should be in its place (pixels off)`,
            ).toBeLessThanOrEqual(1);
        }
        await gamePage.expectScore("0 / 1");
    });
});
