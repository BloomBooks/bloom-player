import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
    forgetDragHint,
    kDragHintClass,
    startDragHint,
    stopDragHint,
} from "./dragHint";

beforeEach(() => {
    vi.stubGlobal("PointerEvent", Event); // which jsdom lacks
    vi.useFakeTimers();
    forgetDragHint();
});
afterEach(() => {
    stopDragHint();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
});

const giveSize = (piece: HTMLElement) =>
    Object.defineProperty(piece, "offsetWidth", { value: 60 });

// A page with a button and pieces, which have the sizes that jsdom does not give.
function makePage(id: string, pieces = ['<p id="words">one</p>']) {
    const page = document.createElement("div");
    page.id = id;
    const wrapper = document.createElement("div");
    wrapper.appendChild(page);
    page.innerHTML =
        `<button></button>` +
        pieces
            .map((html, i) => `<div data-draggable-id="${i}">${html}</div>`)
            .join("");
    document.body.appendChild(wrapper);
    const elements = Array.from(
        page.querySelectorAll<HTMLElement>("[data-draggable-id]"),
    );
    elements.forEach(giveSize);
    return { page, pieces: elements, button: page.querySelector("button")! };
}
const hintOn = (page: HTMLElement) => page.querySelector(`.${kDragHintClass}`);
const touch = (elt: Element) =>
    elt.dispatchEvent(new Event("pointerdown", { bubbles: true }));

describe("the hint that pieces can be dragged", () => {
    test("comes when the player has touched nothing for two seconds", () => {
        const { page } = makePage("first");
        startDragHint(page);
        vi.advanceTimersByTime(1900);
        expect(hintOn(page)).toBeNull();
        vi.advanceTimersByTime(200);
        expect(hintOn(page)).not.toBeNull();
    });

    test("the copy of the piece is not one that the game would count", () => {
        const { page } = makePage("first");
        startDragHint(page);
        vi.advanceTimersByTime(2100);
        expect(hintOn(page)!.textContent).toContain("one");
        expect(page.querySelectorAll("[data-draggable-id]").length).toBe(1);
        expect(page.querySelectorAll("#words").length).toBe(1);
    });

    test("stops at a touch anywhere, and comes back after another wait", () => {
        const { page, button } = makePage("first");
        startDragHint(page);
        vi.advanceTimersByTime(2100);
        touch(button);
        expect(hintOn(page)).toBeNull();
        vi.advanceTimersByTime(2100);
        expect(hintOn(page)).not.toBeNull();
    });

    test("never comes back in the book once the player has touched a piece", () => {
        const { page, pieces } = makePage("first");
        startDragHint(page);
        vi.advanceTimersByTime(2100);
        touch(pieces[0].firstElementChild!);
        expect(hintOn(page)).toBeNull();
        vi.advanceTimersByTime(5000);
        startDragHint(page);
        vi.advanceTimersByTime(5000);
        expect(hintOn(page)).toBeNull();
    });

    test("is only on the first page with pieces, until another book opens", () => {
        const noPieces = makePage("no-pieces", []);
        startDragHint(noPieces.page);
        vi.advanceTimersByTime(2100);
        const first = makePage("first");
        startDragHint(first.page);
        vi.advanceTimersByTime(2100);
        const second = makePage("second");
        startDragHint(second.page);
        vi.advanceTimersByTime(5000);
        expect(hintOn(first.page)).toBeNull(); // the player has left it
        expect(hintOn(second.page)).toBeNull();

        startDragHint(first.page);
        vi.advanceTimersByTime(2100);
        expect(hintOn(first.page)).not.toBeNull();

        forgetDragHint();
        startDragHint(second.page);
        vi.advanceTimersByTime(2100);
        expect(hintOn(first.page)).toBeNull();
        expect(hintOn(second.page)).not.toBeNull();
    });

    test("shows a piece without a video when there is one", () => {
        const { page } = makePage("first", ["<video></video>", "two"]);
        startDragHint(page);
        vi.advanceTimersByTime(2100);
        expect(hintOn(page)!.textContent).toContain("two");
        expect(hintOn(page)!.querySelector("video")).toBeNull();
    });

    test("knows a piece that a script added after play began", () => {
        const { page, pieces } = makePage("first");
        startDragHint(page);
        const added = pieces[0].cloneNode(true) as HTMLElement;
        page.appendChild(added);
        touch(added);
        vi.advanceTimersByTime(5000);
        expect(hintOn(page)).toBeNull();
    });

    test.each(["correct", "wrong", "solution"])(
        "does not show over a page in the state %s",
        (result) => {
            const { page, button } = makePage("first");
            startDragHint(page);
            page.parentElement!.classList.add(`drag-activity-${result}`);
            touch(button);
            vi.advanceTimersByTime(5000);
            expect(hintOn(page)).toBeNull();
        },
    );

    test("stops when a button is pressed with the keyboard", () => {
        const { page, button } = makePage("first");
        startDragHint(page);
        vi.advanceTimersByTime(2100);
        button.addEventListener("click", () =>
            page.parentElement!.classList.add("drag-activity-wrong"),
        );
        button.click(); // what Enter does; there is no pointerdown
        vi.advanceTimersByTime(5000);
        expect(hintOn(page)).toBeNull();
    });

    test("does not come in a browser where pieces cannot be dragged", () => {
        vi.unstubAllGlobals();
        const { page } = makePage("first");
        startDragHint(page);
        vi.advanceTimersByTime(5000);
        expect(hintOn(page)).toBeNull();
    });
});
