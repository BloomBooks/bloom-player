import { expect, Locator, Page, test } from "@playwright/test";
import { boxOf, GamePage, openGamePage } from "./games/games";
import { serveBookWithChanges } from "./gameBook";

// "Get attention" (src/shared/getAttention.ts), on a page of game-drawer.spec.ts's book. The unit tests cover when each way starts and stops; these need a real
// browser: that it moves, and lets the reader go on.

const kBook = "/testBooks/Game Drawers/Game Drawers.htm";
const kPieces = "d2a3e0b1-0002-4d2a-8b7f-000000000002";

// The banana of the page is the first thing in its drawer, unless it stands free.
async function open(
    page: Page,
    way: string,
    { isFree = false } = {},
): Promise<GamePage> {
    await serveBookWithChanges(page, kBook, [
        [
            'data-draggable-id="banana"',
            `data-draggable-id="banana" data-get-attention="${way}"`,
        ],
    ]);
    const game = await openGamePage(page, kBook, kPieces);
    if (isFree) {
        await banana(game).evaluate((elt) => {
            elt.removeAttribute("data-in-drawer");
            elt.style.left = "300px";
            elt.style.top = "150px";
        });
    }
    return game;
}
const banana = (game: GamePage) =>
    game.element().locator('[data-draggable-id="banana"]');
const hand = (game: GamePage) => game.element().locator(".game-hand");

// What the browser has moving on the thing.
const animationsOf = (elt: Locator) =>
    elt.evaluate((e) => e.getAnimations().length);

for (const [way, property] of [
    ["gentle-pulse", "scale"],
    ["strong-pulse", "scale"],
    ["wiggle", "rotate"],
] as const) {
    test(`${way} moves the thing around its middle, and its own place and size stay`, async ({
        page,
    }) => {
        const game = await open(page, way);
        // Every frame, because a wiggle is short, until it has shown enough of its movement.
        const seen = await banana(game).evaluate(
            (elt, name) =>
                new Promise<{ middle: number[]; own: string }[]>((resolve) => {
                    const frames: { middle: number[]; own: string }[] = [];
                    const values = new Set<string>();
                    const look = () => {
                        const box = elt.getBoundingClientRect();
                        values.add(getComputedStyle(elt)[name]);
                        frames.push({
                            middle: [
                                box.x + box.width / 2,
                                box.y + box.height / 2,
                            ],
                            own: [
                                elt.offsetLeft,
                                elt.offsetWidth,
                                elt.style.cssText,
                            ].join(),
                        });
                        if (values.size > 10) resolve(frames);
                        else requestAnimationFrame(look);
                    };
                    look();
                }),
            property,
        );
        for (const { middle, own } of seen) {
            expect(middle[0]).toBeCloseTo(seen[0].middle[0], 0);
            expect(middle[1]).toBeCloseTo(seen[0].middle[1], 0);
            expect(own).toEqual(seen[0].own);
        }
        const { x, y, width, height } = await boxOf(banana(game));
        await page.mouse.click(x + width / 2, y + height / 2);
        await expect.poll(() => animationsOf(banana(game))).toBe(0);
    });
}

for (const way of ["tapping-hand", "dragging-hand"]) {
    test(`${way} comes over the thing, and lets the reader drag it through the hand`, async ({
        page,
    }) => {
        const game = await open(page, way);
        await expect(hand(game)).toBeVisible();
        const start = await boxOf(banana(game));
        const over = await hand(game).evaluate((elt) => [
            elt.offsetLeft,
            elt.offsetTop,
        ]);
        expect(over).toEqual(
            await banana(game).evaluate((elt) => [
                elt.offsetLeft,
                elt.offsetTop,
            ]),
        );
        const middle = {
            x: start.x + start.width / 2,
            y: start.y + start.height / 2,
        };
        await page.mouse.move(middle.x, middle.y);
        await page.mouse.down();
        await expect(hand(game)).toHaveCount(0);
        // Straight up, out of the drawer.
        await page.mouse.move(middle.x, middle.y - 150, { steps: 8 });
        await expect
            .poll(async () => (await boxOf(banana(game))).y)
            .toBeLessThan(start.y - 100);
        await page.mouse.up();
    });
}

test("a hand is wholly on the page over a thing in its corner", async ({
    page,
}) => {
    const game = await open(page, "tapping-hand", { isFree: true });
    await banana(game).evaluate((elt) => {
        const canvas = elt.parentElement!;
        elt.style.left = `${canvas.offsetWidth - elt.offsetWidth}px`;
        elt.style.top = `${canvas.offsetHeight - elt.offsetHeight}px`;
    });
    await expect(hand(game)).toBeVisible();
    const isInside = await hand(game).evaluate((elt) => {
        const outer = elt.parentElement!.getBoundingClientRect();
        const zoom = outer.width / elt.parentElement!.offsetWidth;
        const icon = elt.querySelector<SVGElement>("svg")!;
        const box = elt.getBoundingClientRect();
        return (
            box.left + (parseFloat(icon.style.left) + 44) * zoom <=
                outer.right + 1 &&
            box.top + (parseFloat(icon.style.top) + 44) * zoom <=
                outer.bottom + 1
        );
    });
    expect(isInside).toBe(true);
});

test("a reader who asked for less motion sees a glow, or a hand that stands still", async ({
    page,
}) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    let game = await open(page, "wiggle");
    await expect(banana(game)).toHaveCSS("filter", /drop-shadow/);
    await expect(banana(game)).toHaveCSS("rotate", "none");
    await page.unrouteAll();
    await page.goto("about:blank");
    game = await open(page, "tapping-hand");
    await expect(hand(game)).toBeVisible();
    const moving = await hand(game).evaluate(
        (elt) => elt.getAnimations({ subtree: true }).length,
    );
    expect(moving).toBe(0);
});
