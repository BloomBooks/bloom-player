import { expect, Locator, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// Interactive activity pages, using the checked-in Bloom5.4-activities book.
// Page index 1 is a simple-dom-choice quiz: clicking an answer gives visual
// feedback (and plays the right/wrong sound).
const kActivitiesBook =
    "/testBooks/Bloom5.4-activities/Bloom5.4-activities.htm";

/** The correct answer's button on the page the player is showing. */
function correctAnswer(player: PlayerPage) {
    return player
        .activePage()
        .locator('button.player-button[data-activityrole="correct-answer"]');
}

test("clicking the correct quiz answer marks it correct", async ({ page }) => {
    const player = new PlayerPage(page);
    await player.gotoBook(kActivitiesBook, { "start-page": "1" });
    await player.shouldShowAPage();

    const correctButton = correctAnswer(player);
    await expect(correctButton).toBeVisible();
    await correctButton.click();
    await expect(correctButton).toHaveClass(/chosen-correct/);
});

test("clicking a wrong quiz answer marks it wrong", async ({ page }) => {
    const player = new PlayerPage(page);
    await player.gotoBook(kActivitiesBook, { "start-page": "1" });
    await player.shouldShowAPage();

    const wrongButton = player
        .activePage()
        .locator('button.player-button[data-activityrole="wrong-answer"]')
        .first();
    await wrongButton.click();
    await expect(wrongButton).toHaveClass(/chosen-wrong/);
});

// Page index 3 is a simple comprehension quiz (SimpleCheckboxQuiz). Each time
// the player shows a page it starts the page's activity again, so the quiz's
// listeners from the earlier showing must be gone by then, or one click plays
// the answer's sound once per showing (BL-17217).
test("a checkbox quiz shown again plays an answer's sound once per click", async ({
    page,
}) => {
    await page.addInitScript(() => {
        const w = window as unknown as { playCount: number };
        w.playCount = 0;
        const realPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
            w.playCount++;
            return realPlay.call(this);
        };
    });
    const player = new PlayerPage(page);
    const firstChoice = await openQuizShownThreeTimes(player);

    await page.evaluate(() => {
        (window as unknown as { playCount: number }).playCount = 0;
    });
    await firstChoice.click();
    // Give any extra plays time to happen before counting.
    await page.waitForTimeout(500);
    const playCount = await page.evaluate(
        () => (window as unknown as { playCount: number }).playCount,
    );
    expect(playCount).toBe(1);
});

// The quiz stops touches that start on an answer from reaching Swiper, so that
// tapping an answer can't turn the page; a swipe anywhere else must still turn it.
test.describe("on a touch screen", () => {
    test.use({ hasTouch: true });

    test("a checkbox quiz shown again turns the page on a swipe, except one that starts on an answer", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        const question = player
            .activePage()
            .locator(".QuizQuestion-style:visible")
            .first();
        // The player hides its page-turn buttons on a touch screen. The middle of
        // the quiz page is an answer, so the swipe away starts on the question.
        const firstChoice = await openQuizShownThreeTimes(
            player,
            () => swipeFrom(page, question, "left"),
            () => swipeFrom(page, player.activePage(), "right"),
        );

        await swipeFrom(page, firstChoice, "left");
        // Give a page turn time to happen before checking that none did.
        await page.waitForTimeout(1000);
        await expect(
            firstChoice,
            "A swipe that starts on an answer should leave the quiz showing",
        ).toBeVisible();

        await swipeFrom(page, question, "left");
        await expect(
            firstChoice,
            "A swipe that starts on the question should turn the page",
        ).toHaveCount(0);

        const pageAfterQuiz = page.locator(
            ".swiper-slide-active .bloom-page.titlePage",
        );
        await expect(pageAfterQuiz).toHaveCount(1);
        await player.waitForPlayerToSettle();
        await swipeFrom(page, player.activePage(), "left");
        await expect(
            pageAfterQuiz,
            "A swipe on the page after the quiz should turn the page",
        ).toHaveCount(0);
    });
});

/**
 * Opens the activities book on its checkbox quiz, then turns away from the quiz
 * and back twice, so the player has shown it three times. Returns the quiz's
 * first answer. By default it turns pages with the player's arrow buttons.
 */
async function openQuizShownThreeTimes(
    player: PlayerPage,
    turnToNextPage = () => player.goToNextPage(),
    turnToPreviousPage = () => player.goToPreviousPage(),
): Promise<Locator> {
    await player.gotoBook(kActivitiesBook, { "start-page": "3" });
    const firstChoice = player
        .activePage()
        .locator(".checkbox-and-textbox-choice")
        .first();
    await expect(
        firstChoice,
        "test setup: should open on the quiz",
    ).toBeVisible();
    for (let i = 0; i < 2; i++) {
        await player.waitForPlayerToSettle();
        await turnToNextPage();
        await expect(firstChoice).toHaveCount(0);
        await player.waitForPlayerToSettle();
        await turnToPreviousPage();
        await expect(firstChoice).toBeVisible();
    }
    await player.waitForPlayerToSettle();
    return firstChoice;
}

/**
 * Flicks one finger 240 pixels to the left or right, starting at the middle of
 * the element. Playwright's touchscreen can only tap, so this sends the touch
 * events through the Chrome DevTools Protocol. The flick must take less than
 * Swiper's longSwipesMs (300ms): Swiper turns the page on a short swipe of any
 * length, but cancels a longer one that covers less than half the page.
 */
