import { expect, Locator, Page, test } from "@playwright/test";
import { boxOf, GamePage, openGamePage } from "./games/games";
import { serveBookWithChanges } from "./gameBook";

// A drawer holds more things than fit in it, and the reader scrolls it (src/shared/gameDrawer.ts and gameDrawerPlay.ts).
// scripts/make-drawer-book.mjs made the book. Its drawers hold these eight pictures, in this order.

const kBook = "/testBooks/Game Drawers/Game Drawers.htm";
const kChoices = "d2a3e0b1-0001-4d2a-8b7f-000000000001";
const kPieces = "d2a3e0b1-0002-4d2a-8b7f-000000000002";
const kUpright = "d2a3e0b1-0003-4d2a-8b7f-000000000003";
const kNames = [
    "banana",
    "pineapple",
    "mango",
    "coconut",
    "watermelon",
    "lemon",
    "tomato",
    "carrot",
];

type Point = { x: number; y: number };

const thing = (game: GamePage, name: string) =>
    game
        .element()
        .locator("[data-in-drawer]")
        .filter({ has: game.page.locator(`img[src$="${name}.svg"]`) });
const drawer = (game: GamePage) => game.element().locator(".game-drawer");
const arrow = (game: GamePage, side: "left" | "right" | "up" | "down") =>
    game.element().locator(`.game-drawer-arrow-${side}`);
const target = (game: GamePage, name: string) =>
    game.element().locator(`[data-target-of="${name}"]`);

async function middleOf(elt: Locator): Promise<Point> {
    const { x, y, width, height } = await boxOf(elt);
    return { x: x + width / 2, y: y + height / 2 };
}

// The names of the things that the reader can touch in the middle, in the order in which they stand.
const namesInSight = (game: GamePage) =>
    drawer(game).evaluate((elt) => {
        const isUpright = elt.offsetHeight > elt.offsetWidth;
        return Array.from(
            elt.parentElement!.querySelectorAll<HTMLElement>(
                "[data-in-drawer]",
            ),
        )
            .map((thing) => ({ thing, box: thing.getBoundingClientRect() }))
            .filter(({ thing, box }) =>
                thing.contains(
                    document.elementFromPoint(
                        box.left + box.width / 2,
                        box.top + box.height / 2,
                    ),
                ),
            )
            .sort((a, b) =>
                isUpright ? a.box.top - b.box.top : a.box.left - b.box.left,
            )
            .map(
                ({ thing }) =>
                    /(\w+)\.svg/.exec(thing.querySelector("img")!.src)![1],
            );
    });
const expectInSight = (game: GamePage, names: string[]) =>
    expect.poll(() => namesInSight(game)).toEqual(names);

async function dragWithMouse(page: Page, from: Locator, to: Point) {
    const start = await middleOf(from);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
}

// Moves a finger, which only the Chrome DevTools Protocol does as real hardware would.
async function moveFinger(page: Page, from: Point, to: Point, lift = true) {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: Point) =>
        cdp.send("Input.dispatchTouchEvent", {
            type,
            touchPoints: at ? [at] : [],
        });
    await touch("touchStart", from);
    for (let step = 1; step <= 10; step++) {
        await touch("touchMove", {
            x: from.x + ((to.x - from.x) * step) / 10,
            y: from.y + ((to.y - from.y) * step) / 10,
        });
    }
    // Without the session, the finger that it holds down would go.
    if (!lift) return;
    await touch("touchEnd");
    await cdp.detach();
}

const changeSettings = (page: Page, id: string, settings: object) =>
    serveBookWithChanges(page, kBook, [
        [
            `id="${id}"`,
            `id="${id}" data-game-settings='${JSON.stringify(settings)}'`,
        ],
    ]);

test.use({ hasTouch: true });

test("the arrows scroll the drawer by whole things, and dim at its ends", async ({
    page,
}) => {
    const game = await openGamePage(page, kBook, kPieces);
    await expect(arrow(game, "left")).toHaveAttribute("aria-disabled", "true");
    await expectInSight(game, kNames.slice(0, 5));
    await arrow(game, "right").click();
    await expectInSight(game, kNames.slice(3));
    await expect(arrow(game, "right")).toHaveAttribute("aria-disabled", "true");
    await arrow(game, "left").click();
    await expectInSight(game, kNames.slice(0, 5));
});

test("the mouse wheel and the keyboard scroll the drawer, and the page does not turn", async ({
    page,
}) => {
    const game = await openGamePage(page, kBook, kUpright);
    const { x, y } = await middleOf(drawer(game));
    await expectInSight(game, kNames.slice(0, 3));
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, 2000);
    await expectInSight(game, kNames.slice(5));
    await drawer(game).locator(".game-drawer-tray").focus();
    await page.keyboard.press("Home");
    await expectInSight(game, kNames.slice(0, 3));
    await page.keyboard.press("ArrowDown");
    // The mango was cut off a little.
    await expectInSight(game, kNames.slice(2, 5));

    const flat = await openGamePage(page, kBook, kPieces);
    await drawer(flat).locator(".game-drawer-tray").focus();
    await page.keyboard.press("ArrowRight");
    await expectInSight(flat, kNames.slice(3));
    await expect(flat.element()).toHaveAttribute("id", kPieces);
});

