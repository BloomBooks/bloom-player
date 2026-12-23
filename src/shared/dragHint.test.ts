import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
    forgetDragHint,
    kDragHintClass,
    startDragHint,
    stopDragHint,
} from "./dragHint";

beforeEach(() => {
    vi.useFakeTimers();
    forgetDragHint();
});
afterEach(() => {
    stopDragHint();
    vi.useRealTimers();
    document.body.innerHTML = "";
});

// A page with a button and pieces, which have the sizes that jsdom does not give.
function makePage(id: string, pieces = ['<p id="words">one</p>']) {
    const page = document.createElement("div");
    page.id = id;
    page.innerHTML =
        `<button></button>` +
        pieces
            .map((html, i) => `<div data-draggable-id="${i}">${html}</div>`)
            .join("");
    document.body.appendChild(page);
    const elements = Array.from(
        page.querySelectorAll<HTMLElement>("[data-draggable-id]"),
    );
    elements.forEach((e) =>
        ["offsetWidth", "offsetHeight"].forEach((side) =>
            Object.defineProperty(e, side, { value: 60, configurable: true }),
        ),
    );
    return { page, pieces: elements, button: page.querySelector("button")! };
}
const hintOn = (page: HTMLElement) => page.querySelector(`.${kDragHintClass}`);
const touch = (elt: Element) =>
    elt.dispatchEvent(new Event("pointerdown", { bubbles: true }));

describe("the hint that pieces can be dragged", () => {
    test("comes when the player has touched nothing for two seconds", () => {
        const { page, pieces } = makePage("first");
        startDragHint(page, pieces);
        vi.advanceTimersByTime(1900);
        expect(hintOn(page)).toBeNull();
        vi.advanceTimersByTime(200);
        expect(hintOn(page)).not.toBeNull();
    });

    test("the copy of the piece is not one that the game would count", () => {
        const { page, pieces } = makePage("first");
        startDragHint(page, pieces);
        vi.advanceTimersByTime(2100);
        expect(hintOn(page)!.textContent).toContain("one");
        expect(page.querySelectorAll("[data-draggable-id]").length).toBe(1);
        expect(page.querySelectorAll("#words").length).toBe(1);
    });

    test("stops at a touch anywhere, and comes back after another wait", () => {
        const { page, pieces, button } = makePage("first");
        startDragHint(page, pieces);
        vi.advanceTimersByTime(2100);
        touch(button);
        expect(hintOn(page)).toBeNull();
        vi.advanceTimersByTime(2100);
        expect(hintOn(page)).not.toBeNull();
    });

    test("never comes back in the book once the player has touched a piece", () => {
        const { page, pieces } = makePage("first");
        startDragHint(page, pieces);
        vi.advanceTimersByTime(2100);
        touch(pieces[0].firstElementChild!);
        expect(hintOn(page)).toBeNull();
        vi.advanceTimersByTime(5000);
        startDragHint(page, pieces);
        vi.advanceTimersByTime(5000);
        expect(hintOn(page)).toBeNull();
    });

    test("is only on the first page with pieces, until another book opens", () => {
        const noPieces = makePage("no-pieces", []);
        startDragHint(noPieces.page, noPieces.pieces);
        const first = makePage("first");
        startDragHint(first.page, first.pieces);
        const second = makePage("second");
        startDragHint(second.page, second.pieces);
        vi.advanceTimersByTime(5000);
        expect(hintOn(first.page)).toBeNull(); // the player has left it
        expect(hintOn(second.page)).toBeNull();

        startDragHint(first.page, first.pieces);
        vi.advanceTimersByTime(2100);
        expect(hintOn(first.page)).not.toBeNull();

        forgetDragHint();
        startDragHint(second.page, second.pieces);
        vi.advanceTimersByTime(2100);
        expect(hintOn(first.page)).toBeNull();
        expect(hintOn(second.page)).not.toBeNull();
    });

    test("shows a piece without a video when there is one", () => {
        const { page, pieces } = makePage("first", ["<video></video>", "two"]);
        startDragHint(page, pieces);
        vi.advanceTimersByTime(2100);
        expect(hintOn(page)!.textContent).toContain("two");
        expect(hintOn(page)!.querySelector("video")).toBeNull();
    });
});
