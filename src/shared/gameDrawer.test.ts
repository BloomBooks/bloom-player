import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest";
import {
    findPiecesOn,
    prepareActivity,
    undoPrepareActivity,
} from "./dragActivityRuntime";
import {
    arrangeDrawer,
    getDrawerOptions,
    isShownAsCard,
    setDrawerOptions,
    setShownAsCard,
    showEntry,
    getPlaceInDrawer,
    getThingsInDrawer,
    putDrawersAsSaved,
} from "./gameDrawer";
import { getShownPlaceOf, isInDrawer, revealInDrawer } from "./gameDrawerPlay";

// A drawer (gameDrawer.ts), without a browser: where the things in it stand, what is saved, and what play leaves alone.
// e2e/game-drawer.spec.ts scrolls one.

// jsdom lays nothing out, so a box is what the style says.
const laidOut: [string, string][] = [
    ["offsetLeft", "left"],
    ["offsetTop", "top"],
    ["offsetWidth", "width"],
    ["offsetHeight", "height"],
];
const original = new Map<string, PropertyDescriptor>();
beforeAll(() =>
    laidOut.forEach(([name, styleName]) => {
        original.set(
            name,
            Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)!,
        );
        Object.defineProperty(HTMLElement.prototype, name, {
            configurable: true,
            get() {
                return parseFloat(this.style[styleName]) || 0;
            },
        });
    }),
);
afterAll(() =>
    original.forEach((descriptor, name) =>
        Object.defineProperty(HTMLElement.prototype, name, descriptor),
    ),
);

let page: HTMLElement;
let canvas: HTMLElement;
afterEach(() => {
    undoPrepareActivity(page);
    document.body.innerHTML = "";
});

type Box = [left: number, top: number, width: number, height: number];

function add(attributes: Record<string, string>, box: Box): HTMLElement {
    const elt = document.createElement("div");
    Object.entries(attributes).forEach(([name, value]) =>
        elt.setAttribute(name, value),
    );
    const [left, top, width, height] = box;
    elt.setAttribute(
        "style",
        `left: ${left}px; top: ${top}px; width: ${width}px; height: ${height}px;`,
    );
    canvas.appendChild(elt);
    return elt;
}

function makePage(activity: string, direction = "ltr") {
    const wrapper = document.createElement("div");
    wrapper.classList.add("drag-activity-play");
    page = document.createElement("div");
    page.classList.add("bloom-page");
    page.setAttribute("data-activity", activity);
    page.setAttribute("data-correct-sound", "none");
    page.setAttribute("data-wrong-sound", "none");
    canvas = document.createElement("div");
    canvas.classList.add("bloom-canvas");
    canvas.innerHTML = `<div dir="${direction}" style="direction: ${direction}" class="bloom-editable bloom-content1 bloom-visibility-code-on">Find it</div>`;
    page.appendChild(canvas);
    wrapper.appendChild(page);
    document.body.appendChild(wrapper);
}

const addDrawer = (box: Box) =>
    add(
        {
            class: "bloom-canvas-element game-drawer",
            "data-drawer-id": "d",
            // Which take 40 at each end.
            "data-drawer-controls": "buttons",
            // The row itself. "a drawer that stacks its things" has the default.
            "data-drawer-ends": "leave",
        },
        box,
    );

// A piece of 60 x 50 in the drawer.
const addPiece = (id: string, order: string) =>
    add(
        {
            class: "bloom-canvas-element",
            "data-draggable-id": id,
            "data-in-drawer": "d",
            "data-drawer-order": order,
        },
        [0, 0, 60, 50],
    );

const setBackground = (thing: HTMLElement, color: string) =>
    thing.setAttribute(
        "data-bubble",
        `{\`style\`:\`none\`,\`backgroundColors\`:[\`${color}\`]}`,
    );

const placesOf = (things: HTMLElement[]) =>
    things.map(({ style }) => [parseFloat(style.left), parseFloat(style.top)]);

test("the row goes by the numbers, and then by the order of the page", () => {
    makePage("drag-image-to-target");
    const drawer = addDrawer([0, 0, 300, 80]);
    const [c, a, d, b] = [
        addPiece("c", "10"),
        addPiece("a", "1"),
        addPiece("d", ""),
        addPiece("b", "2.5"),
    ];
    expect(getThingsInDrawer(drawer)).toEqual([a, b, c, d]);
});

