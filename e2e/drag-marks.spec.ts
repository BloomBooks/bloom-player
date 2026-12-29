import { expect, Locator, Page, test } from "@playwright/test";
import {
    buttonsOfShownPage,
    openDragImagesPage,
    pressButton,
} from "./gameBook";

// The marks on drag targets and pieces whose effect depends on layout: a target that holds several
// pieces (data-target-holds) puts each in a place of its own, and a piece marked
// data-drop-anywhere stays where it is let go. The unit tests check the arithmetic; this checks it
// in a real page of the "drag and drop games" book, scaled to the window, with its own stylesheets.
//
// The page has three pieces, each with a target below it. The tests serve it changed: the first
// piece's target (b12rlzh) holds any number and is tall enough for two pieces, one under the other;
// the second piece is made a piece of that target too, and as tall as the first; the third piece
// stays where it is dropped.

const kHoldingTargetChanges: [string, string][] = [
    [
        `data-target-of="b12rlzh" tabindex="0" style="left: 143.994px; top: 242px; width: 61px; height: 59px;"`,
        `data-target-of="b12rlzh" data-target-holds="any" tabindex="0" style="left: 143.994px; top: 242px; width: 61px; height: 125px;"`,
    ],
    [
        "top: 111.016px; width: 61px; height: 42px;",
        "top: 111.016px; width: 61px; height: 59px;",
    ],
    [`data-draggable-id="muozas1"`, `data-draggable-id="b12rlzh"`],
    [
        `data-draggable-id="lkbg233"`,
        `data-drop-anywhere="" data-draggable-id="lkbg233"`,
    ],
];

// The pieces of the shown page, in the order the page has them.
const piecesOfShownPage = (page: Page) =>
    page.locator(".swiper-slide-active .bloom-page [data-draggable-id]");

// Where the drag code put the element, in the page's own pixels (its inline left and top).
const placeOf = (elt: Locator) =>
    elt.evaluate((e: HTMLElement) => [
        parseFloat(e.style.left),
        parseFloat(e.style.top),
    ]);

async function dragTo(page: Page, elt: Locator, to: { x: number; y: number }) {
    const box = (await elt.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
}

async function middleOf(elt: Locator) {
    const box = (await elt.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("a target that holds several pieces puts each piece dropped on it in its next free place", async ({
    page,
}) => {
    const player = await openDragImagesPage(page, kHoldingTargetChanges);
    await player.waitForPlayerToSettle();
    const pieces = piecesOfShownPage(page);
    const holder = player.activePage().locator('[data-target-of="b12rlzh"]');
    const target = await middleOf(holder);

    await dragTo(page, pieces.nth(0), target);
    await dragTo(page, pieces.nth(1), target);

    const [firstX, firstY] = await placeOf(pieces.nth(0));
    const [secondX, secondY] = await placeOf(pieces.nth(1));
    expect(firstX).toBeCloseTo(143.994, 1);
    expect(firstY).toBeCloseTo(242, 1);
    expect(secondX).toBeCloseTo(143.994, 1);
    expect(secondY).toBeCloseTo(301, 1);
});

test("a piece that may be dropped anywhere stays where it is let go, and Try Again puts it back", async ({
    page,
}) => {
    const player = await openDragImagesPage(page, kHoldingTargetChanges);
    await player.waitForPlayerToSettle();
    const leaf = piecesOfShownPage(page).nth(2);
    const [startX, startY] = await placeOf(leaf);
    const middle = await middleOf(leaf);

    // Up, away from every target.
    await dragTo(page, leaf, { x: middle.x, y: middle.y - 40 });

    const [droppedX, droppedY] = await placeOf(leaf);
    expect(droppedX).toBeCloseTo(startX, 0);
    expect(droppedY).toBeLessThan(startY - 10);

    const buttons = buttonsOfShownPage(page);
    await pressButton(buttons.check);
    await pressButton(buttons.tryAgain);
    const [backX, backY] = await placeOf(leaf);
    expect(backX).toBeCloseTo(startX, 1);
    expect(backY).toBeCloseTo(startY, 1);
});
