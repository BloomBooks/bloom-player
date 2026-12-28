import { expect, Locator, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// Comprehension quiz pages (e2e/COVERAGE.md rows 12.4 and 12.5): the pages that the player makes
// from an old book's questions.json, and a quiz page that shows again the answers that the reader
// chose, from the player's own memory or from data that the host stored.

// sample-dom-activity has a questions.json with two questions, as Bloom before 4.6 wrote, and
// quiz pages of its own. The player puts a page for each question just before the first page of
// the back matter, which is the book's inside back cover, so they are the pages at index 5 and 6.
const kQuizBook = "/testBooks/sample-dom-activity/Simple Activities.htm";
const kFirstLegacyQuizPage = 5;
// Its page at index 1 is a quiz page in the current format, whose answers are "wrong", "correct"
// and "wrong"; so the tests find them by place.
const kQuizPage = 1;

// The right and wrong sounds are bloom-player's own (ActivityContext.ts).
const kRightSound = /^right_answer/;
const kWrongSound = /^wrong_answer/;

/** The answers of the quiz on the page that the player shows. */
function answers(player: PlayerPage): Locator {
    return player
        .activePage()
        .locator(".checkbox-and-textbox-choice:not(.empty)");
}

/** An answer of the quiz on the page that the player shows, found by its whole text. */
function answer(player: PlayerPage, text: string): Locator {
    return answers(player).filter({
        hasText: new RegExp(`^\\s*${text}\\s*$`),
    });
}

const kFirstWrong = 0;
const kRight = 1;
const kSecondWrong = 2;

/** Note the file name of every sound that starts playing (before the book opens). */
async function recordSounds(page: Page): Promise<void> {
    await page.addInitScript(() => {
        const w = window as unknown as { soundsPlayed: string[] };
        w.soundsPlayed = [];
        const realPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
            const url = this.currentSrc || this.src;
            w.soundsPlayed.push(decodeURIComponent(url.split("/").pop() ?? ""));
            return realPlay.call(this);
        };
    });
}

const soundsPlayed = (page: Page) =>
    page.evaluate(
        () => (window as unknown as { soundsPlayed: string[] }).soundsPlayed,
    );

async function expectSoundPlayed(page: Page, file: RegExp): Promise<void> {
    await expect
        .poll(() => soundsPlayed(page), {
            message: `A sound matching ${file} should have played`,
        })
        .toContainEqual(expect.stringMatching(file));
}

/**
 * Check that the reader's earlier choices show on the quiz page: the wrong answer marked as
 * tried, the right one checked, and the other wrong one untouched.
 */
async function expectChoicesShown(
    player: PlayerPage,
    triedWrong: number,
    untriedWrong: number,
): Promise<void> {
    const tried = answers(player).nth(triedWrong);
    const right = answers(player).nth(kRight);
    const untried = answers(player).nth(untriedWrong);
    await expect(tried).toHaveClass(/\bwasSelectedAtOnePoint\b/);
    await expect(tried.locator("input")).not.toBeChecked();
    await expect(right).toHaveClass(/\bwasSelectedAtOnePoint\b/);
    await expect(right.locator("input")).toBeChecked();
    await expect(untried).not.toHaveClass(/\bwasSelectedAtOnePoint\b/);
    await expect(untried.locator("input")).not.toBeChecked();
}

/** Open the book on its quiz page, and choose a wrong answer and then the right one. */
async function chooseOnQuizPage(
    player: PlayerPage,
    wrong: number,
): Promise<void> {
    await player.gotoBook(kQuizBook, { "start-page": String(kQuizPage) });
    await expect(
        player.activePage(),
        "test setup: the start page should be the quiz page",
    ).toContainText("This page has the new activity html format");
    await expect(answers(player)).toHaveCount(3);
    await answers(player).nth(wrong).click();
    await answers(player).nth(kRight).click();
    await expect(answers(player).nth(kRight).locator("input")).toBeChecked();
}

