import { expect, Page, test } from "@playwright/test";
import {
    clearSounds,
    expectSoundPlayed,
    GamePage,
    openGamePage,
} from "./games";

// Plays the Ethiopian Money Game (https://issues.bloomlibrary.org/youtrack/issue/BL-17589) with the
// real mouse. It is a real book, made from an ActivePresenter game, and public/testBooks has it as
// the .bloompub on that card holds it: a menu, three Multiple Choice pages that ask how much money
// is there (level 1), and eighteen pages that ask the reader to put an amount on the table (levels 2
// to 4). Bloom lets the reader drag the notes, and the script makeAnAmount.js judges the sum.
//
// Every game page allows two tries, keeps the reader's work after a wrong one, offers no Show Answer,
// keeps the reader until it is finished, and adds to the score of its level. The last page of each
// level goes back to the menu.

const kBook = "/testBooks/Ethiopian Money Game/Ethiopian Money Game.htm";
const kRightSound = /^correct\.mp3/;
const kWrongSound = /^wrong\.mp3/;

const kMenu = "7e185b2f-cde2-4eca-969c-e9766cacc634";

// The notes on the table, by what each is worth.
type Notes = Record<number, number>;

// Of each level: its first and last pages, the page after its first, and an answer to the first.
const kLevel1 = {
    name: "level 1",
    first: "bda29b5f-fa8e-40c8-a45e-9ca64cbd2910",
    second: "f626d2ad-8d2a-4484-9349-457f1c164caa",
    last: "b71e4547-0553-4b68-b00e-6e9367388a3a",
    right: "ብር 70",
    wrong: "ብር 60",
    rightOnLast: "ብር 190",
};
const kSumLevels: {
    name: string;
    first: string;
    second: string;
    last: string;
    right: Notes;
    // Notes of the same kinds as the right answer's, that add up to something else.
    wrong: Notes;
    rightOnLast: Notes;
}[] = [
    {
        name: "level 2",
        first: "c7d6f608-bdca-42b5-946f-6c66787cb5d1",
        second: "70bb39b1-5fbd-4357-a994-cc646bd3c840",
        last: "594214e8-de72-4fd6-b47c-ed9abfe8650e",
        right: { 50: 3, 10: 3, 5: 1 }, // 185
        wrong: { 50: 3, 10: 2, 5: 1 },
        rightOnLast: { 50: 3, 10: 1, 5: 1 }, // 165
    },
    {
        name: "level 3",
        first: "832d3012-39df-4f16-bac3-8db62aa008e6",
        second: "6d1d7e9a-a0c6-438e-9e0a-5b09f955a98f",
        last: "cd2b0ef0-4f4d-48c8-9b91-431c9962bd68",
        right: { 100: 3, 50: 1, 10: 1 }, // 360
        wrong: { 100: 2, 50: 1, 10: 1 },
        rightOnLast: { 100: 3, 50: 2, 10: 3 }, // 430
    },
    {
        name: "level 4",
        first: "ccf3b0e9-c39d-4846-bfc8-d7e380696bae",
        second: "238d9064-850c-4ab5-b026-5b0316fe74d0",
        last: "4c31a46e-768d-4cb2-8c80-5ba518649e7a",
        right: { 200: 5, 100: 3, 50: 1 }, // 1350
        wrong: { 200: 5, 100: 2, 50: 1 },
        rightOnLast: { 200: 5, 100: 5, 50: 3 }, // 1650
    },
];
const kLevels = [kLevel1, ...kSumLevels];
const [kLevel2] = kSumLevels;

const openPage = (page: Page, pageId: string) =>
    openGamePage(page, kBook, pageId);

const tableOf = (gamePage: GamePage) =>
    gamePage.element().locator('[data-game-role="table"]');
const notesOf = (gamePage: GamePage, worth: number) =>
    gamePage.element().locator(`[data-draggable-id="birr${worth}"]`);