test("a finger along the drawer scrolls it, and neither turns the page nor picks up or chooses anything", async ({
    page,
}) => {
    for (const id of [kChoices, kPieces]) {
        const game = await openGamePage(page, kBook, id);
        const from = await middleOf(thing(game, "coconut"));
        await moveFinger(page, from, { x: from.x - 260, y: from.y + 12 });
        await expect(arrow(game, "left")).toHaveAttribute(
            "aria-disabled",
            "false",
        );
        await expect
            .poll(async () => (await namesInSight(game)).includes("banana"))
            .toBe(false);
        await expect(game.element()).toHaveAttribute("id", id);
        await expect(
            game.element().locator(".game-choice-selected"),
        ).toHaveCount(0);
        await expect(
            game
                .element()
                .locator(".bloom-draggedToTarget, .bloom-ui-dragging"),
        ).toHaveCount(0);
        // And the next tap is a tap, once the row has stopped.
        if (id === kChoices) {
            const tapped = thing(game, "watermelon");
            await leftAtRest(tapped);
            const { x, y } = await middleOf(tapped);
            await page.touchscreen.tap(x, y);
            await expect(tapped).toHaveClass(/game-choice-selected/);
        }
    }
});

// The first target is straight above the banana, and the tomato's slants away more to the side than up, so that a pull there starts by
// scrolling.
for (const [name, targetName] of [
    ["banana", "mango"],
    ["mango", "tomato"],
]) {
    test(`a finger that pulls the ${name} out of the drawer takes it out whole, and the rest close up`, async ({
        page,
    }) => {
        const game = await openGamePage(page, kBook, kPieces);
        const piece = thing(game, name);
        const size = await boxOf(piece);
        const to = await middleOf(target(game, targetName));
        await moveFinger(page, await middleOf(piece), to, false);
        await expect(piece).toHaveClass(/bloom-ui-dragging/);
        await expect(piece).toHaveCSS("clip-path", "none");
        expect((await boxOf(piece)).width).toBeCloseTo(size.width, 0);
        expect((await middleOf(piece)).x).toBeCloseTo(to.x, 0);
        const rest = kNames.filter((other) => other !== name);
        await expect
            .poll(async () =>
                (await namesInSight(game)).filter((other) => other !== name),
            )
            .toEqual(rest.slice(0, 5));
    });
}

test("a piece far along the row goes from the scrolled drawer to a target, or back to its place", async ({
    page,
}) => {
    const game = await openGamePage(page, kBook, kPieces);
    await arrow(game, "right").click();
    await expectInSight(game, kNames.slice(3));
    // It has stopped.
    await expect(arrow(game, "right")).toHaveAttribute("aria-disabled", "true");

    // Let go over nothing.
    const { x, y } = await middleOf(target(game, "tomato"));
    await dragWithMouse(page, thing(game, "tomato"), { x: x + 130, y });
    await page.mouse.up();
    await expectInSight(game, kNames.slice(3));

    // On the wrong target, where Check says it is wrong, and Try Again puts it back.
    await dragWithMouse(page, thing(game, "lemon"), { x, y });
    await page.mouse.up();
    const lemon = await middleOf(thing(game, "lemon"));
    expect(lemon.x).toBeCloseTo(x, 0);
    await game.check();
    await game.expectState("wrong");
    await game.tryAgain();
    await expectInSight(game, kNames.slice(3));

    // All three right ones, of which the first has left the sight of the reader.
    for (const name of ["tomato", "carrot", "mango"]) {
        if (name === "mango") await arrow(game, "left").click();
        await expect
            .poll(async () => (await namesInSight(game)).includes(name))
            .toBe(true);
        await dragWithMouse(
            page,
            thing(game, name),
            await middleOf(target(game, name)),
        );
        await page.mouse.up();
    }
    await game.check();
    await game.expectState("correct");
});

test("Show Answer takes the right pieces out, and coming back to the page finds the drawer as it was", async ({
    page,
}) => {
    const game = await openGamePage(page, kBook, kPieces);
    await game.check();
    await game.expectState("wrong");
    await game.showAnswer();
    await expect
        .poll(async () => (await middleOf(thing(game, "carrot"))).x)
        .toBeCloseTo((await middleOf(target(game, "carrot"))).x, 0);
    await expect
        .poll(async () =>
            (await namesInSight(game)).filter(
                (name) => !["mango", "tomato", "carrot"].includes(name),
            ),
        )
        .toEqual(["banana", "pineapple", "coconut", "watermelon", "lemon"]);

    await game.player.goToNextPage();
    await expect(game.element()).toHaveAttribute("id", kUpright);
    await game.player.goToPreviousPage();
    await expect(game.element()).toHaveAttribute("id", kPieces);
    await expectInSight(game, kNames.slice(0, 5));
});

test("Show Answer scrolls to the right choice", async ({ page }) => {
    const game = await openGamePage(page, kBook, kChoices);
    await thing(game, "banana").click();
    await game.check();
    await game.expectState("wrong");
    await game.showAnswer();
    await expect
        .poll(async () => (await namesInSight(game)).includes("carrot"))
        .toBe(true);
    await expect(thing(game, "carrot")).toHaveClass(/game-choice-selected/);
});

