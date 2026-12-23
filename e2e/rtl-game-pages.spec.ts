import { expect, Locator, Page, test } from "@playwright/test";
import { serveBookWithChanges } from "./gameBook";
import { boxOf, GamePage, openGamePage } from "./games/games";

// Game pages of a right-to-left book (src/shared/gamePageDirection.ts), in Persian.

const kBook = "/testBooks/Persian Game Pages/Persian Game Pages.htm";
const kTextChoices = "c1dc386f-4e95-490e-b244-ce813c0d0bbf";
const kPictureChoices = "25ba628a-e76f-45c1-98d5-8b4f820f4afa";
const kOrderWords = "3c79a7ee-416c-4369-aede-80749627981f";
const kWordInSentence = "bb2f9912-208a-4eb1-9a0e-e601a8bac3ab";
const kQuizBook = "/testBooks/Bloom 6.6 Games/Bloom 6.6 Games.htm";
const kQuizPage = "6b1e8f0a-0012-4c1e-9a6e-000000000012";

const pageOf = (gamePage: GamePage) => gamePage.element();
const rightEdge = async (elt: Locator) => {
    const box = await boxOf(elt);
    return box.x + box.width;
};

// How far the choice's radio button or checkbox is from the left and right edges of the choice's own
// box, in the page's own pixels; less than 0 is outside. The marker is a ::before, which has no box of
// its own, so this works it out from its styles.
const markerInsets = (choice: Locator) =>
    choice.evaluate((elt) => {
        const paragraph = elt.querySelector(
            ".bloom-editable.bloom-visibility-code-on > p",
        );
        const drawnOn = paragraph ?? elt;
        const { left, right } = getComputedStyle(drawnOn, "::before");
        return { left: parseFloat(left), right: parseFloat(right) };
    });

async function chooseWrongAndCheck(gamePage: GamePage) {
    await pageOf(gamePage)
        .locator(".game-choice:not(.game-choice-correct)")
        .first()
        .click();
    await gamePage.check();
    await gamePage.expectState("wrong");
}

test("the radio button of a choice is at its right, beside the start of its words", async ({
    page,
}) => {
    const gamePage = await openGamePage(page, kBook, kTextChoices);
    const choices = pageOf(gamePage).locator(".game-choice");
    await expect(choices).toHaveCount(4);
    for (const choice of await choices.all())
        expect((await markerInsets(choice)).right).toBe(-34);
});

test("a picture with a radio button has it at the right, and a choice in English at the left", async ({
    page,
}) => {
    await serveBookWithChanges(page, kBook, [
        [
            'data-choice-mode="single" data-show-choice-markers="false"',
            'data-choice-mode="single"',
        ],
    ]);
    const pictures = await openGamePage(page, kBook, kPictureChoices);
    const picture = pageOf(pictures).locator(".game-choice").first();
    expect((await markerInsets(picture)).right).toBe(-34);

    const book = "/testBooks/multiple-choice-games/multiple-choice-games.htm";
    const english = await openGamePage(
        page,
        book,
        "7c2e9b1d-0001-4d2a-8b7f-000000000001",
    );
    const choice = pageOf(english).locator(".game-choice").first();
    expect((await markerInsets(choice)).left).toBe(-34);
});

test("the buttons are in order from the right, with room between them", async ({
    page,
}) => {
    const gamePage = await openGamePage(page, kBook, kTextChoices);
    const button = (name: string) => pageOf(gamePage).locator(`.${name}`);
    const gapBetween = async (first: Locator, second: Locator) =>
        (await boxOf(first)).x - (await rightEdge(second));

    await chooseWrongAndCheck(gamePage);
    const tryAgain = button("try-again-button");
    const showAnswer = button("show-correct-button");
    expect(await gapBetween(tryAgain, showAnswer)).toBeGreaterThan(8);

    await gamePage.showAnswer();
    const playAgain = button("game-play-again-button");
    const next = button("game-next-button");
    expect(await gapBetween(playAgain, next)).toBeGreaterThan(8);

    // Each icon is on the side of its words where the reader meets it: Play again's first, Next's last,
    // and Next's arrow points the way that the pages turn.
    const iconIsInRightHalf = async (elt: Locator) => {
        const [icon, whole] = [
            await boxOf(elt.locator("svg")),
            await boxOf(elt),
        ];
        return icon.x + icon.width / 2 > whole.x + whole.width / 2;
    };
    expect(await iconIsInRightHalf(playAgain)).toBe(true);
    expect(await iconIsInRightHalf(next)).toBe(false);
    expect(
        await next
            .locator("svg")
            .evaluate((e) => getComputedStyle(e).transform),
    ).toBe("matrix(-1, 0, 0, 1, 0, 0)");
});

// The words of the sentence by where the reader sees them: row by row, each from the right.
const wordsAsRead = (gamePage: GamePage) =>
    pageOf(gamePage)
        .locator(".drag-item-random-sentence .drag-item-order-word")
        .evaluateAll((words) =>
            words
                .filter((word) => (word as HTMLElement).offsetWidth > 0)
                .map((word) => ({
                    text: word.textContent!,
                    box: word.getBoundingClientRect(),
                }))
                .sort((a, b) =>
                    Math.abs(a.box.top - b.box.top) > a.box.height / 2
                        ? a.box.top - b.box.top
                        : b.box.right - a.box.right,
                )
                .map(({ text }) => text),
        );