test("what is saved is the row from its start, cut off at the edge of the drawer", () => {
    makePage("drag-image-to-target");
    addDrawer([20, 200, 280, 90]);
    const pieces = ["1", "2", "3", "4"].map((n) => addPiece(n, n));
    putDrawersAsSaved(page);
    // The buttons take 40 at each end, so what shows is from 60 to 260.
    expect(placesOf(pieces)).toEqual([
        [68, 220],
        [140, 220],
        [212, 220],
        [284, 220],
    ]);
    const clips = pieces.map((piece) =>
        piece.style.getPropertyValue("clip-path"),
    );
    expect(clips.slice(0, 2)).toEqual(["", ""]);
    expect(clips[2]).toBe(
        "polygon(-152px -16px, 48px -16px, 48px 66px, -152px 66px)",
    );
    // Doing it again to a copy that is in no document changes nothing, or each save would change the book.
    const copy = page.cloneNode(true) as HTMLElement;
    putDrawersAsSaved(copy);
    expect(copy.outerHTML).toBe(page.outerHTML);
});

test("a drawer that is higher than wide holds a column", () => {
    makePage("drag-image-to-target");
    addDrawer([10, 10, 80, 300]);
    const pieces = ["1", "2"].map((n) => addPiece(n, n));
    putDrawersAsSaved(page);
    expect(placesOf(pieces)).toEqual([
        [20, 58],
        [20, 120],
    ]);
});

test("on a page that reads from right to left, the row starts at the right", () => {
    makePage("drag-image-to-target", "rtl");
    addDrawer([20, 200, 280, 90]);
    const pieces = ["1", "2"].map((n) => addPiece(n, n));
    putDrawersAsSaved(page);
    expect(placesOf(pieces)).toEqual([
        [192, 220],
        [120, 220],
    ]);
});

test("choices have room for their radio buttons, and none when those do not show", () => {
    makePage("multiple-choice");
    addDrawer([0, 0, 400, 90]);
    const choices = ["1", "2"].map((n) => addPiece(n, n));
    choices.forEach((choice) => choice.classList.add("game-choice"));
    putDrawersAsSaved(page);
    expect(placesOf(choices).map(([left]) => left)).toEqual([82, 188]);
    page.setAttribute("data-show-choice-markers", "false");
    putDrawersAsSaved(page);
    expect(placesOf(choices).map(([left]) => left)).toEqual([48, 120]);
});

test("a thing that is turned takes the room that it needs, and is cut off at the same edge", () => {
    makePage("drag-image-to-target");
    const drawer = addDrawer([0, 0, 200, 100]);
    const piece = addPiece("1", "1");
    piece.style.transform = "rotate(90deg)";
    const arrangement = arrangeDrawer(drawer, [piece]);
    const [entry] = arrangement.entries;
    expect(entry.length).toBeCloseTo(50);
    const place = getPlaceInDrawer(arrangement, entry, 30);
    // Its upright box, of 50 x 60, would start at 40 + 8 - 30.
    expect(place.x).toBeCloseTo(18 - 5);
    // What is left of 40 on the page is what is below 60 - 27 in the piece itself, before it is turned.
    const corners = showEntry(arrangement, entry, 30)
        .clip.replace(/polygon\(|\)/g, "")
        .split(", ")
        .map((corner) => corner.split(" ").map(parseFloat));
    expect(Math.max(...corners.map(([, y]) => y))).toBeCloseTo(28);
});

test("a thing that names no drawer of the page is not cut off", () => {
    makePage("drag-image-to-target");
    const piece = addPiece("1", "1");
    piece.style.setProperty("clip-path", "polygon(0px 0px, 1px 0px, 1px 1px)");
    putDrawersAsSaved(page);
    expect(piece.style.getPropertyValue("clip-path")).toBe("");
});