async function swipeFrom(
    page: Page,
    element: Locator,
    direction: "left" | "right",
): Promise<void> {
    const box = await element.boundingBox();
    if (!box) throw new Error("swipeFrom: the element is not showing");
    const stepX = direction === "left" ? -40 : 40;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    const touch = (
        type: "touchStart" | "touchMove" | "touchEnd",
        touchPoints: { x: number; y: number }[],
    ) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
    // Swiper takes a drag this short as a swipe only when it lasts under 300ms (longSwipesMs), so
    // send the whole swipe at once: waiting for each event takes longer than that on a busy machine.
    const events = [touch("touchStart", [{ x, y }])];
    for (let step = 1; step <= 6; step++) {
        events.push(touch("touchMove", [{ x: x + step * stepX, y }]));
    }
    events.push(touch("touchEnd", []));
    await Promise.all(events);
    await cdp.detach();
}

// Whatever page shows when the player's 500ms startup window ends must get its
// activity started, even when the reader turned the page during the window
// (BL-17177). Each test holds the player's clock still so that its page turn
// is certain to land inside the window, then lets the window end.

test("a quiz turned to during the player's startup window answers clicks", async ({
    page,
}) => {
    const player = new PlayerPage(page);
    await player.openBookWithClockHeld(kActivitiesBook);
    await expect(
        player.activePage(),
        "test setup: the book should open on its cover",
    ).toHaveClass(/\bcover\b/);

    await player.nextButton().click();
    const correctButton = correctAnswer(player);
    await expect(
        correctButton,
        "test setup: Next should turn to the quiz while the clock is held",
    ).toBeVisible();

    await player.endStartupWindow();
    await expect(
        correctButton,
        "The quiz the reader turned to should still be showing once the startup window ends",
    ).toBeVisible();
    await correctButton.click();
    await expect(correctButton).toHaveClass(/chosen-correct/);
});

// When the url names a start page, the player holds swiper on it during the
// window, so a turn away from it does not stick, and the start page is the one
// whose activity starts.
test("a start-page quiz turned away from during the startup window comes back and answers clicks", async ({
    page,
}) => {
    const player = new PlayerPage(page);
    await player.openBookWithClockHeld(kActivitiesBook, { "start-page": "1" });
    const correctButton = correctAnswer(player);
    await expect(
        correctButton,
        "test setup: the book should open on the quiz",
    ).toBeVisible();

    await player.prevButton().click();
    await expect(
        player.activePage(),
        "test setup: Previous should turn to the cover while the clock is held",
    ).toHaveClass(/\bcover\b/);

    await player.endStartupWindow();
    await expect(
        correctButton,
        "The named start page, the quiz, should be showing once the startup window ends",
    ).toBeVisible();
    await correctButton.click();
    await expect(correctButton).toHaveClass(/chosen-correct/);
});

// sample-canvas-activity's snake page names an activity ("snake") that isn't
// built in, so the player loads snake.js from the book's own folder and runs it.
test("an activity script from the book's folder loads and runs", async ({
    page,
}) => {
    const pageErrors: Error[] = [];
    page.on("pageerror", (error) => pageErrors.push(error));
    const scriptResponse = page.waitForResponse((response) =>
        response.url().endsWith("/testBooks/sample-canvas-activity/snake.js"),
    );

    const player = new PlayerPage(page);
    await player.gotoBook("/testBooks/sample-canvas-activity/index.htm");
    expect((await scriptResponse).status()).toBe(200);

    // Page there (rather than starting on it) so the script has loaded first.
    await player.goToNextPage();
    await player.goToNextPage();
    const snakePage = player.activePage();
    await expect(snakePage).toHaveAttribute("data-activity", "snake");

    // The game draws the snake and the apple on the page's canvas.
    await expect
        .poll(() =>
            snakePage.locator("canvas").evaluate((canvas: HTMLCanvasElement) =>
                canvas
                    .getContext("2d")!
                    .getImageData(0, 0, canvas.width, canvas.height)
                    .data.some((value, i) => i % 4 === 3 && value !== 0),
            ),
        )
        .toBe(true);
    expect(pageErrors).toEqual([]);
});

// A book-folder activity script can finish loading after the player has built
// the book's pages, so the activity must not depend on initializePageHtml having
// run. test-widget-message-activity's pages carry the activity's own Forward and
// Back buttons; the script is held back until the book is showing, to force the
// slow case.
test("an activity script that loads after the book is built still works", async ({
    page,
}) => {
    const pageErrors: Error[] = [];
    page.on("pageerror", (error) => pageErrors.push(error));
    let releaseScript = () => {};
    const scriptReleased = new Promise<void>((r) => (releaseScript = r));
    await page.route("**/bl-9871-test-activity.js", async (route) => {
        await scriptReleased;
        await route.continue();
    });

    const player = new PlayerPage(page);
    await player.gotoBook("/testBooks/test-widget-message-activity/index.htm");
    const scriptLoaded = page.waitForResponse("**/bl-9871-test-activity.js");
    releaseScript();
    await scriptLoaded;
    await player.nextButton().click();
    await expect(player.activePage()).toHaveAttribute("data-page-number", "1");

    const forward = player
        .activePage()
        .getByRole("button", { name: "Forward" });
    await expect(forward).toHaveCount(1); // not missing, and not added twice
    await forward.click();
    await expect(player.activePage()).toHaveAttribute("data-page-number", "2");
    expect(pageErrors).toEqual([]);
});
