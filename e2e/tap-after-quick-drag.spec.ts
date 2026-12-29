import { expect, Locator, Page, test } from "@playwright/test";
import {
    buttonsOfShownPage,
    serveBookWithChanges,
    giveWrongAnswer,
    kDragLettersPageId,
    openDragImagesPageWithSettings,
} from "./gameBook";
import { boxOf, openGamePage } from "./games/games";

// A finger that drags something on a game page and lifts while it is still moving must not cost the
// reader the next tap. Chrome takes such a lift as a flick, and a tap that follows a flick only stops
// its scrolling: the page gets no click. src/shared/flickPrevention.ts keeps such a drag from being
// a flick, for the game's own pieces and for whatever a game's script lets the reader drag.
//
// Chrome decides this from real touch input, so these tests send touches through the Chrome
// DevTools Protocol. Events made by a page's own script never start a flick. Every drag here is
// steeper than 45 degrees: Swiper prevents the touch moves of a flatter one, which hides the fault.

test.use({ hasTouch: true });

type Point = { x: number; y: number };

async function middleOf(elt: Locator): Promise<Point> {
    const box = await boxOf(elt);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// Drags from the middle of the element to the point with one finger that is still moving when it
// lifts, and at once taps the other element, if one is given.
async function dragQuicklyThenTap(
    page: Page,
    piece: Locator,
    to: Point,
    toTap?: Locator,
): Promise<void> {
    const from = await middleOf(piece);
    const tapAt = toTap && (await middleOf(toTap));
    expect(
        Math.abs(to.y - from.y),
        "test setup: the drag should be steep",
    ).toBeGreaterThan(Math.abs(to.x - from.x));

    const cdp = await page.context().newCDPSession(page);
    // Each event carries its own time, 16ms after the one before, so that the finger's speed does
    // not depend on how busy the machine is.
    let timestamp = Date.now() / 1000;
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: Point) =>
        cdp.send("Input.dispatchTouchEvent", {
            type,
            touchPoints: at ? [at] : [],
            timestamp: (timestamp += 0.016),
        });
    const kSteps = 8;
    await touch("touchStart", from);
    for (let step = 1; step <= kSteps; step++) {
        await touch("touchMove", {
            x: from.x + ((to.x - from.x) * step) / kSteps,
            y: from.y + ((to.y - from.y) * step) / kSteps,
        });
    }
    await touch("touchEnd");

    if (tapAt) {
        await touch("touchStart", tapAt);
        await touch("touchEnd");
    }
    await cdp.detach();
}

// Notes every click that the page gets from here on. Returns a function that gives, for each, the
// classes of the game button it was on, or the id of the piece, or "other".
async function recordClicks(page: Page): Promise<() => Promise<string[]>> {
    const clicks = await page.evaluateHandle(() => {
        const found: string[] = [];
        document.addEventListener(
            "click",
            (e) => {
                const target = e.target as HTMLElement;
                found.push(
                    target.closest(".game-button")?.className ??
                        target
                            .closest("[data-draggable-id]")
                            ?.getAttribute("data-draggable-id") ??
                        "other",
                );
            },
            { capture: true },
        );
        return found;
    });
    return () => clicks.jsonValue();
}

type ButtonName = keyof ReturnType<typeof buttonsOfShownPage>;
const kOneTry = {
    allowTriesPerTask: 1,
    goToPageWhenFinished: kDragLettersPageId,
};
// Each button of a game, and what makes the page show it: whether a wrong answer has been checked,
// and the page settings.
const kButtons: { name: ButtonName; checked: boolean; settings?: object }[] = [
    { name: "check", checked: false },
    { name: "tryAgain", checked: true },
    { name: "showAnswer", checked: true },
    { name: "next", checked: true, settings: kOneTry },
    { name: "playAgain", checked: true, settings: kOneTry },
];

for (const { name, checked, settings } of kButtons) {
    test(`a tap on ${name} right after a quick drag presses it`, async ({
        page,
    }) => {
        const player = await openDragImagesPageWithSettings(page, settings);
        const buttons = buttonsOfShownPage(page);
        if (checked) await giveWrongAnswer(page);
        await expect(buttons[name]).toBeVisible();
        // Buttons that have just come do nothing for a moment (src/shared/doubleTap.ts). A reader is slower than
        // that, and this test may not be.
        await expect(buttons[name]).not.toHaveAttribute("data-waits");
        const piece = player.activePage().locator("[data-draggable-id]").last();
        const id = await piece.getAttribute("data-draggable-id");
        const target = player.activePage().locator(`[data-target-of="${id}"]`);
        const clicks = await recordClicks(page);

        await dragQuicklyThenTap(
            page,
            piece,
            await middleOf(target),
            buttons[name],
        );

        // Each button leaves the screen when it is pressed.
        await expect(buttons[name]).toBeHidden();
        expect(
            await clicks(),
            "the tap should be the only click: a drag is not one",
        ).toHaveLength(1);
    });
}

test("a tap on another piece right after a quick drag plays that piece's sound", async ({
    page,
}) => {
    const gamePage = await openGamePage(
        page,
        "/testBooks/Bloom 6.6 Games/Bloom 6.6 Games.htm",
        "6b1e8f0a-0006-4c1e-9a6e-000000000006",
    );
    const circle = gamePage.item("circle");
    const circleId = await circle.getAttribute("data-draggable-id");
    const clicks = await recordClicks(page);

    await dragQuicklyThenTap(
        page,
        gamePage.item("triangle"),
        await middleOf(await gamePage.targetOf("triangle")),
        circle,
    );

    // The click is what plays a data-sound.
    await expect.poll(clicks).toEqual([circleId]);
    await gamePage.expectItemOn(
        "triangle",
        await gamePage.targetOf("triangle"),
    );
});