describe("in play", () => {
    // Four pieces, of which two show. The home of the fourth is on the target.
    function play() {
        makePage("drag-image-to-target");
        addDrawer([20, 200, 230, 90]);
        const pieces = ["1", "2", "3", "4"].map((n) => addPiece(n, n));
        const target = add({ "data-target-of": "4" }, [284, 220, 60, 50]);
        prepareActivity(page, () => {});
        return { pieces, target };
    }
    // The observer of the page runs after what is running now.
    const pageToSettle = () => new Promise((resolve) => setTimeout(resolve));

    test("a piece whose home is where a target is, is not on that target", () => {
        const { pieces, target } = play();
        expect(placesOf([pieces[3]])).toEqual([[284, 220]]);
        expect(findPiecesOn(target)).toEqual([]);
        // One that is out of the drawer and there is.
        pieces[0].style.left = "284px";
        expect(findPiecesOn(target)).toEqual([pieces[0]]);
    });

    test("the rest close up when a piece is taken out or hidden, and make room when it is back", async () => {
        const { pieces } = play();
        expect(getShownPlaceOf(pieces[2]).x).toBe(212);
        pieces[0].style.left = "500px";
        await pageToSettle();
        expect(isInDrawer(pieces[0])).toBe(false);
        expect(getShownPlaceOf(pieces[2]).x).toBe(140);
        pieces[1].style.display = "none";
        await pageToSettle();
        expect(getShownPlaceOf(pieces[2]).x).toBe(68);
        pieces[0].style.left = "68px";
        pieces[1].style.display = "";
        await pageToSettle();
        expect(getShownPlaceOf(pieces[2]).x).toBe(212);
    });

    test("scrolling changes neither the place of a piece nor what a copy of the page saves", () => {
        makePage("drag-image-to-target");
        addDrawer([20, 200, 230, 90]);
        const pieces = ["1", "2", "3", "4"].map((n) => addPiece(n, n));
        putDrawersAsSaved(page);
        const saved = canvas.innerHTML;
        prepareActivity(page, () => {});
        revealInDrawer(pieces[3]);
        expect(getShownPlaceOf(pieces[3]).x).toBeLessThan(210);
        expect(placesOf([pieces[3]])).toEqual([[284, 220]]);
        const copy = page.cloneNode(true) as HTMLElement;
        undoPrepareActivity(copy);
        expect(copy.querySelector(".bloom-canvas")!.innerHTML).toBe(saved);
        // The page itself is still scrolled.
        expect(getShownPlaceOf(pieces[3]).x).toBeLessThan(210);
        undoPrepareActivity(page);
        expect(canvas.innerHTML).toBe(saved);
    });
});

test("a drawer of two rows fills up column by column, each thing in the middle of its place", () => {
    makePage("drag-image-to-target");
    const drawer = addDrawer([20, 200, 280, 148]);
    drawer.setAttribute("data-drawer-rows", "2");
    const pieces = ["1", "2", "3"].map((n) => addPiece(n, n));
    pieces[0].style.width = "100px";
    putDrawersAsSaved(page);
    expect(placesOf(pieces)).toEqual([
        [68, 214],
        [88, 284],
        [180, 214],
    ]);
});

test("a standing drawer of two columns on a page that reads from right to left starts at the right", () => {
    makePage("drag-image-to-target", "rtl");
    const drawer = addDrawer([20, 20, 168, 300]);
    drawer.setAttribute("data-drawer-rows", "2");
    const pieces = ["1", "2", "3"].map((n) => addPiece(n, n));
    putDrawersAsSaved(page);
    expect(placesOf(pieces)).toEqual([
        [114, 68],
        [34, 68],
        [114, 130],
    ]);
});

test("without buttons or a scrollbar, the things are spaced so that one is cut off", () => {
    makePage("drag-image-to-target");
    // Four of them would end just at the end of the drawer.
    const drawer = addDrawer([0, 0, 300, 90]);
    drawer.removeAttribute("data-drawer-controls");
    const pieces = ["1", "2", "3", "4", "5", "6"].map((n) => addPiece(n, n));
    putDrawersAsSaved(page);
    const cut = placesOf(pieces)
        .map(([left]) => Math.max(0, Math.min(296 - left, 60)))
        .filter((shown) => shown > 0 && shown < 60);
    expect(cut).toHaveLength(1);
    expect(cut[0]).toBeGreaterThanOrEqual(15);
    expect(cut[0]).toBeLessThanOrEqual(45);
});

