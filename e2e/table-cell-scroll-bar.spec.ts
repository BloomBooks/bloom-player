import { expect, Locator, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// The scroll bar of a table cell whose text does not fit is drawn at the cell's right edge, from
// the cell's top to its bottom, when the player scales the page to fit the window (BL-17458).
//
// NiceScroll draws a box's scroll bar (its "rail") inside the nearest element around the box that
// is positioned, here the canvas element that holds the table, at the box's distance from that
// element as measured on screen. That distance is already scaled, and the scaling then scales the
// rail's position again, so scrolling.ts has to correct it, by how far the cell is inside the
// table as well as by the translation group's padding.
//
// The fixture is two-language-talking-book. A route puts a canvas at the top of its "Just Text"
// page holding a canvas element that is a two by two table, laid out as a grid as Bloom Desktop
// lays one out, whose last cell holds more text than fits.

const kBookUrl =
    "/testBooks/two-language-talking-book/two-language-talking-book.htm";
// 0-based: cover, inside front cover, title page, credits, then "Just Text".
const kTextPageIndex = "4";
const kTextPageId = "c377a798-4397-427d-8d8b-79ed96a3119b";
const kCellText =
    "This cell holds far more text than its row is tall enough to show, so the player gives it a scroll bar.";
// How far apart two edges may be and still count as the same, in screen pixels. NiceScroll sets
// the rail's place in whole pixels, and the scaling scales the box by fractions of one.
const kTolerance = 2;

function cell(text: string): string {
    return `<div class="bloom-cell" style="overflow: hidden"><div class="bloom-translationGroup" style="height: 100%"><div class="bloom-editable normal-style bloom-content1 bloom-visibility-code-on" lang="en" style="height: 100%; overflow: hidden"><p>${text}</p></div></div></div>`;
}

const kCanvasWithTable = `<div class="bloom-canvas" style="position: relative; width: 100%; height: 100%"><div class="bloom-canvas-element" style="position: absolute; left: 40px; top: 120px; width: 300px; height: 160px"><div class="bloom-table" style="display: grid; grid-template-columns: 150px 150px; grid-template-rows: 80px 80px; width: 300px; height: 160px">${cell("")}${cell("")}${cell("")}${cell(kCellText)}</div></div></div>`;

async function serveTablePage(page: Page): Promise<void> {
    await page.route("**/two-language-talking-book.htm", async (route) => {
        const response = await route.fetch();
        const original = await response.text();
        // The "Just Text" page's text box sits in the first split-pane-component-inner after the
        // page's id; the canvas goes before it.
        const textPageStart =
            /(id="c377a798-4397-427d-8d8b-79ed96a3119b"[\s\S]*?<div class="split-pane-component-inner">)/;
        if (!textPageStart.test(original))
            throw new Error(
                "test setup: the fixture's Just Text page has changed",
            );
        const html = original.replace(
            textPageStart,
            (start) => start + kCanvasWithTable,
        );
        await route.fulfill({ response, body: html });
    });
}

function lastCellBox(player: PlayerPage): Locator {
    return player
        .activePage()
        .locator(".bloom-cell .bloom-editable")
        .filter({ hasText: kCellText });
}

test("a table cell's scroll bar is at the cell's right edge on a scaled page", async ({
    page,
}) => {
    await serveTablePage(page);
    const player = new PlayerPage(page);
    await player.gotoBook(kBookUrl, { "start-page": kTextPageIndex });
    await expect(player.activePage()).toHaveAttribute("id", kTextPageId);
    const box = lastCellBox(player);
    await expect(box).toBeVisible();

    const scale = await box.evaluate(
        (e) => e.getBoundingClientRect().width / (e as HTMLElement).offsetWidth,
    );
    expect(
        Math.abs(scale - 1),
        "test setup: the player should scale the page to fit the window",
    ).toBeGreaterThan(0.1);
    expect(
        await box.evaluate((e) => e.scrollHeight > e.clientHeight),
        "test setup: the cell's text should not fit the cell",
    ).toBe(true);

    // Where the rail nearest the box's top right is, against the box.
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
                message:
                    "the cell's scroll bar should be drawn along the cell's right edge, from its top to its bottom",
            },
        )
        .toBe("at the right edge");
});
