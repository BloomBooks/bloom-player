// "Get attention": the author of a game page picks a way in which something invites the reader to tap or drag it, such as a pulse, a wiggle or a hand. It is only how the thing
// looks: a tap or a drag does what it does anyway. docs/scripted-games/get-attention.md in Bloom's repo describes the HTML. This is shared with Bloom.
//
// Every way starts when play starts, stops when the reader taps or drags the thing, and starts again when the thing has been hidden and shows again, or the page starts
// over. The movements are animations of CSS scale and rotate that leave no trace in the HTML, so the thing's left, top, width and transform stay what they are.

import { getDrawerOf, getDrawerOptions } from "./gameDrawer";
import { isWhollyInSight } from "./gameDrawerPlay";
import { kTouchSlop } from "./drawerGesture";
import {
    kDragRound,
    kHandClass,
    kTapRound,
    showDraggingHand,
    showTappingHand,
} from "./gameHands";
import { isResultShowing } from "./resultScreen";

export const kGetAttentionAttribute = "data-get-attention";

// Shows it, for ever or for one round, and returns what ends it.
type Way = {
    value: string;
    // Whether it says that the thing can be dragged.
    isAboutDragging?: boolean;
    // Whether the thing itself moves, and no hand comes.
    isMovement?: boolean;
    start: (thing: HTMLElement) => () => void;
    preview: (thing: HTMLElement) => () => void;
};

const move = (value: string, keyframes: Keyframe[], duration: number): Way => ({
    value,
    isMovement: true,
    // Not at once, so that the page has settled.
    start: (thing) =>
        animate(thing, keyframes, {
            duration,
            delay: 400,
            iterations: Infinity,
        }),
    preview: (thing) => animate(thing, keyframes, { duration }),
});

const kEase = "ease-in-out";
const kGentle: Keyframe[] = [
    { scale: 1, easing: kEase },
    { scale: 1.05, easing: kEase },
    { scale: 1 },
];
const kHeartbeat: Keyframe[] = [
    { scale: 1, easing: "ease-out", offset: 0 },
    { scale: 1.15, easing: kEase, offset: 0.12 },
    { scale: 1.02, easing: "ease-out", offset: 0.26 },
    { scale: 1.1, easing: kEase, offset: 0.38 },
    { scale: 1, offset: 0.62 },
    { scale: 1, offset: 1 },
];
const kShake: Keyframe[] = [
    { rotate: "0deg", easing: kEase, offset: 0 },
    { rotate: "-8deg", easing: kEase, offset: 0.05 },
    { rotate: "8deg", easing: kEase, offset: 0.11 },
    { rotate: "-6deg", easing: kEase, offset: 0.17 },
    { rotate: "4deg", easing: kEase, offset: 0.22 },
    { rotate: "0deg", offset: 0.27 },
    { rotate: "0deg", offset: 1 },
];

// All the ways, in the order in which the author sees them.
export const kWaysToGetAttention: readonly Way[] = [
    move("gentle-pulse", kGentle, 2000),
    move("strong-pulse", kHeartbeat, 1400),
    move("wiggle", kShake, 3000),
    {
        value: "tapping-hand",
        start: (thing) => showHandAfterWaiting(thing, showTappingHand),
        preview: (thing) =>
            showForOneRound(
                showTappingHand(thing, { movement: "once" }),
                kTapRound,
            ),
    },
    {
        value: "dragging-hand",
        isAboutDragging: true,
        start: (thing) => showHandAfterWaiting(thing, showDraggingHand),
        preview: (thing) =>
            showForOneRound(
                showDraggingHand(thing, { movement: "once" }),
                kDragRound,
            ),
    },
];

const isStill = (thing: HTMLElement): boolean =>
    !!thing.ownerDocument.defaultView?.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
    ).matches;

function animate(
    thing: HTMLElement,
    keyframes: Keyframe[],
    timing: KeyframeAnimationOptions,
): () => void {
    let animation: Animation | undefined;
    if (isStill(thing)) {
        // A soft glow in the color of the theme's buttons, which stays as it is.
        const color =
            thing.ownerDocument
                .defaultView!.getComputedStyle(thing)
                .getPropertyValue("--game-control-button-bg-color")
                .trim() || "#5f6368";
        const filter = `drop-shadow(0 0 4px ${color}) drop-shadow(0 0 8px ${color})`;
        animation = thing.animate?.([{ filter }, { filter }], timing);
    } else {
        animation = thing.animate?.(keyframes, timing);
    }
    return () => animation?.cancel();
}

function showForOneRound(hand: HTMLElement, round: number): () => void {
    const timer = setTimeout(() => hand.remove(), round);
    return () => {
        clearTimeout(timer);
        hand.remove();
    };
}

// ---------- the hands ----------

const kWaitMs = 2000;

// The hand comes when the reader has touched nothing on the page for a while, and goes at any touch. It does not show over a result, nor over a thing that its drawer does not show.
function showHandAfterWaiting(
    thing: HTMLElement,
    show: typeof showTappingHand,
): () => void {
    const page = thing.closest<HTMLElement>(".bloom-page") ?? thing;
    let hand: HTMLElement | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const waitAndShow = () => {
        clearTimeout(timer);
        hand?.remove();
        timer = setTimeout(() => {
            if (isResultShowing(page) || !isWhollyInSight(thing)) return;
            hand = show(
                thing,
                isStill(thing) ? { movement: "none" } : undefined,
            );
        }, kWaitMs);
    };
    // Capture, because the pieces and the buttons can keep the event to themselves. A click too, because a button that is pressed with the keyboard gets no pointerdown.
    const touches = ["pointerdown", "pointerup", "click", "wheel"];
    touches.forEach((type) =>
        page.addEventListener(type, waitAndShow, {
            capture: true,
            passive: true,
        }),
    );
    waitAndShow();
    return () => {
        clearTimeout(timer);
        hand?.remove();
        touches.forEach((type) =>
            page.removeEventListener(type, waitAndShow, true),
        );
    };
}

