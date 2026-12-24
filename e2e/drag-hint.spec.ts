import { expect, test } from "@playwright/test";
import { kDragImagesPageId, openDragImagesPageWithSettings } from "./gameBook";

// The hand that shows, on the first drag page of a book, that the pieces can be dragged
// (src/shared/dragHint.ts). The unit tests cover when it comes and goes; these need a real browser.

test("the hint lies over a piece, moves, and lets the player drag that piece through it", async ({
    page,
}) => {
    const player = await openDragImagesPageWithSettings(page, undefined);
    const hint = player.activePage().locator(".game-drag-hint");
    await expect(hint).toBeVisible();

    const placeOf = () => hint.boundingBox();
    const before = await placeOf();
    await expect.poll(placeOf).not.toEqual(before);

    // The hint's own place on the page is that of the piece.
    const piece = page.locator(
        `[id="${kDragImagesPageId}"] [data-draggable-id]`,
    );
    const leftOfHint = await hint.evaluate(
        (e) => (e as HTMLElement).offsetLeft,
    );
    const hinted = await piece.evaluateAll(
        (pieces, left) =>
            pieces.findIndex((p) => (p as HTMLElement).offsetLeft === left),
        leftOfHint,
    );
    const { x, y, width, height } = (await piece.nth(hinted).boundingBox())!;
    const middle = { x: x + width / 2, y: y + height / 2 };
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.down();
    await expect(hint).toHaveCount(0);
    await page.mouse.move(middle.x + 30, middle.y - 30, { steps: 5 });
    await expect
        .poll(async () => (await piece.nth(hinted).boundingBox())!.x)
        .toBeGreaterThan(x + 10);
    await page.mouse.up();
});