test("on the Ethiopian Money Game, a tap on Check right after a note is quickly dragged to the table is judged", async ({
    page,
}) => {
    const gamePage = await openGamePage(
        page,
        "/testBooks/Ethiopian Money Game/Ethiopian Money Game.htm",
        "c7d6f608-bdca-42b5-946f-6c66787cb5d1",
    );
    const { check } = buttonsOfShownPage(page);
    const notes = gamePage.element().locator("[data-draggable-id]");
    // Check needs something on the table before it can be pressed, which the drag gives it.
    await expect(check).toBeDisabled();
    const note = notes.first();
    const table = gamePage.element().locator("[data-target-holds]");
    // The part of the table that is right above the note.
    const above = { x: (await middleOf(note)).x, y: (await middleOf(table)).y };

    await dragQuicklyThenTap(page, note, above, check);

    await expect(check).toBeHidden();
});

const kGames2027Book =
    "/testBooks/Bloom games-2027 Games/Bloom games-2027 Games.htm";
const kFillTheBowlPageId = "7c2e9b1d-0009-4d2a-8b7f-000000000009";

// The bowl is far to the side of the heap, so a drag into it is too flat to be a flick. These drags go
// straight up from where the bean is, and the script puts the bean back on the heap.
for (const from of ["heap", "bowl"] as const) {
    test(`a tap on Check right after a quick drag of a bean from the ${from}, which a game script moves, presses it`, async ({
        page,
    }) => {
        const gamePage = await openGamePage(
            page,
            kGames2027Book,
            kFillTheBowlPageId,
        );
        const { check } = buttonsOfShownPage(page);
        const heap = gamePage.pictures("bean");
        const inBowl = gamePage.element().locator("[data-in-bowl]");
        // With a bean left in the bowl, Check can be pressed.
        for (const count of [1, 2]) {
            await gamePage.dragOnto(
                heap.nth(count - 1),
                gamePage.pictures("bowl"),
            );
            await expect(inBowl).toHaveCount(count);
        }
        const bean = from === "heap" ? heap.nth(2) : inBowl.first();
        // The bean slides to its place in the bowl.
        await bean.evaluate((e) =>
            Promise.all(e.getAnimations().map((a) => a.finished)),
        );
        const { x, y } = await middleOf(bean);

        await dragQuicklyThenTap(page, bean, { x, y: y - 200 }, check);

        await expect(check).toBeHidden();
        await expect(inBowl).toHaveCount(from === "heap" ? 2 : 1);
    });
}

// An element that a script takes off the page as the finger lands on it, as a script does that
// puts something else in its place to be dragged.
test("a tap on Check right after a quick drag that began on an element no longer on the page presses it", async ({
    page,
}) => {
    const player = await openDragImagesPageWithSettings(page, undefined);
    const { check } = buttonsOfShownPage(page);
    await player.activePage().evaluate((gamePage) => {
        const handle = document.createElement("div");
        handle.className = "test-handle";
        handle.style.cssText =
            "position:absolute;left:10px;top:200px;width:60px;height:60px;z-index:99999;touch-action:none";
        handle.addEventListener("touchstart", () => handle.remove());
        gamePage.appendChild(handle);
    });
    const handle = page.locator(".test-handle");
    const start = await middleOf(handle);

    await dragQuicklyThenTap(
        page,
        handle,
        { x: start.x, y: start.y - 100 },
        check,
    );

    await expect(handle).toHaveCount(0);
    await expect(check).toBeHidden();
});

test("a finger still scrolls a text box that is too full, and a box that the browser scrolls", async ({
    page,
}) => {
    // A choice of the first Multiple Choice page.
    const text = "<p>circle</p>";
    await serveBookWithChanges(page, kGames2027Book, [
        [text, text + "<p>One of many more lines.</p>".repeat(60)],
    ]);
    const gamePage = await openGamePage(
        page,
        kGames2027Book,
        "7c2e9b1d-0001-4d2a-8b7f-000000000001",
    );
    await gamePage.element().evaluate((shownPage) => {
        const box = document.createElement("div");
        box.className = "test-scroller";
        box.style.cssText =
            "position:absolute;left:10px;top:200px;width:80px;height:150px;overflow:auto;z-index:99999;background:white";
        box.innerHTML = "<p>line</p>".repeat(60);
        shownPage.appendChild(box);
    });
    const fullTextBox = gamePage
        .element()
        .locator(".bloom-editable.bloom-visibility-code-on")
        .filter({ hasText: "One of many" });

    // NiceScroll scrolls this one, and gives it the touch-action that a dragged element has.
    await expect(fullTextBox).toHaveCSS("touch-action", "none");

    for (const box of [fullTextBox, page.locator(".test-scroller")]) {
        const { x, y } = await middleOf(box);

        // Far, because Chrome scrolls less than the finger moves: it takes the first part of the drag to find out
        // that this is one, and leaves moves out when the machine is busy.
        await dragQuicklyThenTap(page, box, { x, y: y - 160 });

        await expect
            .poll(() => box.evaluate((e) => e.scrollTop), {
                message: `${box} should scroll`,
            })
            .toBeGreaterThan(20);
    }
});