test("without Check and with one try, a tap on a scrolled choice finishes the page, and Play again starts at the start", async ({
    page,
}) => {
    await changeSettings(page, kChoices, {
        showCheckButton: false,
        allowTriesPerTask: 1,
    });
    const game = await openGamePage(page, kBook, kChoices);
    await arrow(game, "right").click();
    await leftAtRest(thing(game, "lemon"));
    const { x, y } = await middleOf(thing(game, "lemon"));
    await page.touchscreen.tap(x, y);
    await game.expectState("wrong");
    // The reader can still look at the other choices.
    await arrow(game, "left").click();
    await expect(arrow(game, "left")).toHaveAttribute("aria-disabled", "true");
    await game.playAgain();
    await expectInSight(game, kNames.slice(0, 5));
});

test("shuffleOptions gives the things in the drawer another order", async ({
    page,
}) => {
    await changeSettings(page, kPieces, { shuffleOptions: true });
    // Always 0 puts the first of the list last.
    await page.addInitScript(() => (Math.random = () => 0));
    const game = await openGamePage(page, kBook, kPieces);
    await expectInSight(game, kNames.slice(1, 6));
});

test("on a page that reads from right to left the row starts at the right", async ({
    page,
}) => {
    await serveBookWithChanges(page, kBook, [
        [
            'lang="en" tabindex="0" spellcheck="false" role="textbox" aria-label="false" contenteditable="true"><p>Put three',
            'lang="en" style="direction: rtl" tabindex="0" spellcheck="false" role="textbox" aria-label="false" contenteditable="true"><p>Put three',
        ],
    ]);
    const game = await openGamePage(page, kBook, kPieces);
    await expectInSight(game, kNames.slice(0, 5).reverse());
    await expect(arrow(game, "right")).toHaveAttribute("aria-disabled", "true");
    await arrow(game, "left").click();
    await expectInSight(game, kNames.slice(3).reverse());
    const from = await middleOf(thing(game, "lemon"));
    await moveFinger(page, from, { x: from.x - 260, y: from.y });
    // The row follows the finger, back to its start.
    expect(await leftAtRest(thing(game, "lemon"))).toBeLessThan(from.x - 260);
});

test("a script finds the things in a drawer, and the drawer stays scrolled from one task to the next", async ({
    page,
}) => {
    // Tap the picture that the task names, which then goes off the page.
    const script = `
        export const declareWhatGameNeeds = () => ({
            expectTaskValues: { right: "thingValue" },
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: true,
        });
        export function startGame(page, host, task) {
            const things = Array.from(page.querySelectorAll('[data-game-role="fruit"]'));
            const tap = (e) => {
                const thing = e.currentTarget;
                if (!thing.querySelector("img").src.includes(task.right)) {
                    host.playerMovedWrong();
                    return;
                }
                thing.style.display = "none";
                host.playerAnsweredRight();
            };
            things.forEach((thing) => thing.addEventListener("click", tap));
            return { stopGame: () => things.forEach((thing) => thing.removeEventListener("click", tap)) };
        }`;
    await page.route("**/tapFruit.js*", (route) =>
        route.fulfill({ contentType: "text/javascript", body: script }),
    );
    await page.route(
        (url) => decodeURIComponent(url.pathname).endsWith(kBook),
        async (route) => {
            const response = await route.fetch();
            const html = (await response.text())
                .replace(
                    `id="${kPieces}"`,
                    `id="${kPieces}" data-game-script="tapFruit.js" data-game-settings='{"showCheckButton":false,"showResultScreens":false}' data-game-tasks='[{"values":{"right":"lemon"}},{"values":{"right":"coconut"}}]'`,
                )
                .replace(
                    /data-draggable-id="\w+" data-in-drawer/g,
                    'data-game-role="fruit" data-in-drawer',
                );
            await route.fulfill({ response, body: html });
        },
    );
    const game = await openGamePage(page, kBook, kPieces);
    await arrow(game, "right").click();
    await expectInSight(game, kNames.slice(3));
    await expect(arrow(game, "right")).toHaveAttribute("aria-disabled", "true");
    const tap = async (name: string) => {
        const { x, y } = await middleOf(thing(game, name));
        await page.touchscreen.tap(x, y);
    };
    await tap("tomato");
    await expectInSight(game, kNames.slice(3));
    await tap("lemon");
    // The row has closed up, and comes from further back to fill the drawer.
    await expect
        .poll(async () => (await namesInSight(game)).includes("lemon"))
        .toBe(false);
    await game.next();
    await expectInSight(game, kNames.slice(3));
    await tap("coconut");
    await expect(
        game.element().locator(".game-play-again-button"),
    ).toBeVisible();
    await game.playAgain();
    await expectInSight(game, kNames.slice(0, 5));
});

// ---------- what a pointer means (src/shared/drawerGesture.ts) ----------