test("a scrollbar takes its room below the things, and leaves the ends", () => {
    makePage("drag-image-to-target");
    addDrawer([0, 0, 300, 106]).setAttribute(
        "data-drawer-controls",
        "scrollbar",
    );
    const piece = addPiece("1", "1");
    putDrawersAsSaved(page);
    expect(placesOf([piece])).toEqual([[12, 17]]);
});

describe("a drawer that stacks its things", () => {
    function arrange(count: number) {
        makePage("drag-image-to-target");
        const drawer = addDrawer([0, 0, 308, 90]);
        drawer.removeAttribute("data-drawer-controls");
        drawer.removeAttribute("data-drawer-ends");
        const things = Array.from({ length: count }, (_, i) =>
            addPiece(`${i}`, `${i + 1}`),
        );
        things.forEach((thing) => setBackground(thing, "#fff"));
        const arrangement = arrangeDrawer(drawer, things);
        const showAt = (scroll: number) =>
            arrangement.entries.map((entry) => {
                const { place, card, clip } = showEntry(
                    arrangement,
                    entry,
                    scroll,
                );
                return { x: place.x, clip, ...card! };
            });
        return { arrangement, showAt, things };
    }

    test.each([
        ["nothing", undefined, "stack"],
        ["a text on a color", "#ffeeaa", "stack"],
        ["a plain text", "transparent", "leave"],
        [
            "a text on a color that lets things through",
            "rgba(9, 9, 9, 0.5)",
            "leave",
        ],
    ])("by default, with %s in it: %s, %s", (_, color, ends) => {
        makePage("drag-image-to-target");
        const drawer = addDrawer([0, 0, 308, 90]);
        drawer.removeAttribute("data-drawer-ends");
        if (color) setBackground(addPiece("a", "1"), color);
        const options = getDrawerOptions(drawer);
        expect(options.ends).toBe(ends);
        // The default is not written, and the other one is.
        setDrawerOptions(drawer, options);
        expect(drawer.hasAttribute("data-drawer-ends")).toBe(false);
        const other = ends === "stack" ? "leave" : "stack";
        setDrawerOptions(drawer, { ...options, ends: other });
        expect(drawer.getAttribute("data-drawer-ends")).toBe(other);
        expect(getDrawerOptions(drawer).ends).toBe(other);
    });

    test("does not by default where the answers have radio buttons beside them", () => {
        makePage("multiple-choice");
        const drawer = addDrawer([0, 0, 308, 90]);
        drawer.removeAttribute("data-drawer-ends");
        addPiece("a", "1").classList.add("game-choice");
        expect(getDrawerOptions(drawer).ends).toBe("leave");
        page.setAttribute("data-show-choice-markers", "false");
        expect(getDrawerOptions(drawer).ends).toBe("stack");
    });

    test("has them all at the end at first, and at the start when it is scrolled to its end", () => {
        const { arrangement, showAt } = arrange(12);
        const start = showAt(0);
        const end = showAt(arrangement.maxScroll);
        // What shows is from 4 to 304, with room for a stack at each end.
        expect(start.slice(0, 3).map((s) => s.cardsOver)).toEqual([0, 0, 0]);
        expect(start[11].x + 60).toBeCloseTo(304);
        expect(start[11].cardsOver).toBeGreaterThan(7);
        expect(end[11].cardsOver).toBe(0);
        expect(end[11].x + 60).toBeCloseTo(304 - (start[0].x - 4));
        expect(end[0].x).toBeCloseTo(4);
    });

    test("shows three cards of a stack, and no more", () => {
        const { arrangement, showAt } = arrange(12);
        const shown = showAt(arrangement.maxScroll).filter(
            ({ cardsOver, clip }) => cardsOver > 0.5 && !clip,
        );
        expect(shown.length).toBeLessThanOrEqual(3);
        expect(shown.length).toBeGreaterThan(1);
    });

    test("moves them in and out without a jump, and never out of the drawer", () => {
        const { arrangement, showAt } = arrange(12);
        let before = showAt(-40);
        for (let scroll = -39; scroll < arrangement.maxScroll + 40; scroll++) {
            const now = showAt(scroll);
            now.forEach(({ x }, i) => {
                expect(Math.abs(x - before[i].x)).toBeLessThan(1.6);
                expect(x).toBeGreaterThanOrEqual(3.9);
                expect(x + 60).toBeLessThanOrEqual(304.1);
            });
            before = now;
        }
    });

    test("saves its cards as they lie at first, and what is in no drawer lies in no stack", () => {
        const { things } = arrange(12);
        putDrawersAsSaved(page);
        const levels = things.map((thing) => Number(thing.style.zIndex));
        expect(levels.slice(0, 3)).toEqual([10, 10, 10]);
        expect(levels.slice(3)).toEqual(
            [...levels.slice(3)].sort((a, b) => b - a),
        );
        const copy = page.cloneNode(true) as HTMLElement;
        putDrawersAsSaved(copy);
        expect(copy.outerHTML).toBe(page.outerHTML);
        things[5].setAttribute("data-in-drawer", "gone");
        putDrawersAsSaved(page);
        expect(things[5].className).toBe("bloom-canvas-element");
        expect(things[5].style.zIndex).toBe("");
    });
});

