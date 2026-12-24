import { expect, Locator, Page, test } from "@playwright/test";
import { PlayerPage, skipFingerDragInWebKit } from "./playerPage";

// [Test Case ID 747] Comprehension Buttons Navigate Page: a reader who
// clicks or taps an answer of a comprehension quiz (SimpleCheckboxQuiz) and
// moves the mouse or finger a little while doing it must get the answer, with
// its sound, and must not turn the page. Swiper takes mouse drags as swipes
// (simulateTouch), and turns the page on any short, quick drag, so without the
// quiz's capture listeners (SimpleCheckboxQuiz.handleInputMouseEvent,
// BL-13999) such a click often turned the page.
//
// The fixture is the Bloom5.4-activities book, whose page index 3 is a
// comprehension quiz with two answers: the first one is the correct one.

const kActivitiesBook =
    "/testBooks/Bloom5.4-activities/Bloom5.4-activities.htm";
const kQuizPageIndex = "3";

type PlayedSounds = { played: string[] };

// Records the source of every sound that starts playing.
async function recordPlayedSounds(page: Page): Promise<void> {
    await page.addInitScript(() => {
        const w = window as unknown as PlayedSounds;
        w.played = [];
        const realPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
            w.played.push(this.currentSrc || this.src);
            return realPlay.call(this);
        };
    });
}

async function clearPlayedSounds(page: Page): Promise<void> {
    await page.evaluate(() => {
        (window as unknown as PlayedSounds).played = [];
    });
}

async function playedSounds(page: Page): Promise<string[]> {
    return page.evaluate(() => (window as unknown as PlayedSounds).played);
}

function swiperWrapperTransform(page: Page): Promise<string> {
    return page.evaluate(
        () =>
            (document.querySelector(".swiper-wrapper") as HTMLElement).style
                .transform,
    );
}

function answers(player: PlayerPage): Locator {
    return player
        .activePage()
        .locator(".checkbox-and-textbox-choice:not(.empty)");
}

async function openQuiz(player: PlayerPage): Promise<string> {
    await player.gotoBook(kActivitiesBook, { "start-page": kQuizPageIndex });
    await expect(
        player.activePage(),
        "test setup: the book should open on its comprehension quiz",
    ).toHaveClass(/simple-comprehension-quiz/);
    await expect(answers(player)).toHaveCount(2);
    const pageId = await player.activePage().getAttribute("id");
    if (!pageId) throw new Error("test setup: the quiz page has no id");
    return pageId;
}

// Checks that the quiz is still the page showing, and that the page has not
// moved, during a wait long enough for a page turn to happen.
async function expectQuizStillShowing(
    page: Page,
    player: PlayerPage,
    quizPageId: string,
    restingTransform: string,
    what: string,
): Promise<void> {
    await page.waitForTimeout(1000);
    await expect(
        player.activePage(),
        `${what} should not turn the page`,
    ).toHaveAttribute("id", quizPageId);
    expect(
        await swiperWrapperTransform(page),
        `${what} should leave the page where it was`,
    ).toBe(restingTransform);
}

// Where to press on an answer, and where to let go: inside the answer, so that
// the browser still takes it as a click, while the mouse or finger wanders
// sideways as far as the answer allows.
async function wobblePath(
    answer: Locator,
    direction: "left" | "right",
): Promise<{ startX: number; endX: number; y: number }> {
    const box = await answer.boundingBox();
    if (!box) throw new Error("the answer is not showing");
    const y = box.y + box.height / 2;
    const margin = 4;
    const left = box.x + margin;
    const right = box.x + box.width - margin;
    return direction === "left"
        ? { startX: right, endX: left, y }
        : { startX: left, endX: right, y };
}

async function clickWhileMovingMouse(
    page: Page,
    answer: Locator,
    direction: "left" | "right",
): Promise<void> {
    const { startX, endX, y } = await wobblePath(answer, direction);
    await page.mouse.move(startX, y);
    await page.mouse.down();
    // A quick move, as a hand makes: Swiper turns the page on any drag that
    // ends within 300ms, however short.
    await page.mouse.move(endX, y + 2, { steps: 5 });
    await page.mouse.up();
}

