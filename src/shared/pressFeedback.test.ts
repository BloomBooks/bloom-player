import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
    kButtonsOfReader,
    kPressedAttribute,
    kShortestPress,
    listenForPresses,
} from "./pressFeedback";

beforeEach(() => {
    vi.useFakeTimers();
    listenForPresses(document, kButtonsOfReader);
});
afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
});

const press = (element: Element) =>
    element.dispatchEvent(
        new MouseEvent("pointerdown", { bubbles: true, button: 0 }),
    );

test.each([
    ["a level", `class="bloom-canvas-element bloom-canvas-button"`],
    ["a link", `class="bloom-canvas-element" data-href="#p"`],
    ["a sound", `class="bloom-canvas-element" data-sound="a.mp3"`],
    ["the X", `class="game-exit-button"`],
    ["a page arrow", `class="swiper-button-next"`],
    ["Check", `class="game-button"`],
    ["an answer", `class="bloom-canvas-element game-choice"`],
    ["what a script lets one tap", `data-game-role="a" style="cursor:pointer"`],
])("%s shows that it is pressed, until it is let go", (_, attributes) => {
    document.body.innerHTML = `<div ${attributes}><i></i></div>`;
    const button = document.body.firstElementChild!;
    expect(button.hasAttribute(kPressedAttribute)).toBe(false);

    press(button.firstElementChild!);
    vi.advanceTimersByTime(kShortestPress * 3);
    expect(button.hasAttribute(kPressedAttribute)).toBe(true);

    window.dispatchEvent(new Event("pointerup"));
    vi.advanceTimersByTime(kShortestPress);
    expect(button.hasAttribute(kPressedAttribute)).toBe(false);
});

test.each([
    ["a picture", `class="bloom-canvas-element"`],
    [
        "a piece with a sound",
        `class="bloom-canvas-element" data-sound="a.mp3" data-draggable-id="1"`,
    ],
    ["what a script lets one drag", `data-game-role="a" style="cursor:grab"`],
])("%s does not", (_, attributes) => {
    document.body.innerHTML = `<div ${attributes}></div>`;
    press(document.body.firstElementChild!);
    expect(document.querySelector(`[${kPressedAttribute}]`)).toBeNull();
});

test("a button that a script made does, until the script takes its hand cursor away", () => {
    document.body.innerHTML = `<div class="bloom-page"><button style="cursor:pointer">6</button></div>`;
    const button = document.querySelector("button")!;
    press(button);
    expect(button.hasAttribute(kPressedAttribute)).toBe(true);

    window.dispatchEvent(new Event("pointerup"));
    vi.advanceTimersByTime(kShortestPress);
    button.style.cursor = "default";
    press(button);
    expect(button.hasAttribute(kPressedAttribute)).toBe(false);
});

test.each([
    ["where the button was", 12, 1],
    ["beside the button", 5, 0],
])("a click %s, on what is behind it", (_, y, expected) => {
    document.body.innerHTML = `<div class="behind"><div class="bloom-canvas-element" data-href="#p"></div></div>`;
    const button = document.querySelector<HTMLElement>("[data-href]")!;
    const place = { left: 10, right: 90, top: 10, bottom: 50 } as DOMRect;
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue(place);
    const onClick = vi.fn();
    button.addEventListener("click", onClick);

    press(button);
    window.dispatchEvent(new Event("pointerup"));
    document.querySelector(".behind")!.dispatchEvent(
        new MouseEvent("click", {
            bubbles: true,
            detail: 1,
            clientX: 20,
            clientY: y,
        }),
    );
    expect(onClick).toHaveBeenCalledTimes(expected);
});