// A finger that the test moves step by step, in real time.
async function putFingerDown(page: Page, at: Point) {
    const cdp = await page.context().newCDPSession(page);
    const send = (
        type: "touchStart" | "touchMove" | "touchEnd",
        points: Point[],
    ) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    await send("touchStart", [at]);
    return {
        moveTo: async (to: Point, steps = 6) => {
            for (let i = 1; i <= steps; i++) {
                await send("touchMove", [
                    {
                        x: at.x + ((to.x - at.x) * i) / steps,
                        y: at.y + ((to.y - at.y) * i) / steps,
                    },
                ]);
            }
            at = to;
        },
        lift: async () => {
            await send("touchEnd", []);
            await cdp.detach();
        },
    };
}

const leftOf = async (elt: Locator) => (await boxOf(elt)).x;
// Waits until the row has stopped, and returns where the thing then is.
async function leftAtRest(elt: Locator): Promise<number> {
    let last = NaN;
    await expect
        .poll(async () => {
            const now = await leftOf(elt);
            const isSame = Math.abs(now - last) < 0.05;
            last = now;
            return isSame;
        })
        .toBe(true);
    return last;
}
const held = (game: GamePage) => game.element().locator(".bloom-ui-dragging");

// The drawers of the book have buttons, and their rows leave them at the ends.
const kLeave = 'data-drawer-ends="leave"';
const changeDrawers = (page: Page, change: string, ends = kLeave) =>
    page.route(
        (url) => decodeURIComponent(url.pathname).endsWith(kBook),
        async (route) => {
            const response = await route.fetch();
            const html = (await response.text()).replaceAll(
                `data-drawer-controls="buttons" ${kLeave}`,
                `${change} ${ends}`,
            );
            await route.fulfill({ response, body: html });
        },
    );

test("the row follows the finger exactly, glides on after a flick, and a touch stops it without a tap", async ({
    page,
}) => {
    const game = await openGamePage(page, kBook, kChoices);
    const coconut = thing(game, "coconut");
    const from = await middleOf(coconut);
    const start = await leftOf(coconut);
    const finger = await putFingerDown(page, from);
    await finger.moveTo({ x: from.x - 20, y: from.y }, 1);
    const afterFirst = await leftOf(coconut);
    // It starts where it was, without a jump.
    expect(Math.abs(afterFirst - start)).toBeLessThan(1);
    await finger.moveTo({ x: from.x - 60, y: from.y + 5 }, 4);
    expect((await leftOf(coconut)) - afterFirst).toBeCloseTo(-40, 0);
    // The speed is that of the last moments, so nothing may come between them and the end.
    await finger.moveTo({ x: from.x - 130, y: from.y }, 5);
    await finger.lift();
    const afterLift = await leftOf(coconut);
    expect(await leftAtRest(coconut)).toBeLessThan(afterLift);

    // Back, and stopped on the way.
    const inDrawer = await middleOf(drawer(game));
    const flick = await putFingerDown(page, inDrawer);
    await flick.moveTo({ x: inDrawer.x + 70, y: inDrawer.y }, 5);
    await flick.lift();
    await page.touchscreen.tap(inDrawer.x, inDrawer.y);
    await expect(game.element().locator(".game-choice-selected")).toHaveCount(
        0,
    );
    await leftAtRest(coconut);
    // The next touch is a tap again.
    const { x, y } = await middleOf(coconut);
    await page.touchscreen.tap(x, y);
    await expect(coconut).toHaveClass(/game-choice-selected/);
});

test("past its end the row gives a little and springs back, also when a new touch takes hold of it on the way", async ({
    page,
}) => {
    const game = await openGamePage(page, kBook, kPieces);
    const banana = thing(game, "banana");
    const home = await leftOf(banana);
    const from = await middleOf(thing(game, "coconut"));
    const finger = await putFingerDown(page, from);
    await finger.moveTo({ x: from.x + 200, y: from.y });
    const pulled = (await leftOf(banana)) - home;
    expect(pulled).toBeGreaterThan(30);
    expect(pulled).toBeLessThan(120);
    await finger.lift();

    // Taken hold of while it springs back, it starts from where it is.
    const again = await putFingerDown(page, from);
    const caughtAt = await leftOf(banana);
    await again.moveTo({ x: from.x + 20, y: from.y }, 1);
    expect(Math.abs((await leftOf(banana)) - caughtAt)).toBeLessThan(2);
    await again.moveTo({ x: from.x + 60, y: from.y }, 3);
    await again.lift();
    expect(await leftAtRest(banana)).toBeCloseTo(home, 0);
    await expectInSight(game, kNames.slice(0, 5));
});

test("a piece that is pulled out while the row springs back follows the finger, and the row settles", async ({
    page,
}) => {
    const game = await openGamePage(page, kBook, kPieces);
    const banana = thing(game, "banana");
    const home = await leftOf(banana);
    const mango = thing(game, "mango");
    const from = await middleOf(thing(game, "coconut"));
    const finger = await putFingerDown(page, from);
    await finger.moveTo({ x: from.x + 200, y: from.y });
    await finger.lift();
    const at = await middleOf(mango);
    const pull = await putFingerDown(page, at);
    const { x, y } = await middleOf(target(game, "tomato"));
    await pull.moveTo({ x: at.x, y: at.y - 30 });
    await expect(held(game)).toHaveCount(1);
    await pull.moveTo({ x: x + 130, y });
    expect(await leftAtRest(banana)).toBeCloseTo(home, 0);
    await pull.lift(); // over nothing
    await expect(held(game)).toHaveCount(0);
    await leftAtRest(mango);
    await expectInSight(game, kNames.slice(0, 5));
});