describe("the options of a drawer", () => {
    const kDefaults = {
        controls: "none",
        swipe: true,
        ends: "stack",
        rows: 1,
        use: "either",
        used: "leave",
        showsCards: true,
        background: "tray",
    } as const;
    function addPlainDrawer(activity = "drag-image-to-target") {
        makePage(activity);
        const drawer = addDrawer([0, 0, 300, 90]);
        drawer.removeAttribute("data-drawer-controls");
        drawer.removeAttribute("data-drawer-ends");
        return drawer;
    }

    test("are the defaults when it says nothing, and the defaults are not written", () => {
        const drawer = addPlainDrawer();
        expect(getDrawerOptions(drawer)).toEqual(kDefaults);
        const before = drawer.outerHTML;
        setDrawerOptions(drawer, kDefaults);
        expect(drawer.outerHTML).toBe(before);
        const others = {
            controls: "scrollbar",
            swipe: false,
            ends: "leave",
            rows: 3,
            use: "tap",
            used: "stay",
            showsCards: false,
            background: "none",
        } as const;
        setDrawerOptions(drawer, others);
        expect(getDrawerOptions(drawer)).toEqual(others);
    });

    test("where the reader chooses, a used item stays in its place unless the author says otherwise", () => {
        const drawer = addPlainDrawer("multiple-choice");
        expect(getDrawerOptions(drawer).used).toBe("stay");
        setDrawerOptions(drawer, { ...kDefaults, used: "leave" });
        expect(getDrawerOptions(drawer).used).toBe("leave");
    });

    test("never leave a phone with nothing to scroll with", () => {
        const drawer = addPlainDrawer();
        const options = { ...kDefaults, swipe: false, ends: "leave" } as const;
        setDrawerOptions(drawer, options);
        expect(getDrawerOptions(drawer).controls).toBe("buttons");
        setDrawerOptions(drawer, { ...options, ends: "stack" });
        expect(getDrawerOptions(drawer).controls).toBe("none");
        // Also when the HTML says it.
        drawer.setAttribute("data-drawer-ends", "leave");
        expect(getDrawerOptions(drawer).controls).toBe("buttons");
    });
});

test("a picture is a card as it says itself, or else as its drawer says, and keeps its look when it is taken out", () => {
    makePage("drag-image-to-target");
    const drawer = addDrawer([0, 0, 400, 100]);
    const [follows, plain, text] = ["1", "2", "3"].map((n) => addPiece(n, n));
    [follows, plain].forEach(
        (piece) =>
            (piece.innerHTML = '<div class="bloom-imageContainer"></div>'),
    );
    setShownAsCard(plain, false);
    putDrawersAsSaved(page);
    expect([follows, plain, text].map(isShownAsCard)).toEqual([
        true,
        false,
        false,
    ]);
    expect(follows.classList.contains("game-card")).toBe(true);
    // A card takes 9 more on each side.
    expect(placesOf([follows, plain]).map(([left]) => left)).toEqual([57, 138]);

    follows.removeAttribute("data-in-drawer");
    putDrawersAsSaved(page);
    expect(follows.classList.contains("game-card")).toBe(true);

    setDrawerOptions(drawer, {
        ...getDrawerOptions(drawer),
        showsCards: false,
    });
    follows.setAttribute("data-in-drawer", "d");
    setShownAsCard(plain, true);
    putDrawersAsSaved(page);
    expect([follows, plain].map(isShownAsCard)).toEqual([false, true]);
});
