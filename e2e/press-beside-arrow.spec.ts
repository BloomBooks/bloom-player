import { expect, Locator, Page, test } from "@playwright/test";
import { kDragImagesPageId, kGameBook as kDragBook } from "./gameBook";
import { boxOf, openGamePage } from "./games/games";
import { PlayerPage } from "./playerPage";

// When the window has no room beside the page, the page-turn buttons lie over the page's edges. Each
// is much taller than its arrow. On a page with things to press, whatever the reader presses there
// gets the press; a press that lands on nothing, or on the arrow, turns the page.

const kGameBook = "/testBooks/multiple-choice-games/multiple-choice-games.htm";
const kTextChoicesPageId = "7c2e9b1d-0001-4d2a-8b7f-000000000001";
const kScriptedBook =
    "/testBooks/Bloom games-2027 Games/Bloom games-2027 Games.htm";
const kScriptedPageId = "7c2e9b1d-0009-4d2a-8b7f-000000000009";
const kVideoBook = "/testBooks/sign-language-with-talking-book";
const kVideoPageIndex = "6";

const kTablet = { width: 1024, height: 768 };
const kUprightPhone = { width: 390, height: 844 };

type Point = { x: number; y: number };

const activePageId = (page: Page) =>
    page.locator(".swiper-slide-active .bloom-page").getAttribute("id");

// The part of the button that shows.
const arrowOf = (button: Locator) => button.locator("svg");

async function middleOf(element: Locator): Promise<Point> {
    const box = await boxOf(element);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// Opens the Multiple Choice with Text page with its four choices moved to this distance, in the
// page's own pixels, from its left edge. The radio button of a choice is to the left of its box.
async function openChoicesPage(page: Page, left: number): Promise<Locator> {
    const game = await openGamePage(page, kGameBook, kTextChoicesPageId);
    await page.addStyleTag({
        content: `.bloom-page .game-choice { left: ${left}px !important; }`,
    });
    return game.element().locator(".game-choice");
}

async function expectPressToTurnPage(
    page: Page,
    press: () => Promise<void>,
): Promise<void> {
    const before = await activePageId(page);
    await press();
    await expect.poll(() => activePageId(page)).not.toBe(before);
    // The page counts as turned as soon as it starts to slide in.
    await expect
        .poll(() =>
            page.evaluate(
                () =>
                    (document.querySelector(".swiper-container") as any).swiper
                        .animating,
            ),
        )
        .toBe(false);
}

// Does the press and waits for longer than a page turn takes.
async function expectPressToStayOnPage(
    page: Page,
    press: () => Promise<void>,
): Promise<void> {
    const before = await activePageId(page);
    await press();
    await page.waitForTimeout(600);
    expect(await activePageId(page)).toBe(before);
}

for (const input of ["mouse", "touch"] as const) {
    test.describe(`with ${input}`, () => {
        test.use({
            viewport: kTablet,
            hasTouch: input === "touch",
            isMobile: input === "touch",
        });

        const pressAt = (page: Page, { x, y }: Point) =>
            input === "touch"
                ? page.touchscreen.tap(x, y)
                : page.mouse.click(x, y);

        test("the radio button of an answer at the page's edge chooses it", async ({
            page,
        }) => {
            const choice = (await openChoicesPage(page, 34)).nth(2);
            const player = new PlayerPage(page);
            const strip = await boxOf(player.prevButton());
            const box = await boxOf(choice);
            // Games.css draws the button 8 to 34 of the page's pixels to the left of the choice.
            const scale = box.width / 330;
            const radioButton = {
                x: box.x - 21 * scale,
                y: box.y + 13 * scale,
            };
            expect(
                radioButton.x < strip.x + strip.width &&
                    radioButton.y < strip.y + strip.height,
                "test setup: the page-turn button should cover the radio button",
            ).toBe(true);

            await expectPressToStayOnPage(page, () =>
                pressAt(page, radioButton),
            );

            await expect(choice).toHaveClass(/\bgame-choice-selected\b/);

            // Between the radio button and the text.
            await expectPressToStayOnPage(page, () =>
                pressAt(page, { ...radioButton, x: box.x - 4 * scale }),
            );
        });

        test("an answer under the arrow itself is chosen", async ({ page }) => {
            const choice = (await openChoicesPage(page, 0)).nth(1);
            const player = new PlayerPage(page);
            const arrow = await middleOf(arrowOf(player.prevButton()));
            await page.addStyleTag({
                content: `.bloom-page .game-choice:nth-child(n) { top: 0 !important; }`,
            });
            const box = await boxOf(choice);
            await choice.evaluate(
                (e, y) => {
                    const scale =
                        e.getBoundingClientRect().height /
                        (e as HTMLElement).offsetHeight;
                    (e as HTMLElement).style.setProperty(
                        "top",
                        `${y / scale}px`,
                        "important",
                    );
                },
                arrow.y - box.y - box.height / 2,
            );

            await expectPressToStayOnPage(page, () => pressAt(page, arrow));

            await expect(choice).toHaveClass(/\bgame-choice-selected\b/);
        });

        test("the arrow, and the empty page above it, turn a game page", async ({
            page,
        }) => {
            await openChoicesPage(page, 60);
            const player = new PlayerPage(page);
            await expectPressToTurnPage(page, async () =>
                pressAt(page, await middleOf(arrowOf(player.nextButton()))),
            );
            await expectPressToTurnPage(page, async () =>
                pressAt(page, await middleOf(arrowOf(player.prevButton()))),
            );
            const strip = await boxOf(player.nextButton());
            await expectPressToTurnPage(page, () =>
                pressAt(page, {
                    x: strip.x + strip.width / 2,
                    y: strip.y + 20,
                }),
            );
        });
    });
}

test.describe("on a touch screen", () => {
    test.use({ viewport: kTablet, hasTouch: true, isMobile: true });

    test("a book that opens at a game page shows the arrows before any touch", async ({
        page,
    }) => {
        await openChoicesPage(page, 60);
        const player = new PlayerPage(page);
        await expect(arrowOf(player.nextButton())).toBeVisible();
        await expect(arrowOf(player.prevButton())).toBeVisible();
    });
});

test.describe("on a phone held upright", () => {
    test.use({ viewport: kUprightPhone, hasTouch: true, isMobile: true });

    test("a finger beside the small arrow turns a game page", async ({
        page,
    }) => {
        await openChoicesPage(page, 60);
        const player = new PlayerPage(page);
        const strip = await boxOf(player.nextButton());
        const arrow = await boxOf(arrowOf(player.nextButton()));
        await expectPressToTurnPage(page, () =>
            page.touchscreen.tap(arrow.x + arrow.width / 2, strip.y + 20),
        );
    });
});

test.describe("beside an upright page", () => {
    // The page with the video is taller than wide, so it fills only a narrow window.
    test.use({ viewport: { width: 500, height: 1100 } });

    test("the edge of a video plays and pauses it, and the arrow over it turns the page", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kVideoBook, { "start-page": kVideoPageIndex });
        const video = player.activePage().locator("video").first();
        const isPaused = () =>
            video.evaluate((v) => (v as HTMLVideoElement).paused);
        await expect.poll(isPaused).toBe(false);
        const strip = await boxOf(player.nextButton());
        const videoBox = await boxOf(video);
        const edge = {
            x: (strip.x + videoBox.x + videoBox.width) / 2,
            y: strip.y + strip.height / 4,
        };
        expect(
            edge.x > strip.x && edge.y > videoBox.y,
            "test setup: the page-turn button should cover the video's edge",
        ).toBe(true);

        await expectPressToStayOnPage(page, () =>
            page.mouse.click(edge.x, edge.y),
        );
        expect(await isPaused()).toBe(true);

        await expectPressToTurnPage(page, async () => {
            const arrow = await middleOf(arrowOf(player.nextButton()));
            await page.mouse.click(arrow.x, arrow.y);
        });
    });
});

