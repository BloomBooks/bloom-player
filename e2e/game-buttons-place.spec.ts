import { expect, Locator, Page, test } from "@playwright/test";
import { Box, boxOf, openGamePage } from "./games/games";
import {
    buttonsOfShownPage,
    dragPieceToTarget,
    giveWrongAnswer,
    kDragImagesPageId,
    openDragImagesPage,
    serveBookWithChanges,
    pressButton,
} from "./gameBook";

// A game page whose author has moved its row of buttons (src/shared/gameButtonsPlace.ts).

const open = (page: Page, attributes: string) =>
    openDragImagesPage(page, [
        [
            `id="${kDragImagesPageId}"`,
            `id="${kDragImagesPageId}" ${attributes}`,
        ],
    ]);
const pageBox = (page: Page) =>
    boxOf(page.locator(".swiper-slide-active .bloom-page .marginBox"));
const row = (page: Page) =>
    page.locator(".swiper-slide-active .game-finished-buttons");

// How far the box is from the sides of the page, in hundredths of the page.
async function insets(page: Page, elt: Locator | Box) {
    const around = await pageBox(page);
    const box = "x" in elt ? elt : await boxOf(elt);
    return {
        left: ((box.x - around.x) / around.width) * 100,
        right:
            ((around.x + around.width - box.x - box.width) / around.width) *
            100,
        top: ((box.y - around.y) / around.height) * 100,
        bottom:
            ((around.y + around.height - box.y - box.height) / around.height) *
            100,
    };
}
// Longer words, as another language has them.
const makeWordsLonger = (page: Page) =>
    row(page).evaluate((elt) =>
        elt
            .querySelectorAll("button")
            .forEach((button) => button.append(" und noch ein paar Worte")),
    );

test("Check, and then Try Again and Show Answer, stand where the author put them, and work there", async ({
    page,
}) => {
    await open(page, 'data-game-buttons="left 5% top 20%"');
    const { check, tryAgain, showAnswer } = buttonsOfShownPage(page);
    const at = await insets(page, check);
    expect(at.left).toBeCloseTo(5, 0);
    expect(at.top).toBeCloseTo(20, 0);
    await giveWrongAnswer(page);
    expect((await insets(page, tryAgain)).left).toBeCloseTo(5, 0);
    const [first, second] = [await boxOf(tryAgain), await boxOf(showAnswer)];
    expect(second.x).toBeGreaterThan(first.x + first.width);
    expect(second.y).toBeCloseTo(first.y, 0);
    await pressButton(tryAgain);
    await expect(check).toBeVisible();
});

for (const [side, along] of [
    ["left", 5],
    ["center", 50],
    ["right", 5],
] as const) {
    test(`Next and Play again with long words grow on the page from the ${side}`, async ({
        page,
    }) => {
        await open(
            page,
            `data-game-buttons="${side} ${along}% bottom 20%" data-game-settings='{"allowTriesPerTask":1}'`,
        );
        await giveWrongAnswer(page);
        const { next, tryAgain } = buttonsOfShownPage(page);
        await expect(next).toBeVisible();
        await expect(tryAgain).toBeHidden();
        const isWhereItShouldBe = async () => {
            const { left, right, bottom } = await insets(page, row(page));
            if (side === "center") expect(left).toBeCloseTo(right, 0);
            else {
                expect(side === "left" ? left : right).toBeCloseTo(along, 0);
            }
            expect(bottom).toBeCloseTo(20, 0);
            return left + right;
        };
        const free = await isWhereItShouldBe();
        await makeWordsLonger(page);
        expect(await isWhereItShouldBe()).toBeLessThan(free - 10);
    });
}

test("the row has another place after a right answer when the author gave it one", async ({
    page,
}) => {
    await open(
        page,
        `data-game-buttons="left 5% bottom 5%" data-game-buttons-correct="center 50% top 40%" data-game-settings='{"allowTriesPerTask":3}'`,
    );
    const count = await page
        .locator(".swiper-slide-active [data-draggable-id]")
        .count();
    for (let i = 0; i < count; i++) await dragPieceToTarget(page, i, "right");
    await pressButton(buttonsOfShownPage(page).check);
    const { left, right, top } = await insets(page, row(page));
    expect(left).toBeCloseTo(right, 0);
    expect(top).toBeCloseTo(40, 0);
});

test("a page without Check has Next at the place", async ({ page }) => {
    await open(
        page,
        `data-game-buttons="left 5% top 5%" data-game-settings='{"showCheckButton":false,"allowTriesPerTask":1}'`,
    );
    await expect(buttonsOfShownPage(page).check).toBeHidden();
    await dragPieceToTarget(page, 0, "wrong");
    const { left, top } = await insets(page, row(page));
    expect(left).toBeCloseTo(5, 0);
    expect(top).toBeCloseTo(5, 0);
});