// ---------- the attribute ----------

const getWay = (thing: Element): Way | undefined => {
    const value = thing.getAttribute(kGetAttentionAttribute);
    return kWaysToGetAttention.find((way) => way.value === value);
};

// Moves something that has no attribute of its own, such as a button of the page, in one of the ways that are movements. Any other value does nothing. Returns what ends it.
export function startMoving(elt: HTMLElement, value: string): () => void {
    const way = kWaysToGetAttention.find(
        (w) => w.value === value && w.isMovement,
    );
    return way ? way.start(elt) : () => {};
}

// Whether the reader can drag it: a piece, or something in a drawer that lets its items be dragged.
export function canBeDragged(thing: HTMLElement): boolean {
    if (thing.hasAttribute("data-draggable-id")) return true;
    const drawer = getDrawerOf(thing);
    return !!drawer && getDrawerOptions(drawer).use !== "tap";
}

const getThingsWithWay = (page: HTMLElement): HTMLElement[] =>
    Array.from(
        page.querySelectorAll<HTMLElement>(`[${kGetAttentionAttribute}]`),
    ).filter((thing) => {
        const way = getWay(thing);
        return !!way && (!way.isAboutDragging || canBeDragged(thing));
    });

export const doesAnythingGetAttention = (page: HTMLElement): boolean =>
    getThingsWithWay(page).length > 0;

// ---------- play ----------

type InPlay = {
    // Starts everything again that the reader has stopped.
    restart: () => void;
    stop: () => void;
};
const pagesInPlay = new WeakMap<HTMLElement, InPlay>();

// Call it when play starts, and when the page starts over.
export function startGettingAttention(page: HTMLElement) {
    const inPlay = pagesInPlay.get(page);
    if (inPlay) {
        inPlay.restart();
        return;
    }
    const things = getThingsWithWay(page);
    if (things.length > 0) pagesInPlay.set(page, showOnPage(page, things));
}

// Ends all of it, on a page that is being played or on a copy of one.
export function stopGettingAttention(page: HTMLElement) {
    pagesInPlay.get(page)?.stop();
    pagesInPlay.delete(page);
    page.querySelectorAll(`.${kHandClass}`).forEach((hand) => hand.remove());
}

function showOnPage(page: HTMLElement, things: HTMLElement[]): InPlay {
    const view = page.ownerDocument.defaultView!;
    // What ends it on each thing that shows it now.
    const running = new Map<HTMLElement, () => void>();
    const hidden = new Set<HTMLElement>();
    const start = (thing: HTMLElement) => {
        running.get(thing)?.();
        running.set(thing, getWay(thing)!.start(thing));
    };
    const stop = (thing: HTMLElement) => {
        running.get(thing)?.();
        running.delete(thing);
    };
    // What is hidden starts from its beginning when it shows.
    const noteWhatIsHidden = () => {
        things.forEach((thing) => {
            if (isHidden(thing)) {
                stop(thing);
                hidden.add(thing);
            } else if (hidden.delete(thing)) {
                start(thing);
            } else if (thing.classList.contains("bloom-ui-dragging")) {
                stop(thing);
            }
        });
    };

    const find = (target: EventTarget | null) =>
        things.find((thing) => thing.contains(target as Node | null));
    let down: { thing: HTMLElement; x: number; y: number } | undefined;
    const handleDown = (e: PointerEvent) => {
        const thing = find(e.target);
        down = thing && { thing, x: e.clientX, y: e.clientY };
    };
    const handleUp = (e: PointerEvent) => {
        if (!down) return;
        const { thing, x, y } = down;
        down = undefined;
        // Farther than that, it was no tap: the reader has scrolled a drawer, or dragged the thing, which its class says.
        if (Math.hypot(e.clientX - x, e.clientY - y) <= kTouchSlop) stop(thing);
    };
    const handleKey = (e: KeyboardEvent) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        const thing = find(e.target);
        if (thing) stop(thing);
    };
    // On the window, because the page's own listeners keep some of these events to themselves.
    view.addEventListener("pointerdown", handleDown, true);
    view.addEventListener("pointerup", handleUp, true);
    view.addEventListener("keydown", handleKey, true);
    const observer = new MutationObserver(noteWhatIsHidden);
    // A result screen hides things by a class around the page.
    observer.observe(page.parentElement ?? page, {
        attributes: true,
        attributeFilter: ["style", "class", "hidden"],
        subtree: true,
    });

    const restart = () => {
        hidden.clear();
        things.forEach(start);
        noteWhatIsHidden();
    };
    restart();
    return {
        restart,
        stop: () => {
            view.removeEventListener("pointerdown", handleDown, true);
            view.removeEventListener("pointerup", handleUp, true);
            view.removeEventListener("keydown", handleKey, true);
            observer.disconnect();
            Array.from(running.keys()).forEach(stop);
        },
    };
}

function isHidden(thing: HTMLElement): boolean {
    const style = thing.ownerDocument.defaultView!.getComputedStyle(thing);
    return (
        style.display === "none" ||
        style.visibility === "hidden" ||
        // Something around it is.
        thing.getClientRects().length === 0
    );
}

// ---------- the editor ----------

let endPreview: (() => void) | undefined;

// Shows the author one round of what the reader will see. Nothing of it stays on the page, and a page that is saved meanwhile does not have it.
export function previewGettingAttention(thing: HTMLElement) {
    endPreview?.();
    endPreview = getWay(thing)?.preview(thing);
}