// Puts one finger down on the answer, moves it sideways by `distance` pixels
// in three quick steps, and lifts it. Playwright's touchscreen can only tap,
// so this sends the touch events through the Chrome DevTools Protocol.
async function moveFingerOnAnswer(
    page: Page,
    answer: Locator,
    direction: "left" | "right",
    distance: number,
): Promise<void> {
    skipFingerDragInWebKit(page);
    const { startX, y } = await wobblePath(answer, direction);
    const step = ((direction === "left" ? -1 : 1) * distance) / 3;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: startX, y }],
    });
    for (let i = 1; i <= 3; i++) {
        await cdp.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{ x: startX + i * step, y: y + 1 }],
        });
    }
    await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
    });
    await cdp.detach();
}

// A finger that moves more than a few pixels is a swipe, not a tap, to the
// browser, so a tap that wobbles moves a few pixels only.
async function tapWhileMovingFinger(
    page: Page,
    answer: Locator,
    direction: "left" | "right",
): Promise<void> {
    await moveFingerOnAnswer(page, answer, direction, 6);
}

for (const input of ["mouse", "touch"] as const) {
    test.describe(`with a ${input}`, { tag: "@webkit" }, () => {
        test.use({ hasTouch: input === "touch" });

        test(`[Test Case ID 747] choosing a quiz answer while moving the ${input} plays its sound and does not turn the page`, async ({
            page,
        }) => {
            await recordPlayedSounds(page);
            const player = new PlayerPage(page);
            const quizPageId = await openQuiz(player);
            const restingTransform = await swiperWrapperTransform(page);
            const [correctAnswer, wrongAnswer] = [
                answers(player).nth(0),
                answers(player).nth(1),
            ];
            await expect(correctAnswer).toHaveClass(/correct-answer/);
            await expect(wrongAnswer).not.toHaveClass(/correct-answer/);

            const choose =
                input === "mouse"
                    ? clickWhileMovingMouse
                    : tapWhileMovingFinger;

            // The wrong answer, moving toward the next page.
            await clearPlayedSounds(page);
            await choose(page, wrongAnswer, "left");
            await expect(wrongAnswer).toHaveClass(/wasSelectedAtOnePoint/);
            await expect(wrongAnswer.locator("input")).not.toBeChecked();
            await expectQuizStillShowing(
                page,
                player,
                quizPageId,
                restingTransform,
                `Choosing an answer while moving the ${input} toward the next page`,
            );
            expect(
                await playedSounds(page),
                "the wrong answer should play the wrong sound once",
            ).toEqual([expect.stringMatching(/wrong/i)]);

            // The correct answer, moving toward the previous page.
            await clearPlayedSounds(page);
            await choose(page, correctAnswer, "right");
            await expect(correctAnswer).toHaveClass(/wasSelectedAtOnePoint/);
            await expect(correctAnswer.locator("input")).toBeChecked();
            await expectQuizStillShowing(
                page,
                player,
                quizPageId,
                restingTransform,
                `Choosing an answer while moving the ${input} toward the previous page`,
            );
            expect(
                await playedSounds(page),
                "the correct answer should play the correct sound once",
            ).toEqual([expect.stringMatching(/right|correct/i)]);
        });
    });
}

// A finger that slides a little further on an answer is no tap to the browser,
// so it chooses nothing; and since it starts on an answer, it must not turn the
// page either, although Swiper turns the page on any short, quick slide.
// (activities.spec.ts checks a long swipe that starts on an answer.)
test.describe("on a touch screen", { tag: "@webkit" }, () => {
    test.use({ hasTouch: true });

    test("[Test Case ID 747] a short quick slide of a finger on a quiz answer does not turn the page", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        const quizPageId = await openQuiz(player);
        const restingTransform = await swiperWrapperTransform(page);

        for (const direction of ["left", "right"] as const) {
            await moveFingerOnAnswer(
                page,
                answers(player).first(),
                direction,
                24,
            );
            await expectQuizStillShowing(
                page,
                player,
                quizPageId,
                restingTransform,
                `A short slide to the ${direction} on an answer`,
            );
        }
    });
});