test.describe("with a mouse", () => {
    test.use({ viewport: kTablet });

    test("a drag that ends beside the arrow does not turn a game page", async ({
        page,
    }) => {
        await openChoicesPage(page, 60);
        const strip = await boxOf(new PlayerPage(page).nextButton());
        const y = strip.y + 20;
        await expectPressToStayOnPage(page, async () => {
            await page.mouse.move(strip.x - 40, y);
            await page.mouse.down();
            await page.mouse.move(strip.x + strip.width / 2, y, { steps: 4 });
            await page.mouse.up();
        });
    });

    test("a piece let go beside the arrow does not turn the page, though the last press there did", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kDragBook, { "start-page": "2" });
        const strip = await boxOf(player.nextButton());
        const besideArrow = {
            x: strip.x + strip.width / 2,
            y: strip.y + strip.height - 20,
        };
        await expectPressToTurnPage(page, () =>
            page.mouse.click(besideArrow.x, besideArrow.y),
        );
        await expect(player.activePage()).toHaveAttribute(
            "id",
            kDragImagesPageId,
        );
        await page.waitForTimeout(600); // the page slides in
        const piece = await middleOf(
            player.activePage().locator("[data-draggable-id]").first(),
        );

        await expectPressToStayOnPage(page, async () => {
            await page.mouse.move(piece.x, piece.y);
            await page.mouse.down();
            await page.mouse.move(besideArrow.x, besideArrow.y, { steps: 8 });
            await page.mouse.up();
        });
    });

    test("beside the arrow, a scripted game that shows its result still turns the page", async ({
        page,
    }) => {
        const game = await openGamePage(page, kScriptedBook, kScriptedPageId);
        await game.dragOnto(
            game.pictures("bean").first(),
            game.pictures("bowl"),
        );
        await game.check();
        await game.expectState("wrong");
        const strip = await boxOf(new PlayerPage(page).nextButton());
        await expectPressToTurnPage(page, () =>
            page.mouse.click(strip.x + strip.width / 2, strip.y + 20),
        );
    });

    test("a page with nothing to press turns from the whole height of the button", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kGameBook);
        const strip = await boxOf(player.nextButton());
        await expectPressToTurnPage(page, () =>
            page.mouse.click(strip.x + strip.width / 2, strip.y + 5),
        );
    });
});