const notesOnTable = (gamePage: GamePage) =>
    gamePage
        .element()
        .locator('[data-game-role="note"].bloom-draggedToTarget');

// Drags the top note of a pile in the pocket onto the table.
async function putNoteOnTable(gamePage: GamePage, worth: number) {
    const before = await notesOnTable(gamePage).count();
    const topNote = notesOf(gamePage, worth)
        .and(gamePage.page.locator(":not(.bloom-draggedToTarget)"))
        .last();
    await gamePage.dragOnto(topNote, tableOf(gamePage));
    await expect(
        notesOnTable(gamePage),
        `another ${worth} birr note should be on the table`,
    ).toHaveCount(before + 1);
}

async function putNotesOnTable(gamePage: GamePage, notes: Notes) {
    for (const [worth, count] of Object.entries(notes)) {
        for (let i = 0; i < count; i++)
            await putNoteOnTable(gamePage, Number(worth));
    }
}

// Gives an answer to the page: a choice on level 1, notes on the table on the others.
async function answer(gamePage: GamePage, value: string | Notes) {
    if (typeof value === "string") {
        await gamePage.choose(value);
    } else {
        await putNotesOnTable(gamePage, value);
    }
    await gamePage.check();
}

// Checks that the player has turned to a page that asks for an amount, and that its script has
// started, which leaves Check disabled until a note is on the table.
async function expectTurnedToSumPage(gamePage: GamePage, pageId: string) {
    await gamePage.expectPlayerOnPage(pageId);
    await expect(gamePage.element().locator(".check-button")).toBeDisabled();
}

test.describe("The menu", () => {
    for (const level of kLevels) {
        test(`goes to the first page of ${level.name}`, async ({ page }) => {
            const gamePage = await openPage(page, kMenu);
            await gamePage
                .element()
                .locator(`[data-game-role="${level.name.replace(" ", "-")}"]`)
                .click();
            await gamePage.expectPlayerOnPage(level.first);
        });
    }
});

for (const level of kLevels) {
    test.describe(level.name, () => {
        test("a right answer finishes the page, and Next goes on", async ({
            page,
        }) => {
            const gamePage = await openPage(page, level.first);

            await answer(gamePage, level.right);

            await gamePage.expectState("correct");
            await expectSoundPlayed(page, kRightSound);
            await gamePage.expectButtonsShowing(["next", "play-again"]);
            await gamePage.next();
            await gamePage.expectPlayerOnPage(level.second);
        });

        test("a wrong answer can be tried again once, and then the page is finished", async ({
            page,
        }) => {
            const gamePage = await openPage(page, level.first);

            await answer(gamePage, level.wrong);
            await gamePage.expectState("wrong");
            await expectSoundPlayed(page, kWrongSound);
            await gamePage.expectButtonsShowing(["try-again"]);
            await expect(gamePage.player.nextButton()).toBeHidden();

            await gamePage.tryAgain();
            await gamePage.expectState("start");
            await gamePage.expectButtonsShowing(["check"]);

            await clearSounds(page);
            await gamePage.check();
            await gamePage.expectState("wrong");
            await expectSoundPlayed(page, kWrongSound);
            await gamePage.expectButtonsShowing(["next", "play-again"]);
        });

        test("the last page goes back to the menu", async ({ page }) => {
            const gamePage = await openPage(page, level.last);
            await answer(gamePage, level.rightOnLast);
            await gamePage.expectState("correct");

            await gamePage.next();

            await gamePage.expectPlayerOnPage(kMenu);
        });
    });
}

