// A hint for players who cannot read the instructions: a hand that holds a pale copy of one of the
// page's pieces and moves it a little in several directions, which shows that pieces can be dragged. It
// stays close to the piece, so that it does not seem to say where the piece goes.
//
// It shows on one page of a book, the first with pieces on which the player touches nothing for a while. It
// stops at any touch, and never comes back in that book once the player has touched a piece. It does not show on a page whose author chose something else (getAttention.ts). gamePagePlay.ts
// calls it as play of a page begins and ends. This is shared with Bloom.

import { isInDrawer, isWhollyInSight } from "./gameDrawerPlay";
import { showDraggingHand } from "./gameHands";
import { doesAnythingGetAttention } from "./getAttention";
import { isResultShowing } from "./resultScreen";

export const kDragHintClass = "game-drag-hint";

const kWaitMs = 2000;

// A click too, because a button that is pressed with the keyboard gets no pointerdown.
const kTouches = ["pointerdown", "click"];

const kPieceSelector = "[data-draggable-id]";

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
    // The author has chosen what this page shows.
    if (doesAnythingGetAttention(page)) return;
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
        const piece = (e.target as Element).closest<HTMLElement>(
            kPieceSelector,
        );
        // A finger on a piece in a drawer may only scroll the drawer.
        if (piece && !(e.isTrusted && isInDrawer(piece))) {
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

// Puts the hand over the first piece that shows.
function showHint(page: HTMLElement): HTMLElement | undefined {
    const shown = Array.from(
        page.querySelectorAll<HTMLElement>(kPieceSelector),
    ).filter((piece) => piece.offsetWidth > 0 && isWhollyInSight(piece));
    // A copy of a video would show nothing until it had loaded.
    const piece = shown.find((p) => !p.querySelector("video")) ?? shown[0];
    return piece && showDraggingHand(piece, { className: kDragHintClass });
}