test.describe("Order Words", () => {
    const openOrderWords = async (page: Page) => {
        // The words start in the sentence's order, but with the first of them last.
        await page.addInitScript(() => (Math.random = () => 0));
        return openGamePage(page, kBook, kOrderWords);
    };
    const sentenceOf = async (gamePage: GamePage) =>
        (await pageOf(gamePage)
            .locator(".drag-item-random-sentence")
            .getAttribute("data-answer"))!.split(" ");

    test("the sentence as a Persian reads it is right", async ({ page }) => {
        const gamePage = await openOrderWords(page);
        const sentence = await sentenceOf(gamePage);
        expect(await wordsAsRead(gamePage)).not.toEqual(sentence);
        await gamePage.arrangeWords(sentence);
        expect(await wordsAsRead(gamePage)).toEqual(sentence);
        await gamePage.check();
        await gamePage.expectState("correct");
    });

    test("so it is when nothing around the page is right to left, as in Bloom's Play tab", async ({
        page,
    }) => {
        await page.addInitScript(() => {
            const style = document.createElement("style");
            style.textContent = ".bloomPlayer-page { direction: ltr; }";
            document.addEventListener("DOMContentLoaded", () =>
                document.head.appendChild(style),
            );
        });
        const gamePage = await openOrderWords(page);
        expect(
            await pageOf(gamePage).evaluate(
                (elt) => getComputedStyle(elt).direction,
            ),
            "test setup: the page should have no direction from around it",
        ).toBe("ltr");
        const sentence = await sentenceOf(gamePage);
        await chooseShowAnswer(gamePage);
        expect(await wordsAsRead(gamePage)).toEqual(sentence);
    });

    async function chooseShowAnswer(gamePage: GamePage) {
        await gamePage.check();
        await gamePage.expectState("wrong");
        await gamePage.showAnswer();
    }

    test("a word dragged keeps its place under the pointer, and goes last when let go at the left", async ({
        page,
    }) => {
        const gamePage = await openOrderWords(page);
        const words = pageOf(gamePage).locator(
            ".drag-item-random-sentence .drag-item-order-word",
        );
        const count = await words.count();
        const text = await words.first().textContent();
        const from = await boxOf(words.first());
        const last = await boxOf(words.last());
        const start = {
            x: from.x + from.width / 2,
            y: from.y + from.height / 2,
        };
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        // The copy that follows the pointer is the last thing in the sentence.
        const copy = await boxOf(words.last());
        expect(Math.abs(copy.x - from.x)).toBeLessThan(3);

        await page.mouse.move(last.x - 15, last.y + last.height / 2);
        await page.waitForTimeout(300);
        await page.mouse.up();
        expect((await wordsAsRead(gamePage))[count - 1]).toBe(text);
    });
});

test("a target that holds several pieces fills from its right", async ({
    page,
}) => {
    await serveBookWithChanges(page, kBook, [
        [
            'data-target-of="lion" style="left: 227.569px; top: 86.5142px; width: 90px;',
            'data-target-of="lion" data-target-holds="any" style="left: 27px; top: 86px; width: 300px;',
        ],
    ]);
    const gamePage = await openGamePage(page, kBook, kWordInSentence);
    const pieces = pageOf(gamePage).locator("[data-draggable-id]");
    const target = pageOf(gamePage).locator("[data-target-of]");
    for (const piece of await pieces.all())
        await gamePage.dragOnto(piece, target);
    const [first, second] = [
        await boxOf(pieces.nth(0)),
        await boxOf(pieces.nth(1)),
    ];
    // The target's border is outside the box that holds the pieces.
    expect(
        Math.abs((await rightEdge(target)) - first.x - first.width),
    ).toBeLessThan(5);
    expect(Math.abs(first.x - second.x - second.width)).toBeLessThan(1);
});

test("the checkbox of a quiz answer is at the right of its words, where a click selects it", async ({
    page,
}) => {
    await page.route("**/Bloom 6.6 Games/meta.json", async (route) => {
        const response = await route.fetch();
        await route.fulfill({
            response,
            json: { ...(await response.json()), isRtl: true },
        });
    });
    // The book is in English, so its style for that language stands in for a right-to-left one.
    await page.route("**/defaultLangStyles.css", async (route) => {
        const response = await route.fetch();
        await route.fulfill({
            response,
            body: (await response.text()) + "\n[lang='en'] { direction: rtl; }",
        });
    });
    const quiz = await openGamePage(page, kQuizBook, kQuizPage);
    const answer = quiz.quizAnswer("triangle");
    const words = answer.locator(".bloom-visibility-code-on p");
    const paragraph = await words.evaluate((p) => {
        const range = document.createRange();
        range.selectNodeContents(p);
        const { right, top, height } = range.getBoundingClientRect();
        return { right, middle: top + height / 2 };
    });
    const input = await boxOf(answer.locator("input"));
    const box = await answer
        .locator("input + div")
        .evaluate((div) => parseFloat(getComputedStyle(div, "::before").right));
    expect(box).toBe(-30);
    expect(input.x + input.width).toBeGreaterThan(paragraph.right + 10);

    // On the checkbox, which is drawn between 12 and 30 pixels beyond the words' box.
    const zoom = input.width / 40;
    const textBox = await boxOf(answer.locator("input + div"));
    await page.mouse.click(
        textBox.x + textBox.width + 21 * zoom,
        paragraph.middle,
    );
    await expect(answer.locator("input")).toBeChecked();
});
