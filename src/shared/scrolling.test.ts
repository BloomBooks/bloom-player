import $ from "jquery";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { addScrollbarsToPage } from "./scrolling";

// jsdom has no layout and no IntersectionObserver, so this one reports, for each paragraph it is
// asked to watch, the fraction of it that lies inside its box: the paragraph's
// data-visible-fraction.
class FakeIntersectionObserver {
    constructor(private callback: IntersectionObserverCallback) {}
    public observe(target: Element) {
        const entry = {
            target,
            intersectionRatio: parseFloat(
                target.getAttribute("data-visible-fraction")!,
            ),
        } as unknown as IntersectionObserverEntry;
        queueMicrotask(() =>
            this.callback([entry], this as unknown as IntersectionObserver),
        );
    }
    public unobserve() {}
    public disconnect() {}
}

// A text box holding one 3-line paragraph (72px at a 24px line height) that has
// `visibleFraction` of its height inside the box.
function textBox(visibleFraction: number): string {
    return `<div class="bloom-translationGroup">
        <div class="bloom-editable bloom-visibility-code-on">
            <p style="line-height: 24px" data-visible-fraction="${visibleFraction}">Three lines of text</p>
        </div>
    </div>`;
}

const kBoxes = {
    "a speech bubble": (f: number) =>
        `<div class="bloom-canvas-element">${textBox(f)}</div>`,
    "a cell of a table that is a canvas element": (f: number) =>
        `<div class="bloom-canvas-element"><div class="bloom-table"><div class="bloom-cell">${textBox(f)}</div></div></div>`,
    "a speech bubble in a canvas in a table cell": (f: number) =>
        `<div class="bloom-table"><div class="bloom-cell"><div class="bloom-canvas"><div class="bloom-canvas-element">${textBox(f)}</div></div></div></div>`,
    "a cell of a table that is not in a canvas element": (f: number) =>
        `<div class="bloom-table"><div class="bloom-cell">${textBox(f)}</div></div>`,
    "a plain text box": (f: number) => textBox(f),
};
type BoxKind = keyof typeof kBoxes;

// Whether addScrollbarsToPage gives a scroll bar to the text box in `boxHtml`.
async function getsScrollBar(boxHtml: string): Promise<boolean> {
    document.body.innerHTML = `<div class="bloom-page">${boxHtml}</div>`;
    const paragraph = document.querySelector<HTMLElement>("p")!;
    Object.defineProperty(paragraph, "clientHeight", { value: 72 });
    const editable = document.querySelector(".bloom-editable")!;

    const niceScroll = vi.spyOn($.fn, "niceScroll").mockReturnThis();
    addScrollbarsToPage(document.querySelector(".bloom-page")!);
    await vi.waitFor(() => expect(niceScroll).toHaveBeenCalled());
    return niceScroll.mock.contexts.some((scrolled) =>
        scrolled.toArray().includes(editable),
    );
}

describe("addScrollbarsToPage", () => {
    beforeEach(() => {
        vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
    });
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    // Text that runs a tenth of its height (7.2px, under a third of a 24px line) past its box.
    test.each<[BoxKind, boolean]>([
        ["a speech bubble", false],
        ["a speech bubble in a canvas in a table cell", false],
        ["a cell of a table that is a canvas element", true],
        ["a cell of a table that is not in a canvas element", true],
        ["a plain text box", true],
    ])(
        "when the text of %s runs a little past it, gives it a scroll bar: %s",
        async (box, expected) => {
            expect(await getsScrollBar(kBoxes[box](0.9))).toBe(expected);
        },
    );

    // Sanity check that the bubble cases above say "no" because of how little runs past, not
    // because a bubble in this set-up can never get a scroll bar.
    test.each<BoxKind>([
        "a speech bubble",
        "a speech bubble in a canvas in a table cell",
    ])("gives %s a scroll bar when half its text runs past it", async (box) => {
        expect(await getsScrollBar(kBoxes[box](0.5))).toBe(true);
    });

    test("gives no scroll bar to a box whose text fits", async () => {
        expect(
            await getsScrollBar(
                kBoxes["a cell of a table that is a canvas element"](1),
            ),
        ).toBe(false);
    });
});
