import { expect, Locator, Page, test } from "@playwright/test";
import {
    buttonsOfShownPage,
    giveWrongAnswer,
    kDragLettersPageId,
    openDragImagesPageWithSettings,
} from "./gameBook";
import { boxOf, openGamePage } from "./games/games";

// A finger that drags a piece and lifts while it is still moving must not cost the reader the next
// tap. Chrome takes such a lift as a flick, and a tap that follows a flick only stops its
// scrolling: the page gets no click. preventFlick in dragActivityRuntime.ts keeps the drag of a
// piece from being a flick.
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

// Drags the piece to the point with one finger that is still moving when it lifts, and at once
// taps the other element.
async function dragQuicklyThenTap(
    page: Page,
    piece: Locator,
    to: Point,
    toTap: Locator,
): Promise<void> {
    const from = await middleOf(piece);
    const tapAt = await middleOf(toTap);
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

    await touch("touchStart", tapAt);
    await touch("touchEnd");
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
// Each button of a game, and what makes the page show it: whether a wrong answer has been checked, and the
// page's settings.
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
