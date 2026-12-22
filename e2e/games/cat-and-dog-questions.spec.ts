import { expect, Page, test } from "@playwright/test";
import { serveBookWithChanges } from "../gameBook";
import { GamePage, openGamePage } from "./games";

// Plays the questions of "Cat and Dog and the Hats"
// (https://issues.bloomlibrary.org/youtrack/issue/BL-17588), a real book whose questions were made
// from an ActivePresenter game, with the real mouse. public/testBooks has the cover, the five question
// pages and the pages after them; the story, with its videos, is left out. The questions add to one
// score, and the end page has a Replay button, an ordinary link to the first question.

const kBook = "/testBooks/Cat and Dog Questions/Cat and Dog Questions.htm";
const kQuestions = [
    "be439778-c175-43f4-84f0-8a7dd54fd00c", // Which hats? It allows one try.
    "753b0b0a-8231-45ca-acac-3648261226ba",
    "548e18fc-fdfb-4d55-b94a-a786833bdf51",
    "c75d972b-c025-4a7a-b3b1-d7a4a1144671",
    "ea61c9a6-250c-47c6-864f-e210937e18cf", // words into gaps
];
const kEndPage = "e8278618-5d89-4f13-a2e6-4f0a8c33df6b";

const check = (gamePage: GamePage) =>
    gamePage.element().locator(".check-button");

// Answers the question that shows: the choice that is right, or every piece on its own target.
async function answerRight(gamePage: GamePage) {
    const page = gamePage.element();
    const choice = page.locator(".game-choice-correct");
    if (await choice.count()) {
        await choice.click();
    } else {
        const targets = page.locator("[data-target-of]");
        for (let i = 0; i < (await targets.count()); i++) {
            const id = await targets.nth(i).getAttribute("data-target-of");
            const piece = page.locator(`[data-draggable-id="${id}"]`);
            await gamePage.dragOnto(piece, targets.nth(i));
            await expect(piece).toHaveClass(/\bbloom-draggedToTarget\b/);
        }
    }
    await gamePage.check();
    await gamePage.expectState("correct");
}

async function playEveryQuestion(gamePage: GamePage) {
    for (let i = 0; i < kQuestions.length; i++) {
        await gamePage.expectPlayerOnPage(kQuestions[i]);
        await gamePage.expectScore(`${i} / ${i}`);
        await expect(check(gamePage)).toBeDisabled();
        await answerRight(gamePage);
        await gamePage.expectScore(`${i + 1} / ${i + 1}`);
        await gamePage.next();
    }
    await gamePage.expectPlayerOnPage(kEndPage);
}

const openFirstQuestion = (page: Page) =>
    openGamePage(page, kBook, kQuestions[0]);

test("Replay on the end page goes to the first question, and a second round counts", async ({
    page,
}) => {
    test.setTimeout(60_000);
    const gamePage = await openFirstQuestion(page);
    await playEveryQuestion(gamePage);

    await gamePage.element().getByText("Replay").first().click();

    await playEveryQuestion(gamePage);
});

test("a reader who pages back to look keeps the score", async ({ page }) => {
    const gamePage = await openGamePage(page, kBook, kQuestions[4]);
    await answerRight(gamePage);
    await gamePage.expectScore("1 / 1");

    for (const question of [3, 2, 1, 0]) {
        await gamePage.player.goToPreviousPage();
        await gamePage.expectPlayerOnPage(kQuestions[question]);
        await gamePage.expectScore("1 / 1");
    }
});

// Going back to the first question is not a wish to play again, however the reader does it. The book has
// no such links, so these tests add one to the first question's title, and change the Replay button.
test.describe("The score stays", () => {
    const title = "Drag the correct hats on Cat and Dog's heads.";

    async function openWithLinks(
        page: Page,
        titleLink: string,
        replayLink = `#${kQuestions[0]}`,
    ) {
        const linkTitle: [string, string] = [
            `<p>${title}</p>`,
            // Clicks go through the box that the title is in.
            `<p data-href="${titleLink}" style="pointer-events: auto">${title}</p>`,
        ];
        await serveBookWithChanges(page, kBook, [
            // The title is there in two languages, with the same words.
            linkTitle,
            linkTitle,
            [`data-href="#${kQuestions[0]}"`, `data-href="${replayLink}"`],
        ]);
        const gamePage = await openFirstQuestion(page);
        await answerRight(gamePage);
        await gamePage.expectScore("1 / 1");
        await gamePage.element().locator("[data-href]:visible").click();
        return gamePage;
    }

    test("when the reader presses the player's Back", async ({ page }) => {
        const gamePage = await openWithLinks(page, `#${kEndPage}`);
        await gamePage.expectPlayerOnPage(kEndPage);
        await gamePage.player.clickBackButton();
        await gamePage.expectPlayerOnPage(kQuestions[0]);
        await gamePage.expectScore("1 / 1");
    });

    test("when the reader follows a link that goes back", async ({ page }) => {
        const gamePage = await openWithLinks(page, `#${kEndPage}`, "back");
        await gamePage.expectPlayerOnPage(kEndPage);
        await gamePage.element().getByText("Replay").first().click();
        await gamePage.expectPlayerOnPage(kQuestions[0]);
        await gamePage.expectScore("1 / 1");
    });

    test("when the reader follows a link to the page that shows", async ({
        page,
    }) => {
        const gamePage = await openWithLinks(page, `#${kQuestions[0]}`);
        // The page stays finished; if the score had started again, the next page would show 0 / 0.
        await gamePage.next();
        await gamePage.expectPlayerOnPage(kQuestions[1]);
        await gamePage.expectScore("1 / 1");
    });
});

test("Check with no hat on a head uses no try", async ({ page }) => {
    const gamePage = await openFirstQuestion(page);
    await expect(check(gamePage)).toBeDisabled();
    // Press where Check is, as a finger might.
    await check(gamePage).click({ force: true });
    await gamePage.expectState("start");
    await gamePage.expectScore("0 / 0");

    await answerRight(gamePage);
    await gamePage.expectScore("1 / 1");
});