test("a piece that is held picks up for any direction, and goes back when it is not moved", async ({
    page,
}) => {
    const game = await openGamePage(page, kBook, kPieces);
    const mango = thing(game, "mango");
    const from = await middleOf(mango);
    const finger = await putFingerDown(page, from);
    await expect(held(game)).toHaveCount(1);
    await finger.moveTo({ x: from.x + 150, y: from.y + 5 });
    expect((await middleOf(mango)).x).toBeCloseTo(from.x + 150, 0);
    await finger.lift();
    await expectInSight(game, kNames.slice(0, 5));

    const still = await putFingerDown(page, await middleOf(mango));
    await expect(held(game)).toHaveCount(1);
    await still.lift();
    await expect(held(game)).toHaveCount(0);
    await expectInSight(game, kNames.slice(0, 5));

    // Pressing a choice for long is choosing it.
    const choices = await openGamePage(page, kBook, kChoices);
    const at = await middleOf(thing(choices, "mango"));
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.waitForFunction(
        (until) => performance.now() > until,
        (await page.evaluate(() => performance.now())) + 400,
    );
    await page.mouse.up();
    await expect(thing(choices, "mango")).toHaveClass(/game-choice-selected/);
});

test("the mouse does what a finger does", async ({ page }) => {
    const game = await openGamePage(page, kBook, kPieces);
    const from = await middleOf(thing(game, "coconut"));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 200, from.y + 10, { steps: 8 });
    await expect(held(game)).toHaveCount(0);
    await expect(arrow(game, "left")).toHaveAttribute("aria-disabled", "false");
    // Then out of the drawer, which picks up the piece under the pointer.
    await page.mouse.move(from.x - 200, from.y - 90, { steps: 6 });
    await expect(held(game)).toHaveCount(1);
    expect((await middleOf(held(game))).x).toBeCloseTo(from.x - 200, 0);
    await page.mouse.up();
    await expect(held(game)).toHaveCount(0);
});

test("a swipe in a drawer whose things all fit moves them a little and springs back, and there are no arrows", async ({
    page,
}) => {
    // The drawer has only two pieces.
    await page.route(
        (url) => decodeURIComponent(url.pathname).endsWith(kBook),
        async (route) => {
            const response = await route.fetch();
            const html = (await response.text()).replace(
                /<div class="bloom-canvas-element" (data-draggable-id="\w+" data-in-drawer="d1" data-drawer-order="[245678]")/g,
                '<div class="bloom-canvas-element bloom-unused-in-lang" hidden $1',
            );
            await route.fulfill({
                response,
                body: html.replace(
                    "</head>",
                    "<style>.bloom-unused-in-lang { display: none !important; }</style></head>",
                ),
            });
        },
    );
    const game = await openGamePage(page, kBook, kPieces);
    await expect(arrow(game, "right")).toBeHidden();
    const mango = thing(game, "mango");
    const home = await leftOf(mango);
    const from = await middleOf(mango);
    for (const way of [150, -150]) {
        const finger = await putFingerDown(page, from);
        await finger.moveTo({ x: from.x + way, y: from.y });
        const moved = (await leftOf(mango)) - home;
        expect(Math.sign(moved)).toBe(Math.sign(way));
        expect(Math.abs(moved)).toBeGreaterThan(20);
        expect(Math.abs(moved)).toBeLessThan(100);
        await finger.lift();
        await expect(held(game)).toHaveCount(0);
        expect(await leftAtRest(mango)).toBeCloseTo(home, 0);
    }
    const out = await putFingerDown(page, from);
    await out.moveTo({ x: from.x, y: from.y - 100 });
    await expect(held(game)).toHaveCount(1);
    await out.lift();
});

test("a drawer of two rows shows twice as many, and scrolls and lets go in the same way", async ({
    page,
}) => {
    await changeDrawers(
        page,
        'data-drawer-controls="buttons" data-drawer-rows="2"',
    );
    const game = await openGamePage(page, kBook, kUpright);
    // Its columns are narrow, but each thing is in its own.
    const [banana, pineapple, mango] = await Promise.all(
        ["banana", "pineapple", "mango"].map((name) =>
            boxOf(thing(game, name)),
        ),
    );
    expect(pineapple.x).toBeGreaterThan(banana.x);
    expect(pineapple.y).toBeCloseTo(banana.y, 0);
    expect(mango.x).toBeCloseTo(banana.x, 0);
    expect(mango.y).toBeGreaterThan(banana.y + banana.height);
    const from = await middleOf(drawer(game));
    const finger = await putFingerDown(page, from);
    await finger.moveTo({ x: from.x, y: from.y - 100 });
    await finger.lift();
    await expect(arrow(game, "up")).toHaveAttribute("aria-disabled", "false");
    await leftAtRest(thing(game, "carrot"));
    const at = await middleOf(thing(game, "carrot"));
    const pull = await putFingerDown(page, at);
    await pull.moveTo({ x: at.x + 200, y: at.y - 20 });
    await expect(held(game)).toHaveCount(1);
    await pull.lift();
});

