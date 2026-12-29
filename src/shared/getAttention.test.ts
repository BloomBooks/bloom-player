import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { forgetDragHint, startDragHint, stopDragHint } from "./dragHint";
import {
    canBeDragged,
    kWaysToGetAttention,
    previewGettingAttention,
    startGettingAttention,
    stopGettingAttention,
} from "./getAttention";

// Each way, as far as it goes without a browser's animations: e2e/get-attention.spec.ts has the rest.

const kMoves = ["gentle-pulse", "strong-pulse", "wiggle"];
const kHands = ["tapping-hand", "dragging-hand"];

let page: HTMLElement;
let thing: HTMLElement;
let animations: { cancel: () => void }[];

beforeEach(() => {
    vi.stubGlobal("PointerEvent", MouseEvent); // which jsdom lacks
    vi.useFakeTimers();
    forgetDragHint();
    animations = [];
    document.body.innerHTML = `<div class="drag-activity-play"><div class="bloom-page"><div class="bloom-canvas">
        <div id="thing" data-draggable-id="a"><img /></div><button id="other"></button>
    </div></div></div>`;
    page = document.querySelector<HTMLElement>(".bloom-page")!;
    thing = document.getElementById("thing")!;
    // jsdom has no layout, and whatever has none counts as hidden.
    thing.getClientRects = () =>
        (thing.closest(".hides") ? [] : [{}]) as unknown as DOMRectList;
    Object.defineProperty(thing, "offsetWidth", { value: 60 });
    thing.animate = () => {
        const animation = {
            cancel: () => animations.splice(animations.indexOf(animation), 1),
        };
        animations.push(animation);
        return animation as unknown as Animation;
    };
});
afterEach(() => {
    stopGettingAttention(page);
    stopDragHint();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const hands = () => page.querySelectorAll(".game-hand").length;
// Whether the way shows now, after the time that a hand waits.
const shows = () => {
    vi.advanceTimersByTime(2100);
    return animations.length + hands() > 0;
};
const play = (value: string) => {
    thing.setAttribute("data-get-attention", value);
    startGettingAttention(page);
};
const pointer = (type: string, target: Element, x = 0) =>
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x }));
const tap = (target: Element, moved = 0) => {
    pointer("pointerdown", target);
    pointer("pointerup", target, moved);
};
// A MutationObserver hears of a change after the code that made it.
const settle = () => Promise.resolve();

describe.each([...kMoves, ...kHands])("%s", (value) => {
    test("shows in play until the reader taps the thing, and again when the page starts over", () => {
        play(value);
        expect(shows()).toBe(true);
        tap(document.getElementById("other")!);
        expect(shows()).toBe(true);
        tap(thing.firstElementChild!, 3);
        expect(shows()).toBe(false);
        startGettingAttention(page);
        expect(shows()).toBe(true);
        expect(animations.length + hands()).toBe(1);
    });

    test("stops for a key, but not for a swipe over it", () => {
        play(value);
        tap(thing, 60);
        expect(shows()).toBe(true);
        thing.dispatchEvent(
            new KeyboardEvent("keydown", { key: " ", bubbles: true }),
        );
        expect(shows()).toBe(false);
    });

    test("stops when the thing is dragged", async () => {
        play(value);
        thing.classList.add("bloom-ui-dragging");
        await settle();
        thing.classList.remove("bloom-ui-dragging");
        await settle();
        expect(shows()).toBe(false);
    });

    test.each(["itself", "something around it"])(
        "comes back when %s was hidden and shows again",
        async (what) => {
            play(value);
            tap(thing);
            const hide = (isHidden: boolean) => {
                if (what === "itself")
                    thing.style.display = isHidden ? "none" : "";
                else page.classList.toggle("hides", isHidden);
            };
            hide(true);
            await settle();
            expect(shows()).toBe(false);
            hide(false);
            await settle();
            expect(shows()).toBe(true);
        },
    );

    test("leaves nothing behind when play ends, and a copy of the page is cleaned while play goes on", async () => {
        const before = page.outerHTML.replace(
            'id="thing"',
            `id="thing" data-get-attention="${value}"`,
        );
        play(value);
        expect(shows()).toBe(true);
        const copy = page.cloneNode(true) as HTMLElement;
        stopGettingAttention(copy);
        expect(copy.querySelectorAll(".game-hand").length).toBe(0);
        expect(animations.length + hands()).toBe(1);

        stopGettingAttention(page);
        expect(shows()).toBe(false);
        thing.style.display = "none";
        await settle();
        thing.removeAttribute("style");
        await settle();
        expect(shows()).toBe(false);
        expect(page.querySelector("#thing")!.outerHTML).toBe(
            before
                .match(/<div id="thing".*?<\/div>/)![0]
                .replace(
                    /(id="thing") (data-get-attention="[^"]*") (data-draggable-id="a")/,
                    "$1 $3 $2",
                ),
        );
    });

    test("shows the author one round, which leaves nothing", () => {
        const { length } = document.body.innerHTML;
        thing.setAttribute("data-get-attention", value);
        previewGettingAttention(thing);
        expect(animations.length + hands()).toBe(1);
        // Another choice takes its place at once.
        thing.setAttribute("data-get-attention", "wiggle");
        previewGettingAttention(thing);
        expect([animations.length, hands()]).toEqual([1, 0]);
        thing.setAttribute("data-get-attention", value);
        previewGettingAttention(thing);
        vi.advanceTimersByTime(5000);
        expect(hands()).toBe(0);
        thing.removeAttribute("data-get-attention");
        previewGettingAttention(thing);
        expect(animations.length).toBe(0);
        expect(document.body.innerHTML.length).toBe(length);
    });
});

describe("a hand", () => {
    test.each(kHands)(
        "(%s) comes after two seconds without a touch, and goes at any",
        (value) => {
            play(value);
            vi.advanceTimersByTime(1900);
            expect(hands()).toBe(0);
            vi.advanceTimersByTime(200);
            expect(hands()).toBe(1);
            pointer("pointerdown", document.getElementById("other")!);
            expect(hands()).toBe(0);
        },
    );

    test("does not come over a result", () => {
        play("tapping-hand");
        page.parentElement!.classList.add("drag-activity-wrong");
        expect(shows()).toBe(false);
    });

    test("does not drag what can't be dragged", () => {
        thing.removeAttribute("data-draggable-id");
        expect(canBeDragged(thing)).toBe(false);
        play("dragging-hand");
        expect(shows()).toBe(false);
    });
});

test("an unknown value does nothing", () => {
    play("somersault");
    expect(shows()).toBe(false);
});

test("the hint that shows by itself leaves the page to what the author chose", () => {
    startDragHint(page);
    expect(shows()).toBe(true);
    thing.setAttribute("data-get-attention", "somersault");
    startDragHint(page);
    expect(shows()).toBe(true);
    thing.setAttribute("data-get-attention", "wiggle");
    startDragHint(page);
    expect(shows()).toBe(false);
});

test("the values are those that books have", () => {
    expect(kWaysToGetAttention.map((way) => way.value)).toEqual([
        ...kMoves,
        ...kHands,
    ]);
});
