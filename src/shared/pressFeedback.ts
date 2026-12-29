// Shows at once that the reader has pressed a button of a game page: Check, Try Again, Show Answer, Next or Play again, or an arrow or a stack of cards of a drawer
// (that also in Bloom's editor). The stylesheet of the games says how that looks, by data-pressed. This is shared with Bloom.

import { kDrawerControlClass } from "./gameDrawer";
import { kWaitingAttribute } from "./doubleTap";
import { kTouchSlop } from "./drawerGesture";

export const kPressedAttribute = "data-pressed";
// A tap can be over before the screen has shown anything of it. So a press shows for at least this long, in milliseconds.
export const kShortestPress = 140;

// What it can press. The scrollbar of a drawer is no button: its thumb goes along with the pointer.
const kPressable = `button.${kDrawerControlClass}, .game-button`;

const pages = new WeakSet<Document>();

// Listens for presses in the whole document, for good. It listens before anything else, because gameDrawerPlay.ts keeps to itself what goes down on a stack.
export function listenForPresses(doc: Document) {
    const view = doc.defaultView;
    if (!view || pages.has(doc)) return;
    pages.add(doc);
    let pressed:
        | { button: Element; time: number; x: number; y: number }
        | undefined;

    const press = (target: EventTarget | null, x = 0, y = 0) => {
        const button = (target as Element | null)?.closest?.(kPressable);
        // An arrow at its end has nothing to give, nor has Check while it waits for an answer.
        if (
            !button ||
            button.getAttribute("aria-disabled") === "true" ||
            button.hasAttribute(kWaitingAttribute) ||
            (button as HTMLButtonElement).disabled
        ) {
            return;
        }
        release();
        pressed = { button, time: performance.now(), x, y };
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
                release();
            }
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