test("with swiping off, every drag takes a piece out, and the arrows still scroll", async ({
    page,
}) => {
    await changeDrawers(
        page,
        'data-drawer-controls="buttons" data-drawer-swipe="false"',
    );
    const game = await openGamePage(page, kBook, kPieces);
    const mango = thing(game, "mango");
    const from = await middleOf(mango);
    const finger = await putFingerDown(page, from);
    await finger.moveTo({ x: from.x + 120, y: from.y });
    await expect(held(game)).toHaveCount(1);
    expect((await middleOf(mango)).x).toBeCloseTo(from.x + 120, 0);
    await finger.lift();
    await expectInSight(game, kNames.slice(0, 5));
    await arrow(game, "right").click();
    await expectInSight(game, kNames.slice(3));
});

test("a reader who asked for less motion gets no spring", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const game = await openGamePage(page, kBook, kPieces);
    const banana = thing(game, "banana");
    const home = await leftOf(banana);
    const from = await middleOf(thing(game, "coconut"));
    const finger = await putFingerDown(page, from);
    await finger.moveTo({ x: from.x + 200, y: from.y });
    expect(await leftOf(banana)).toBeCloseTo(home, 0);
    await finger.lift();
});

// ---------- what the drawer shows to scroll it with ----------

test("the scrollbar goes along with the row, and can be dragged with a finger", async ({
    page,
}) => {
    await changeDrawers(page, 'data-drawer-controls="scrollbar"');
    const game = await openGamePage(page, kBook, kPieces);
    const thumb = game.element().locator(".game-drawer-thumb");
    const bar = await boxOf(game.element().locator(".game-drawer-bar"));
    const start = await boxOf(thumb);
    expect(start.x).toBeCloseTo(bar.x, 0);
    const from = await middleOf(thumb);
    const finger = await putFingerDown(page, from);
    await finger.moveTo({ x: from.x + 600, y: from.y });
    await finger.lift();
    const end = await boxOf(thumb);
    expect(end.x + end.width).toBeCloseTo(bar.x + bar.width, 0);
    expect((await namesInSight(game)).pop()).toBe("carrot");
    // A press beside the thumb brings it there.
    await page.touchscreen.tap(bar.x + 5, bar.y + bar.height / 2);
    await expect.poll(async () => (await namesInSight(game))[0]).toBe("banana");
    const { x, y } = await middleOf(thing(game, "coconut"));
    const swipe = await putFingerDown(page, { x, y });
    await swipe.moveTo({ x: x - 100, y });
    expect((await boxOf(thumb)).x).toBeGreaterThan(bar.x + 5);
    await swipe.lift();
});

const stack = (game: GamePage, which: "first" | "last") =>
    game.element().locator(".game-drawer-stack")[which]();

test("a tap on a stack brings new things, and is no answer", async ({
    page,
}) => {
    await changeDrawers(page, "", 'data-drawer-ends="stack"');
    const game = await openGamePage(page, kBook, kChoices);
    await expect(game.element().locator(".game-drawer-stack")).toHaveCount(1);
    const before = await namesInSight(game);
    const end = await middleOf(stack(game, "last"));
    await page.touchscreen.tap(end.x, end.y);
    await expect
        .poll(async () => (await namesInSight(game))[0])
        .not.toBe(before[0]);
    await expect(game.element().locator(".game-choice-selected")).toHaveCount(
        0,
    );
    await leftAtRest(thing(game, "carrot"));
    const [first] = await namesInSight(game);
    const start = await middleOf(stack(game, "first"));
    await page.touchscreen.tap(start.x, start.y);
    await expect
        .poll(async () => kNames.indexOf((await namesInSight(game))[0]))
        .toBeLessThan(kNames.indexOf(first));
    await expect(game.element().locator(".game-choice-selected")).toHaveCount(
        0,
    );
});

test("a drag that starts on a stack scrolls, and takes nothing out", async ({
    page,
}) => {
    await changeDrawers(page, "", 'data-drawer-ends="stack"');
    const game = await openGamePage(page, kBook, kPieces);
    const at = await middleOf(stack(game, "last"));
    const pull = await putFingerDown(page, at);
    await pull.moveTo({ x: at.x - 150, y: at.y - 200 });
    await expect(held(game)).toHaveCount(0);
    await pull.lift();
    await expect(stack(game, "first")).toBeVisible();
});

// ---------- using an item by tapping it or by dragging it ----------

const kOutside = { x: 600, y: 150 };

