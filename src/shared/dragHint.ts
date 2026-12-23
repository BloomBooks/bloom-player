// A hint for players who cannot read the instructions: a hand that holds a pale copy of one of the
// page's pieces and moves it a little in several directions, which shows that pieces can be dragged. It
// stays close to the piece, so that it does not seem to say where the piece goes.
//
// It shows on one page of a book, the first with pieces on which the player touches nothing for a while. It
// stops at any touch, and never comes back in that book once the player has touched a piece. gamePagePlay.ts
// calls it as play of a page begins and ends. This is shared with Bloom.

import { isResultShowing } from "./resultScreen";
import { makeSvgIcon } from "./svgIcon";

// Also the name of its movement.
export const kDragHintClass = "game-drag-hint";

const kWaitMs = 2000;

// A click too, because a button that is pressed with the keyboard gets no pointerdown.
const kTouches = ["pointerdown", "click"];

const kPieceSelector = "[data-draggable-id]";

// Material's "touch app", as a path in a 24 x 24 box. The tip of its finger is at (11.5, 9).
const kHandIcon =
    "M9 11.24V7.5a2.5 2.5 0 0 1 5 0v3.74c1.21-.81 2-2.18 2-3.74C16 5.01 13.99 3 11.5 3S7 5.01 7 7.5c0 1.56.79 2.93 2 3.74zm9.84 4.63l-4.54-2.26c-.17-.07-.35-.11-.54-.11H13v-6a1.5 1.5 0 0 0-3 0v10.74l-3.43-.72c-.08-.01-.15-.03-.24-.03-.31 0-.59.13-.79.33l-.79.8 4.94 4.94c.27.27.65.44 1.06.44h6.79c.75 0 1.33-.55 1.44-1.28l.75-5.27c.01-.07.02-.14.02-.2 0-.62-.38-1.16-.91-1.38z";
const kHandSize = 44;

// The page of this book that has the hint: its id, or the page itself when it has no id.
let pageWithHint: string | HTMLElement | undefined;
let hasPlayerTouchedPiece = false;
let stopCurrentHint: (() => void) | undefined;

// Another book has opened, which has a hint of its own.
export function forgetDragHint() {
    pageWithHint = undefined;
    hasPlayerTouchedPiece = false;
}

export function startDragHint(page: HTMLElement) {
    stopDragHint();
    // Without these events, as in Chrome 54 and iOS 12, no piece can be dragged.
    if (!("PointerEvent" in window)) return;
    const thisPage = page.id || page;
    if (hasPlayerTouchedPiece || (pageWithHint ?? thisPage) !== thisPage)
        return;

    let hint: HTMLElement | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hide = () => {
        clearTimeout(timer);
        hint?.remove();
    };
    const waitAndShow = () => {
        timer = setTimeout(() => {
            if (isResultShowing(page)) return;
            hint = showHint(page);
            if (hint) pageWithHint = thisPage;
        }, kWaitMs);
    };
    const handleTouch = (e: Event) => {
        hide();
        if ((e.target as Element).closest(kPieceSelector)) {
            hasPlayerTouchedPiece = true;
            stopDragHint();
        } else {
            waitAndShow();
        }
    };
    // Capture, because the pieces and the buttons can keep the event to themselves.
    kTouches.forEach((type) => page.addEventListener(type, handleTouch, true));
    stopCurrentHint = () => {
        hide();
        kTouches.forEach((type) =>
            page.removeEventListener(type, handleTouch, true),
        );
    };
    waitAndShow();
}

export function stopDragHint() {
    stopCurrentHint?.();
    stopCurrentHint = undefined;
}

// Puts the hand and the copy over the first piece that shows, and returns them in one element.
function showHint(page: HTMLElement): HTMLElement | undefined {
    const shown = Array.from(
        page.querySelectorAll<HTMLElement>(kPieceSelector),
    ).filter((piece) => piece.offsetWidth > 0);
    // A copy of a video would show nothing until it had loaded.
    const piece = shown.find((p) => !p.querySelector("video")) ?? shown[0];
    if (!piece) return undefined;

    const doc = piece.ownerDocument;
    const hint = doc.createElement("div");
    // bloom-ui keeps it out of anything Bloom saves.
    hint.classList.add(kDragHintClass, "bloom-ui");
    hint.setAttribute("aria-hidden", "true");
    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = piece;
    setStyles(hint, {
        position: "absolute",
        left: `${offsetLeft}px`,
        top: `${offsetTop}px`,
        width: `${offsetWidth}px`,
        height: `${offsetHeight}px`,
        // In front of the pieces, and out of the way of the player's finger.
        zIndex: "2000",
        pointerEvents: "none",
        animation: `${kDragHintClass} 3.8s ease-in-out infinite`,
    });

    const style = doc.createElement("style");
    style.textContent = getMovement(Math.min(offsetWidth, offsetHeight));
    hint.appendChild(style);
    hint.appendChild(copyOfPiece(piece));
    hint.appendChild(makeHand(doc, offsetWidth, offsetHeight));
    piece.parentElement!.appendChild(hint);
    return hint;
}

// Three movements: a little way to one side and up, across to the other side and down, and back; then a
// pause.
function getMovement(sizeOfPiece: number): string {
    const far = Math.round(Math.max(12, Math.min(30, sizeOfPiece * 0.4)));
    const at = (percent: number, x: number, y: number, opacity = 1) =>
        `${percent}% { transform: translate(${x}px, ${y}px); opacity: ${opacity}; }`;
    return `@keyframes ${kDragHintClass} {
        ${at(0, 0, 0, 0)}
        ${at(12, 0, 0)}
        ${at(32, far, -far / 2)}
        ${at(56, -far, far / 2)}
        ${at(72, 0, 0)}
        ${at(84, 0, 0, 0)}
        ${at(100, 0, 0, 0)}
    }`;
}

// What the piece looks like, without what makes it a piece: the game must not count the copy.
function copyOfPiece(piece: HTMLElement): HTMLElement {
    const copy = piece.cloneNode(true) as HTMLElement;
    [copy, ...Array.from(copy.querySelectorAll("*"))].forEach((elt) => {
        elt.removeAttribute("id");
        elt.removeAttribute("tabindex");
    });
    Array.from(copy.attributes)
        .filter(({ name }) => name.indexOf("data-") === 0)
        .forEach(({ name }) => copy.removeAttribute(name));
    setStyles(copy, {
        left: "0",
        top: "0",
        opacity: "0.6",
        // As the games stylesheet lays out a piece, by the attribute that the copy lacks.
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
    });
    return copy;
}

// The hand, with the tip of its finger on the lower part of the piece.
function makeHand(
    doc: Document,
    widthOfPiece: number,
    heightOfPiece: number,
): SVGElement {
    const hand = makeSvgIcon(doc, kHandIcon, kHandSize);
    setStyles(hand, {
        position: "absolute",
        left: `${widthOfPiece / 2 - (11.5 / 24) * kHandSize}px`,
        top: `${heightOfPiece * 0.6 - (9 / 24) * kHandSize}px`,
        fill: "#fff",
        stroke: "#222",
        strokeWidth: "1",
    });
    return hand;
}

const setStyles = (
    elt: HTMLElement | SVGElement,
    styles: Partial<CSSStyleDeclaration>,
) => Object.assign(elt.style, styles);