test.describe("an old book's questions.json", () => {
    test("becomes a quiz page for each question, before the back matter", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kQuizBook, {
            "start-page": String(kFirstLegacyQuizPage - 1),
        });
        await expect(
            player.activePage(),
            "test setup: the page before the questions should be the book's last content page",
        ).toContainText("Text Prompt with 3 Picture Choices");

        for (const [number, answers] of [
            [1, ["wrong", "this one!", "wrong"]],
            [2, ["yuck", "yum", "meh"]],
        ] as const) {
            await player.goToNextPage();
            await expect(player.activePage()).toHaveClass(
                /\bsimple-comprehension-quiz\b/,
            );
            await expect(player.activePage()).toContainText(
                "Check Your Understanding",
            );
            await expect(player.activePage()).toContainText(
                `This is ${number} of 2 pages generated dynamically from a legacy questions.json`,
            );
            await expect(
                player
                    .activePage()
                    .locator(".checkbox-and-textbox-choice:not(.empty)"),
            ).toHaveText(answers.map((a) => new RegExp(`^\\s*${a}\\s*$`)));
        }

        await player.goToNextPage();
        await expect(player.activePage()).toHaveClass(/\binsideBackCover\b/);
    });

    test("makes quiz pages that mark a wrong answer wrong and the right one right", async ({
        page,
    }) => {
        await recordSounds(page);
        const player = new PlayerPage(page);
        await player.gotoBook(kQuizBook, {
            "start-page": String(kFirstLegacyQuizPage + 1),
        });
        await expect(player.activePage()).toContainText(
            "This is 2 of 2 pages generated dynamically",
        );

        await answer(player, "meh").click();
        await expect(answer(player, "meh")).toHaveClass(
            /\bwasSelectedAtOnePoint\b/,
        );
        await expect(answer(player, "meh").locator("input")).not.toBeChecked();
        await expectSoundPlayed(page, kWrongSound);

        await answer(player, "yum").click();
        await expect(answer(player, "yum").locator("input")).toBeChecked();
        await expectSoundPlayed(page, kRightSound);
    });

    test("that Bloom wrote only for Bloom Reader 1 makes no pages", async ({
        page,
    }) => {
        // Testing Away Again's questions.json is marked onlyForBloomReader1, so the title page
        // follows its last content page.
        const player = new PlayerPage(page);
        await player.gotoBook("/testBooks/Testing Away Again/index.htm", {
            "start-page": "3",
        });
        await expect(
            player.activePage(),
            "test setup: the start page should be the book's last content page",
        ).toHaveAttribute("data-page-number", "4");

        await player.goToNextPage();
        await expect(player.activePage()).toHaveClass(/\btitlePage\b/);
        await expect(
            page.locator(".bloom-page.simple-comprehension-quiz"),
        ).toHaveCount(0);
    });
});

test.describe("a quiz page shown again", () => {
    test("shows the answers that the reader chose before", async ({ page }) => {
        const player = new PlayerPage(page);
        await chooseOnQuizPage(player, kFirstWrong);

        await player.goToNextPage();
        await player.goToNextPage();
        await expect(
            player.activePage(),
            "test setup: two pages on should be a page that the player has not built yet",
        ).toContainText("Picture & Three Choices");
        await player.goToPreviousPage();
        await player.goToPreviousPage();
        await expect(player.activePage()).toContainText(
            "This page has the new activity html format",
        );

        await expectChoicesShown(player, kFirstWrong, kSecondWrong);
    });

    test("in a new session shows the answers that the host stored and gave back", async ({
        page,
    }) => {
        // A host such as Bloom Reader keeps what the player sends it as storePageData messages,
        // and gives it all back in a restorePageData message when it opens the book again. Here
        // the host is a stand-in for Bloom Reader's ParentProxy, which notes what the player
        // stores. It gives the data back with postMessage, as a host page does. Bloom Reader's own
        // way, window.BloomPlayer.receiveMessage, reaches the same handler (host-messages.spec.ts).
        await page.addInitScript(() => {
            const w = window as unknown as {
                ParentProxy: object;
                storedPageData: Record<string, string>;
            };
            w.storedPageData = {};
            w.ParentProxy = {
                receiveMessage: (text: string) => {
                    const message = JSON.parse(text);
                    if (message.messageType === "storePageData")
                        w.storedPageData[message.key] = message.value;
                },
            };
        });
        const player = new PlayerPage(page);
        await chooseOnQuizPage(player, kSecondWrong);
        const stored = await page.evaluate(
            () =>
                (window as unknown as { storedPageData: object })
                    .storedPageData,
        );

        // A new session: the player loads again, with nothing left of its own memory, and the
        // host gives back what it stored before the reader reaches the quiz page.
        await player.gotoBook(kQuizBook, {
            "start-page": String(kQuizPage - 1),
        });
        await page.evaluate((pageData) => {
            window.postMessage(
                JSON.stringify({ messageType: "restorePageData", pageData }),
                "*",
            );
        }, stored);
        await player.goToNextPage();
        await expect(player.activePage()).toContainText(
            "This page has the new activity html format",
        );

        await expectChoicesShown(player, kSecondWrong, kFirstWrong);
    });

    test("in a new session that the host gives nothing shows no answer chosen", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await chooseOnQuizPage(player, kFirstWrong);

        await player.gotoBook(kQuizBook, { "start-page": String(kQuizPage) });

        await expect(answers(player)).toHaveCount(3);
        for (const place of [kFirstWrong, kRight, kSecondWrong]) {
            await expect(answers(player).nth(place)).not.toHaveClass(
                /\bwasSelectedAtOnePoint\b/,
            );
            await expect(
                answers(player).nth(place).locator("input"),
            ).not.toBeChecked();
        }
    });
});