for (const [use, tapAnswers, dragAnswers] of [
    ["", true, true],
    ["tap", true, false],
    ["drag", false, true],
] as const) {
    test(`choices in a drawer to ${use || "tap or drag"}: a tap ${tapAnswers ? "answers" : "does not"}, and dragging one out ${dragAnswers ? "answers" : "does not"}`, async ({
        page,
    }) => {
        await changeDrawers(
            page,
            'data-drawer-controls="buttons"' +
                (use && ` data-drawer-use="${use}"`),
        );
        const game = await openGamePage(page, kBook, kChoices);
        const mango = thing(game, "mango");
        const home = await boxOf(mango);
        const at = await middleOf(mango);
        await page.touchscreen.tap(at.x, at.y);
        await expect(mango).toHaveClass(
            tapAnswers ? /game-choice-selected/ : /^(?!.*selected)/,
        );
        const coconut = thing(game, "coconut");
        const from = await middleOf(coconut);
        const finger = await putFingerDown(page, from);
        await finger.moveTo({ x: from.x, y: from.y - 40 });
        await finger.moveTo(kOutside);
        await expect(held(game)).toHaveCount(dragAnswers ? 1 : 0);
        await finger.lift();
        await expect(coconut).toHaveClass(
            dragAnswers ? /game-choice-selected/ : /^(?!.*selected)/,
        );
        if (!dragAnswers) return;
        // It is back in its place, and so is one that is dropped on the drawer, which is no answer.
        expect(await leftAtRest(mango)).toBeCloseTo(home.x, 0);
        const banana = thing(game, "banana");
        const start = await middleOf(banana);
        const back = await putFingerDown(page, start);
        await back.moveTo({ x: start.x, y: start.y - 60 });
        await expect(held(game)).toHaveCount(1);
        await back.moveTo({ x: start.x + 40, y: start.y });
        await back.lift();
        await expect(banana).not.toHaveClass(/game-choice-selected/);
        await expect(coconut).toHaveClass(/game-choice-selected/);
    });
}

test("the mouse and the keyboard choose as a finger does, once each", async ({
    page,
}) => {
    await serveBookWithChanges(page, kBook, [
        ['data-choice-mode="single"', 'data-choice-mode="multiple"'],
    ]);
    const game = await openGamePage(page, kBook, kChoices);
    // In multiple mode, a second click would take the choice back.
    await dragWithMouse(page, thing(game, "mango"), kOutside);
    await page.mouse.up();
    await expect(thing(game, "mango")).toHaveClass(/game-choice-selected/);
    await thing(game, "coconut").focus();
    await page.keyboard.press("Enter");
    await expect(thing(game, "coconut")).toHaveClass(/game-choice-selected/);
    await expect(thing(game, "mango")).toHaveClass(/game-choice-selected/);
});

test("a right choice that is not the last one is used up, and stays faded in its place", async ({
    page,
}) => {
    await page.route(
        (url) => decodeURIComponent(url.pathname).endsWith(kBook),
        async (route) => {
            const response = await route.fetch();
            const html = (await response.text())
                .replace(
                    `id="${kChoices}"`,
                    `id="${kChoices}" data-game-settings='{"showCheckButton":false}'`,
                )
                .replace(
                    'game-choice" data-in-drawer="d1" data-drawer-order="1"',
                    'game-choice game-choice-correct" data-in-drawer="d1" data-drawer-order="1"',
                );
            await route.fulfill({ response, body: html });
        },
    );
    const game = await openGamePage(page, kBook, kChoices);
    const banana = thing(game, "banana");
    const { x } = await boxOf(banana);
    const at = await middleOf(banana);
    await page.touchscreen.tap(at.x, at.y);
    await expect(banana).toHaveClass(/game-item-used/);
    expect((await boxOf(banana)).x).toBeCloseTo(x, 0);
    await arrow(game, "right").click();
    await leftAtRest(thing(game, "carrot"));
    await thing(game, "carrot").click();
    await game.expectState("correct");
});

const isOnTarget = async (game: GamePage, name: string, targetName: string) => {
    const [a, b] = [
        await middleOf(thing(game, name)),
        await middleOf(target(game, targetName)),
    ];
    return Math.hypot(a.x - b.x, a.y - b.y) < 2;
};

test("a tapped piece flies to the only target, and comes back when it is wrong or tapped again", async ({
    page,
}) => {
    await page.route(
        (url) => decodeURIComponent(url.pathname).endsWith(kBook),
        async (route) => {
            const response = await route.fetch();
            // Only the target of the mango is left.
            const html = (await response.text()).replace(
                /<div data-target-of="(tomato|carrot)"[^>]*><\/div>/g,
                "",
            );
            await route.fulfill({ response, body: html });
        },
    );
    const game = await openGamePage(page, kBook, kPieces);
    const tap = async (name: string) => {
        const { x, y } = await middleOf(thing(game, name));
        await page.touchscreen.tap(x, y);
    };
    await tap("banana");
    await expect.poll(() => isOnTarget(game, "banana", "mango")).toBe(true);
    // The target is full now, so another has nowhere to go.
    await tap("pineapple");
    await expect(thing(game, "pineapple")).not.toHaveClass(/selected|dragged/);
    await tap("banana");
    await expectInSight(game, kNames.slice(0, 5));
    await tap("mango");
    await expect.poll(() => isOnTarget(game, "mango", "mango")).toBe(true);
    await game.check();
    await game.expectState("correct");
});