test("on a page that reads from right to left, Try Again is at the right of the moved row", async ({
    page,
}) => {
    const kBook = "/testBooks/Persian Game Pages/Persian Game Pages.htm";
    const kChoices = "c1dc386f-4e95-490e-b244-ce813c0d0bbf";
    await serveBookWithChanges(page, kBook, [
        [
            `id="${kChoices}"`,
            `id="${kChoices}" data-game-buttons="left 5% top 5%"`,
        ],
    ]);
    const game = await openGamePage(page, kBook, kChoices);
    await game
        .element()
        .locator(".game-choice:not(.game-choice-correct)")
        .first()
        .click();
    await game.check();
    const { tryAgain, showAnswer } = buttonsOfShownPage(page);
    expect((await insets(page, showAnswer)).left).toBeCloseTo(5, 0);
    expect((await boxOf(tryAgain)).x).toBeGreaterThan(
        (await boxOf(showAnswer)).x + 40,
    );
});

test("nothing covers the buttons: not a piece that lies there", async ({
    page,
}) => {
    await open(page, 'data-game-buttons="center 50% top 50%"');
    const { check } = buttonsOfShownPage(page);
    const at = await boxOf(check);
    const piece = page
        .locator(".swiper-slide-active [data-draggable-id]")
        .first();
    await piece.evaluate((elt, { x, y }) => {
        const box = elt.getBoundingClientRect();
        const zoom = box.width / elt.offsetWidth;
        elt.style.left = `${elt.offsetLeft + (x - box.left) / zoom}px`;
        elt.style.top = `${elt.offsetTop + (y - box.top) / zoom}px`;
    }, at);
    const covering = await check.evaluate((elt) => {
        const box = elt.getBoundingClientRect();
        return document
            .elementFromPoint(
                box.left + box.width / 2,
                box.top + box.height / 2,
            )
            ?.closest("button")?.className;
    });
    expect(covering).toContain("check-button");
});

test("a short tap shows that Check is pressed", async ({ browser }) => {
    const context = await browser.newContext({ hasTouch: true });
    const page = await context.newPage();
    await openDragImagesPage(page, []);
    const { check, tryAgain } = buttonsOfShownPage(page);
    const pressed = check.evaluate(
        (elt) =>
            new Promise<boolean>((resolve) => {
                const before = getComputedStyle(elt).backgroundColor;
                new MutationObserver(() => {
                    if (elt.hasAttribute("data-pressed"))
                        resolve(
                            getComputedStyle(elt).backgroundColor !== before,
                        );
                }).observe(elt, { attributes: true });
            }),
    );
    const { x, y, width, height } = await boxOf(check);
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    expect(await pressed).toBe(true);
    await expect(tryAgain).toBeVisible();
    await context.close();
});

// ---------- a quick second tap ----------

// With the clock of the page stopped, a second press is as quick as can be on any machine.
async function stopClock(page: Page) {
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 60000);
}

for (const [name, attributes] of [
    ["that nobody has moved", ""],
    ["that the author has moved", 'data-game-buttons="right 5% top 20%"'],
]) {
    test(`a double tap on Check presses nothing else, with buttons ${name}`, async ({
        page,
    }) => {
        await open(
            page,
            `${attributes} data-game-settings='{"allowTriesPerTask":1}'`,
        );
        await dragPieceToTarget(page, 0, "wrong");
        await stopClock(page);
        const { check, next } = buttonsOfShownPage(page);
        // What stands there after it is Next, which leaves the page.
        const { x, y, width, height } = await boxOf(check);
        await page.mouse.dblclick(x + width / 2, y + height / 2, { delay: 40 });
        await expect(next).toHaveAttribute("data-waits");
        await expect(next).toHaveCSS("opacity", "1");
        await page.clock.resume();
        await expect(next).not.toHaveAttribute("data-waits");
        const id = page.locator(
            `.swiper-slide-active [id="${kDragImagesPageId}"]`,
        );
        await expect(id).toHaveCount(1);
        await pressButton(next);
        await expect(id).toHaveCount(0);
    });
}

test("nor does a second Enter on a button that has just come", async ({
    page,
}) => {
    await open(page, 'data-game-buttons="right 5% top 20%"');
    await dragPieceToTarget(page, 0, "wrong");
    await stopClock(page);
    await pressButton(page.locator(".swiper-slide-active .check-button"));
    const { tryAgain, showAnswer, check } = buttonsOfShownPage(page);
    await expect(showAnswer).toBeVisible();
    await tryAgain.focus();
    await page.keyboard.press("Enter");
    await expect(tryAgain).toBeVisible();
    await page.clock.resume();
    await expect(tryAgain).not.toHaveAttribute("data-waits");
    await page.keyboard.press("Enter");
    await expect(check).toBeVisible();
});
