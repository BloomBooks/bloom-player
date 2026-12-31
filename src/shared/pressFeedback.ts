// Shows at once that the reader has pressed a button of a game page: Check, Try Again, Show Answer, Next or Play again, or an arrow or a stack of cards of a drawer
// (that also in Bloom's editor). In bloom-player, also any other button of a book (kButtonsOfReader). The stylesheets say how that looks, by data-pressed. This is shared with Bloom.

import { kDrawerControlClass } from "./gameDrawer";
import { kGameExitButtonClass } from "./gameExitButton";
import { kWaitingAttribute } from "./doubleTap";
import { kTouchSlop } from "./drawerGesture";

export const kPressedAttribute = "data-pressed";
// A tap can be over before the screen has shown anything of it. So a press shows for at least this long, in milliseconds.
export const kShortestPress = 140;

// What it can press. The scrollbar of a drawer is no button: its thumb goes along with the pointer.
const kPressable = `button.${kDrawerControlClass}, .game-button`;

// What the script of a game makes or works with. It acts as a button only while its cursor is a hand: a script sets another
// cursor on an answer that has been tried, or on a piece to drag.
const kPartsOfScript = ".bloom-page button, [data-game-role]";

// What else acts as a button for the reader of a book. Only bloom-player asks for these: in Bloom's editor, a press on one of
// them selects it. (A button of a grid of books has its own look when pressed. A piece to drag has its own too.)
export const kButtonsOfReader = [
    ".bloom-canvas-button",
    ".bloom-canvas-element[data-href]",
    ".bloom-canvas-element[data-sound]:not([data-draggable-id])",
    ".bloom-change-page-button",
    ".game-choice",
    kPartsOfScript,
    `.${kGameExitButtonClass}`,
    ".swiper-button-prev",
    ".swiper-button-next",
].join(",");

const pages = new WeakSet<Document>();

// Listens for presses in the whole document, for good. Only the first call for a document counts, and it can add things to press. It listens before anything else, because gameDrawerPlay.ts keeps to itself what goes down on a stack.
export function listenForPresses(doc: Document, alsoPressable?: string) {
    const view = doc.defaultView;
    if (!view || pages.has(doc)) return;
    pages.add(doc);
    const pressable = alsoPressable
        ? `${kPressable},${alsoPressable}`
        : kPressable;
    let pressed:
        | { button: Element; time: number; x: number; y: number }
        | undefined;
    // The last press, and where its button was before it went down. Not after the pointer has moved on.
    let lastPress:
        | { button: Element; target: Element; place: DOMRect }
        | undefined;

    const press = (target: EventTarget | null, x = 0, y = 0) => {
        lastPress = undefined;
        const button = (target as Element | null)?.closest?.(pressable);
        // An arrow at its end has nothing to give, nor has Check while it waits for an answer.
        if (
            !button ||
            button.getAttribute("aria-disabled") === "true" ||
            button.hasAttribute(kWaitingAttribute) ||
            (button as HTMLButtonElement).disabled ||
            (button.matches(kPartsOfScript) &&
                !button.matches(kPressable) &&
                view.getComputedStyle(button).cursor !== "pointer")
        ) {
            return;
        }
        release();
        pressed = { button, time: performance.now(), x, y };
        lastPress = {
            button,
            target: target as Element,
            place: button.getBoundingClientRect(),
        };
        // Again, when it still shows the press before this one.
        button.removeAttribute(kPressedAttribute);
        button.setAttribute(kPressedAttribute, `${pressed.time}`);
    };
    const release = () => {
        if (!pressed) return;
        const { button, time } = pressed;
        pressed = undefined;
        setTimeout(
            () => {
                if (button.getAttribute(kPressedAttribute) === `${time}`) {
                    button.removeAttribute(kPressedAttribute);
                }
            },
            Math.max(0, kShortestPress - (performance.now() - time)),
        );
    };

    view.addEventListener(
        "pointerdown",
        (e) => {
            if (e.button === 0 && e.isPrimary !== false) {
                press(e.target, e.clientX, e.clientY);
            }
        },
        true,
    );
    // A pointer that goes on from there scrolls the row.
    view.addEventListener(
        "pointermove",
        (e) => {
            if (
                pressed &&
                Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) >
                    kTouchSlop
            ) {
                lastPress = undefined;
                release();
            }
        },
        true,
    );
    // A button that goes down leaves its upper edge. The browser sends a click there to what is behind the button, but the reader
    // meant the button.
    view.addEventListener(
        "click",
        (e) => {
            const last = lastPress;
            lastPress = undefined;
            if (
                !last ||
                e.detail === 0 || // made by the keyboard or by code
                last.button.contains(e.target as Element) ||
                e.clientX < last.place.left ||
                e.clientX > last.place.right ||
                e.clientY < last.place.top ||
                e.clientY > last.place.bottom
            ) {
                return;
            }
            e.preventDefault();
            e.stopImmediatePropagation();
            last.target.dispatchEvent(
                new MouseEvent("click", {
                    bubbles: true,
                    cancelable: true,
                    detail: e.detail,
                    clientX: e.clientX,
                    clientY: e.clientY,
                }),
            );
        },
        true,
    );
    ["pointerup", "pointercancel", "keyup", "blur"].forEach((name) =>
        view.addEventListener(name, release, true),
    );
    view.addEventListener(
        "keydown",
        (e) => {
            if ((e.key === "Enter" || e.key === " ") && !e.repeat) {
                press(e.target);
            }
        },
        true,
    );
}