test("with several different targets, a tapped piece waits for a tap on one of them", async ({
    page,
}) => {
    const game = await openGamePage(page, kBook, kPieces);
    const mango = thing(game, "mango");
    const tap = async (elt: Locator) => {
        const { x, y } = await middleOf(elt);
        await page.touchscreen.tap(x, y);
    };
    const offered = game.element().locator(".game-target-offered");
    await tap(mango);
    await expect(mango).toHaveClass(/game-item-selected/);
    await expect(offered).toHaveCount(3);
    // Again, or elsewhere, lets go of it.
    await tap(mango);
    await expect(offered).toHaveCount(0);
    await expect(mango).not.toHaveClass(/game-item-selected/);
    await tap(mango);
    await expect(offered).toHaveCount(3);
    await page.touchscreen.tap(kOutside.x, 90);
    await expect(offered).toHaveCount(0);

    await tap(mango);
    await tap(target(game, "tomato"));
    await expect.poll(() => isOnTarget(game, "mango", "tomato")).toBe(true);
    await expect(offered).toHaveCount(0);

    // With the keyboard.
    await thing(game, "coconut").focus();
    await page.keyboard.press("Enter");
    await expect(offered).toHaveCount(2);
    await target(game, "mango").focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => isOnTarget(game, "coconut", "mango")).toBe(true);
});

test("a drawer that keeps the places of used pieces shows them faded, and they are no pieces", async ({
    page,
}) => {
    await changeDrawers(
        page,
        'data-drawer-controls="buttons" data-drawer-used="stay"',
    );
    const game = await openGamePage(page, kBook, kPieces);
    const coconut = thing(game, "coconut");
    const { x } = await boxOf(coconut);
    // Straight up, so that nothing scrolls.
    await dragWithMouse(
        page,
        thing(game, "banana"),
        await middleOf(target(game, "mango")),
    );
    await page.mouse.up();
    const ghost = game.element().locator(".game-item-ghost");
    await expect(ghost).toHaveCount(1);
    expect((await boxOf(coconut)).x).toBeCloseTo(x, 0);
    await expect(
        game.element().locator('[data-draggable-id="banana"]'),
    ).toHaveCount(1);
    await game.check();
    await game.tryAgain();
    await expect(ghost).toHaveCount(0);
    await expectInSight(game, kNames.slice(0, 5));
});

// ---------- what shows that a button was pressed ----------

type Press = { what: string; color: string; ms: number };

// Notes how each button of a drawer looks when it shows that it is pressed, and for how long it does.
const watchPresses = (page: Page) =>
    page.evaluate(() => {
        const presses: Press[] = ((
            window as unknown as { presses: Press[] }
        ).presses = []);
        const downs = new Map<Element, { press: Press; time: number }>();
        new MutationObserver((changes) => {
            for (const { target } of changes) {
                const button = target as Element;
                const down = downs.get(button);
                if (button.hasAttribute("data-pressed") && !down) {
                    const press = {
                        what: /game-drawer-(stack|arrow-\w+)/.exec(
                            button.className,
                        )![1],
                        color:
                            getComputedStyle(button).backgroundColor +
                            getComputedStyle(button, "::before").opacity,
                        ms: 0,
                    };
                    presses.push(press);
                    downs.set(button, { press, time: performance.now() });
                } else if (!button.hasAttribute("data-pressed") && down) {
                    down.press.ms = performance.now() - down.time;
                    downs.delete(button);
                }
            }
        }).observe(document.body, {
            subtree: true,
            attributeFilter: ["data-pressed"],
        });
    });
const getPresses = (page: Page) =>
    page.evaluate(() => (window as unknown as { presses: Press[] }).presses);
const lookOf = (button: Locator) =>
    button.evaluate(
        (elt) =>
            getComputedStyle(elt).backgroundColor +
            getComputedStyle(elt, "::before").opacity,
    );

test("a short tap or a key shows that an arrow is pressed, and one with nothing more behind it shows nothing", async ({
    page,
}) => {
    await changeDrawers(page, 'data-drawer-controls="buttons"');
    const game = await openGamePage(page, kBook, kPieces);
    const right = arrow(game, "right");
    const atRest = await lookOf(right);
    await watchPresses(page);

    const { x, y } = await middleOf(arrow(game, "left"));
    await page.touchscreen.tap(x, y);
    const at = await middleOf(right);
    await page.touchscreen.tap(at.x, at.y);

    await expect
        .poll(async () => (await getPresses(page)).map((p) => p.ms > 0))
        .toEqual([true]);
    const [press] = await getPresses(page);
    expect(press.what).toBe("arrow-right");
    expect(press.ms).toBeGreaterThan(110);
    expect(press.color).not.toBe(atRest);

    const left = arrow(game, "left");
    await expect(left).toHaveAttribute("aria-disabled", "false");
    await left.focus();
    await page.keyboard.press("Enter");
    await expect
        .poll(async () => (await getPresses(page)).map((p) => p.what))
        .toEqual(["arrow-right", "arrow-left"]);
});

test("a tap on a stack of cards shows, too", async ({ page }) => {
    await changeDrawers(page, "", 'data-drawer-ends="stack"');
    const game = await openGamePage(page, kBook, kPieces);
    const stack = game.element().locator(".game-drawer-stack");
    const atRest = await lookOf(stack);
    await watchPresses(page);
    const { x, y } = await middleOf(stack);
    await page.touchscreen.tap(x, y);
    await expect
        .poll(async () => (await getPresses(page)).length)
        .toBeGreaterThan(0);
    const [press] = await getPresses(page);
    expect(press.what).toBe("stack");
    expect(press.color).not.toBe(atRest);
});