test.describe("Making an amount", () => {
    test("Check waits for a note on the table", async ({ page }) => {
        const gamePage = await openPage(page, kLevel2.first);
        const check = gamePage.element().locator(".check-button");
        await expect(check).toBeDisabled();

        await putNoteOnTable(gamePage, 50);
        await expect(check).toBeEnabled();

        // The amount at the top right of the page is off the table.
        await gamePage.dragOnto(
            notesOnTable(gamePage),
            gamePage.element().locator('[data-game-role="badge"]'),
        );
        await expect(notesOnTable(gamePage)).toHaveCount(0);
        await expect(check).toBeDisabled();
    });

    test("any notes that add up to the amount are right", async ({ page }) => {
        const gamePage = await openPage(page, kLevel2.first);
        // 185, with none of the four 10s that the other test uses three of.
        await answer(gamePage, { 50: 3, 10: 2, 5: 3 });
        await gamePage.expectState("correct");
    });

    test("Try Again keeps the notes, so that the reader can put the sum right", async ({
        page,
    }) => {
        const gamePage = await openPage(page, kLevel2.first);
        await answer(gamePage, kLevel2.wrong); // 175
        await gamePage.expectState("wrong");

        await gamePage.tryAgain();
        await expect(notesOnTable(gamePage)).toHaveCount(6);
        await putNoteOnTable(gamePage, 10);
        await gamePage.check();

        await gamePage.expectState("correct");
    });

    test("Play again puts the notes back in the pocket", async ({ page }) => {
        const gamePage = await openPage(page, kLevel2.first);
        await answer(gamePage, kLevel2.right);
        await gamePage.expectState("correct");

        await gamePage.playAgain();

        await gamePage.expectState("start");
        await expect(notesOnTable(gamePage)).toHaveCount(0);
        await expect(
            gamePage.element().locator(".check-button"),
        ).toBeDisabled();
        await answer(gamePage, kLevel2.right);
        await gamePage.expectState("correct");
    });

    test("a page that the reader left and came back to starts over", async ({
        page,
    }) => {
        const gamePage = await openPage(page, kLevel2.first);
        await answer(gamePage, kLevel2.right);
        await gamePage.expectState("correct");
        await gamePage.next();
        await expectTurnedToSumPage(gamePage, kLevel2.second);
        // The new page is a game of its own: 145.
        await answer(gamePage, { 50: 2, 10: 4, 5: 1 });
        await gamePage.expectState("correct");

        await gamePage.player.goToPreviousPage();

        await expectTurnedToSumPage(gamePage, kLevel2.first);
        await gamePage.expectState("start");
        await expect(notesOnTable(gamePage)).toHaveCount(0);
        await answer(gamePage, kLevel2.wrong);
        await gamePage.expectState("wrong");
    });
});

test.describe("The score of a level", () => {
    test("counts its pages, on every page of the level, until Play again", async ({
        page,
    }) => {
        const gamePage = await openPage(page, kLevel2.first);
        await gamePage.expectScore("0 / 0");
        await answer(gamePage, kLevel2.right);
        await gamePage.expectScore("1 / 1");

        await gamePage.next();
        await expectTurnedToSumPage(gamePage, kLevel2.second);
        await gamePage.expectScore("1 / 1");
        // Not 145. The first wrong try does not count, since the reader has another.
        await answer(gamePage, { 50: 2 });
        await gamePage.expectState("wrong");
        await gamePage.expectScore("1 / 1");
        await gamePage.tryAgain();
        await gamePage.check();
        await gamePage.expectScore("1 / 2");

        // A page that has counted does not count again when the reader comes back to it.
        await gamePage.player.goToPreviousPage();
        await expectTurnedToSumPage(gamePage, kLevel2.first);
        await answer(gamePage, kLevel2.right);
        await gamePage.expectScore("1 / 2");

        await gamePage.playAgain();
        await gamePage.expectScore("0 / 0");
    });

    test("is apart from the score of another level", async ({ page }) => {
        const gamePage = await openPage(page, kLevel1.last);
        await answer(gamePage, kLevel1.rightOnLast);
        await gamePage.expectScore("1 / 1");
        await gamePage.next();
        await gamePage.expectPlayerOnPage(kMenu);

        await gamePage.element().locator('[data-game-role="level-2"]').click();
        await expectTurnedToSumPage(gamePage, kLevel2.first);

        await gamePage.expectScore("0 / 0");
    });
});
