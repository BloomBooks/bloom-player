import { expect, Locator, Page, test } from "@playwright/test";
import {
    insertAtStartOfJustTextPage,
    kJustTextPageId,
    overfillTextBox,
    serveChangedBook,
} from "./justTextPage";
import { PlayerPage } from "./playerPage";

// The scroll bar of a text box whose text does not fit is drawn at the box's right edge, from the
// box's top to its bottom, when the player scales the page to fit the window, and is still there
// after the window, and so the scale, changes (BL-17458).
//
// NiceScroll draws a box's scroll bar (its "rail") inside the nearest element around the box that
// is positioned, at the box's distance from that element as measured on screen. That distance is
// already scaled, and the scaling then scales the rail's position again, so scrolling.ts has to
// correct it. For an ordinary text box the distance is little more than the translation group's
// padding; for a box in a table cell it includes how far the cell is inside the table, whose
// canvas element is the positioned element.
//
// The fixture is two-language-talking-book. Its "Just Text" page has one text box; a route serves
// that page either with many more paragraphs in that box, or with a canvas at the top of the page
// holding a canvas element that is a two by two table, laid out as a grid as Bloom Desktop lays one
// out, whose last cell holds more text than fits.

const kBookUrl =
    "/testBooks/two-language-talking-book/two-language-talking-book.htm";
// 0-based: cover, inside front cover, title page, credits, then "Just Text".
const kTextPageIndex = "4";
const kCellText =
    "This cell holds far more text than its row is tall enough to show, so the player gives it a scroll bar.";
const kNarratedParagraph = `<p><span id="en-sentence-1" class="audio-sentence">This is the English sentence.</span></p>`;
// How far apart two edges may be and still count as the same, in screen pixels. NiceScroll sets
// the rail's place in whole pixels, and the scaling scales the box by fractions of one.
const kTolerance = 2;

function cell(text: string): string {
    return `<div class="bloom-cell" style="overflow: hidden"><div class="bloom-translationGroup" style="height: 100%"><div class="bloom-editable normal-style bloom-content1 bloom-visibility-code-on" lang="en" style="height: 100%; overflow: hidden"><p>${text}</p></div></div></div>`;
}

const kCanvasWithTable = `<div class="bloom-canvas" style="position: relative; width: 100%; height: 100%"><div class="bloom-canvas-element" style="position: absolute; left: 40px; top: 120px; width: 300px; height: 160px"><div class="bloom-table" style="display: grid; grid-template-columns: 150px 150px; grid-template-rows: 80px 80px; width: 300px; height: 160px">${cell("")}${cell("")}${cell("")}${cell(kCellText)}</div></div></div>`;

const kBookFileGlob = "**/two-language-talking-book.htm";

interface IBoxCase {
    name: string;
    serve: (page: Page) => Promise<void>;
    box: (player: PlayerPage) => Locator;
}

const kCases: IBoxCase[] = [
    {
        name: "an ordinary text box",
        serve: (page) =>
            serveChangedBook(page, kBookFileGlob, (html) =>
                overfillTextBox(
                    html,
                    kNarratedParagraph,
                    "This is the last paragraph of the long page.",
                ),
            ),
        box: (player) =>
            player
                .activePage()
                .locator(".split-pane-component-inner .bloom-editable[lang=en]")
                .filter({ hasText: "This is the English sentence." }),
    },
    {
        name: "a table cell",
        serve: (page) =>
            serveChangedBook(page, kBookFileGlob, (html) =>
                insertAtStartOfJustTextPage(html, kCanvasWithTable),
            ),
        box: (player) =>
            player
                .activePage()
                .locator(".bloom-cell .bloom-editable")
                .filter({ hasText: kCellText }),
    },
];

// How much the page that holds `box` is scaled on screen.
function scaleOf(box: Locator): Promise<number> {
    return box.evaluate(
        (e) => e.getBoundingClientRect().width / (e as HTMLElement).offsetWidth,
    );
}

// Waits until the rail nearest the box's top right runs along the box's right edge, from its top
// to its bottom; fails with where the rail and the box are when it does not.
async function expectRailAtRightOf(box: Locator, when: string): Promise<void> {
    const placement = () =>
        box.evaluate((e) => {
            const b = e.getBoundingClientRect();
            let best: { rail: DOMRect; distance: number } | undefined;
            for (const rail of Array.from(
                document.querySelectorAll<HTMLElement>(".nicescroll-rails-vr"),
            )) {
                if (getComputedStyle(rail).display === "none") continue;
                const r = rail.getBoundingClientRect();
                if (r.height === 0) continue;
                const distance =
                    Math.abs(r.right - b.right) + Math.abs(r.top - b.top);
                if (!best || distance < best.distance)
                    best = { rail: r, distance };
            }
            if (!best) return "no scroll bar";
            const r = best.rail;
            return {
                rightGap: r.right - b.right,
                topGap: r.top - b.top,
                bottomGap: r.bottom - b.bottom,
                where: `rail x ${r.left.toFixed(1)}..${r.right.toFixed(1)}, y ${r.top.toFixed(1)}..${r.bottom.toFixed(1)}; box x ${b.left.toFixed(1)}..${b.right.toFixed(1)}, y ${b.top.toFixed(1)}..${b.bottom.toFixed(1)}`,
            };
        });
    await expect
        .poll(
            async () => {
                const p = await placement();
                if (typeof p === "string") return p;
                const atRightEdge =
                    Math.abs(p.rightGap) <= kTolerance &&
                    Math.abs(p.topGap) <= kTolerance &&
                    Math.abs(p.bottomGap) <= kTolerance;
                return atRightEdge ? "at the right edge" : p.where;
            },
            {
                message: `${when}: the scroll bar should be drawn along the box's right edge, from its top to its bottom`,
            },
        )
        .toBe("at the right edge");
}

for (const boxCase of kCases) {
    test(`the scroll bar of ${boxCase.name} is at the box's right edge on a scaled page`, async ({
        page,
    }) => {
        await boxCase.serve(page);
        const player = new PlayerPage(page);
        await player.gotoBook(kBookUrl, { "start-page": kTextPageIndex });
        await expect(player.activePage()).toHaveAttribute(
            "id",
            kJustTextPageId,
        );
        const box = boxCase.box(player);
        await expect(box).toBeVisible();

        const firstScale = await scaleOf(box);
        expect(
            Math.abs(firstScale - 1),
            "test setup: the player should scale the page to fit the window",
        ).toBeGreaterThan(0.1);
        expect(
            await box.evaluate((e) => e.scrollHeight > e.clientHeight),
            "test setup: the box's text should not fit the box",
        ).toBe(true);
        await expectRailAtRightOf(box, "After the page loads");

        // A smaller window, so the player scales the page again.
        const size = page.viewportSize();
        if (!size) throw new Error("test setup: the page has no viewport size");
        await page.setViewportSize({
            width: Math.round(size.width * 0.6),
            height: Math.round(size.height * 0.6),
        });
        await expect
            .poll(
                async () => Math.abs((await scaleOf(box)) - firstScale) > 0.1,
                {
                    message:
                        "test setup: the player should scale the page again when the window shrinks",
                },
            )
            .toBe(true);
        await expectRailAtRightOf(box, "After the window shrinks");
    });
}
