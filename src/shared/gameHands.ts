// A hand that shows the reader of a game page what to do with something: drag it, or tap it. It lies in front of the page and lets every touch through. The hint on the first drag
// page of a book (dragHint.ts) and "Get attention" (getAttention.ts) show it. This is shared with Bloom.

import { getDrawerOf, isUprightDrawer, getBoxOf } from "./gameDrawer";
import { getShownPlaceOf } from "./gameDrawerPlay";
import { makeSvgIcon } from "./svgIcon";

// On everything that is here for a hand.
export const kHandClass = "game-hand";

// Material's "touch app", as a path in a 24 x 24 box. The tip of its finger is at (11.5, 9).
const kHandIcon =
    "M9 11.24V7.5a2.5 2.5 0 0 1 5 0v3.74c1.21-.81 2-2.18 2-3.74C16 5.01 13.99 3 11.5 3S7 5.01 7 7.5c0 1.56.79 2.93 2 3.74zm9.84 4.63l-4.54-2.26c-.17-.07-.35-.11-.54-.11H13v-6a1.5 1.5 0 0 0-3 0v10.74l-3.43-.72c-.08-.01-.15-.03-.24-.03-.31 0-.59.13-.79.33l-.79.8 4.94 4.94c.27.27.65.44 1.06.44h6.79c.75 0 1.33-.55 1.44-1.28l.75-5.27c.01-.07.02-.14.02-.2 0-.62-.38-1.16-.91-1.38z";
const kHandSize = 44;
const kTip = { x: (11.5 / 24) * kHandSize, y: (9 / 24) * kHandSize };

export type HandOptions = {
    // Goes on the hand's element too.
    className?: string;
    // Shows its movement once, or stands still. Otherwise it goes on until it is removed.
    movement?: "once" | "none";
};

// How long one round of each takes, in milliseconds.
export const kDragRound = 3800;
export const kTapRound = 2600;

let count = 0;

// Puts a hand over the thing, with a pale copy of it, and moves both a little in several directions. It stays close to the thing, so that it does not seem to say where the thing goes.
export function showDraggingHand(
    thing: HTMLElement,
    options: HandOptions = {},
): HTMLElement {
    const { offsetWidth, offsetHeight } = thing;
    const hand = makeHandOver(thing, options);
    addMovement(
        hand,
        hand,
        getDragMovement(
            Math.min(offsetWidth, offsetHeight),
            getWayOutOfDrawer(thing),
        ),
        kDragRound,
        options,
    );
    hand.appendChild(copyOf(thing));
    hand.appendChild(makeHand(thing));
    thing.parentElement!.appendChild(hand);
    return hand;
}

// Puts a hand over the thing that comes to it, taps it, and goes away a little.
export function showTappingHand(
    thing: HTMLElement,
    options: HandOptions = {},
): HTMLElement {
    const over = makeHandOver(thing, options);
    const { x, y } = getTipOf(thing);
    const doc = thing.ownerDocument;
    const ring = doc.createElement("div");
    setStyles(ring, {
        position: "absolute",
        left: `${x - 18}px`,
        top: `${y - 18}px`,
        width: "36px",
        height: "36px",
        boxSizing: "border-box",
        border: "3px solid #fff",
        borderRadius: "50%",
        boxShadow: "0 0 0 1.5px #222, inset 0 0 0 1.5px #222",
        opacity: "0",
    });
    const hand = makeHand(thing);
    // It presses with the tip of its finger.
    hand.style.transformOrigin = `${kTip.x}px ${kTip.y}px`;
    addMovement(over, ring, kRingMovement, kTapRound, options);
    addMovement(over, hand, kTapMovement, kTapRound, options);
    over.appendChild(ring);
    over.appendChild(hand);
    thing.parentElement!.appendChild(over);
    return over;
}

// The hand comes from below, taps, waits, taps once more and goes.
const kTapMovement = `
    0% { transform: translate(16px, 22px); opacity: 0; }
    12% { transform: translate(16px, 22px); opacity: 1; }
    26% { transform: translate(0, 0); }
    32% { transform: scale(0.84); }
    40% { transform: translate(3px, 4px); }
    50% { transform: translate(3px, 4px); }
    56% { transform: scale(0.84); }
    66% { transform: translate(0, 0); opacity: 1; }
    82%, 100% { transform: translate(16px, 22px); opacity: 0; }`;
// What the taps make.
const kRingMovement = `
    0%, 31% { transform: scale(0.3); opacity: 0; }
    33% { transform: scale(0.4); opacity: 0.9; }
    41% { transform: scale(1); opacity: 0.8; }
    48% { transform: scale(1.3); opacity: 0; }
    54% { transform: scale(0.3); opacity: 0; }
    57% { transform: scale(0.4); opacity: 0.9; }
    65% { transform: scale(1); opacity: 0.8; }
    73%, 100% { transform: scale(1.3); opacity: 0; }`;

// Three movements: a little way to one side and up, across to the other side and down, and back; then a
// pause. From a drawer, where a move to the side would scroll it: straight out, a little back, and home.
function getDragMovement(
    sizeOfThing: number,
    wayOut: { x: number; y: number } | undefined,
): string {
    const far = Math.round(Math.max(12, Math.min(30, sizeOfThing * 0.4)));
    const [first, second] = wayOut
        ? [
              { x: wayOut.x * far * 1.5, y: wayOut.y * far * 1.5 },
              { x: wayOut.x * far, y: wayOut.y * far },
          ]
        : [
              { x: far, y: -far / 2 },
              { x: -far, y: far / 2 },
          ];
    const at = (percent: number, x: number, y: number, opacity = 1) =>
        `${percent}% { transform: translate(${x}px, ${y}px); opacity: ${opacity}; }`;
    return `
        ${at(0, 0, 0, 0)}
        ${at(12, 0, 0)}
        ${at(32, first.x, first.y)}
        ${at(56, second.x, second.y)}
        ${at(72, 0, 0)}
        ${at(84, 0, 0, 0)}
        ${at(100, 0, 0, 0)}`;
}

// The way that a thing comes out of the drawer that it is in: toward the middle of the page.
function getWayOutOfDrawer(
    thing: HTMLElement,
): { x: number; y: number } | undefined {
    const drawer = getDrawerOf(thing);
    if (!drawer) return undefined;
    const { left, top, width, height } = getBoxOf(drawer);
    const canvas = drawer.parentElement!;
    return isUprightDrawer(drawer)
        ? { x: left + width / 2 < canvas.offsetWidth / 2 ? 1 : -1, y: 0 }
        : { x: 0, y: top + height / 2 < canvas.offsetHeight / 2 ? 1 : -1 };
}

function makeHandOver(thing: HTMLElement, options: HandOptions): HTMLElement {
    const hand = thing.ownerDocument.createElement("div");
    // bloom-ui keeps it out of anything Bloom saves.
    hand.className = `${kHandClass} bloom-ui ${options.className ?? ""}`.trim();
    hand.setAttribute("aria-hidden", "true");
    const { x, y } = getShownPlaceOf(thing);
    setStyles(hand, {
        position: "absolute",
        left: `${x}px`,
        top: `${y}px`,
        width: `${thing.offsetWidth}px`,
        height: `${thing.offsetHeight}px`,
        // In front of the pieces, and out of the way of the reader's finger.
        zIndex: "2000",
        pointerEvents: "none",
    });
    return hand;
}

// The style goes away with the whole.
function addMovement(
    whole: HTMLElement,
    elt: HTMLElement | SVGElement,
    keyframes: string,
    round: number,
    { movement }: HandOptions,
) {
    if (movement === "none") return;
    // Two hands on a page can move differently.
    const name = `${kHandClass}-${++count}`;
    const style = whole.ownerDocument.createElement("style");
    style.textContent = `@keyframes ${name} {${keyframes}}`;
    whole.appendChild(style);
    elt.style.animation = `${name} ${round}ms ease-in-out ${movement === "once" ? "1 both" : "infinite"}`;
}

// What the thing looks like, without what makes it a piece: the game must not count the copy.
function copyOf(thing: HTMLElement): HTMLElement {
    const copy = thing.cloneNode(true) as HTMLElement;
    [copy, ...Array.from(copy.querySelectorAll("*"))].forEach((elt) => {
        elt.removeAttribute("id");
        elt.removeAttribute("tabindex");
    });
    Array.from(copy.attributes)
        .filter(({ name }) => name.indexOf("data-") === 0)
        .forEach(({ name }) => copy.removeAttribute(name));
    copy.style.removeProperty("translate");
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

// Where on the thing the finger is: in the middle, somewhat low, or as far up and to the left as it takes for the whole hand to be on the page.
function getTipOf(thing: HTMLElement): { x: number; y: number } {
    const { x, y } = getShownPlaceOf(thing);
    const { offsetWidth, offsetHeight, parentElement } = thing;
    const canvas = parentElement!;
    const place = { x: offsetWidth / 2, y: offsetHeight * 0.6 };
    if (!canvas.offsetWidth) return place;
    const most = {
        x: canvas.offsetWidth - x - (kHandSize - kTip.x),
        y: canvas.offsetHeight - y - (kHandSize - kTip.y),
    };
    return {
        x: Math.max(4, Math.min(place.x, most.x)),
        y: Math.max(4, Math.min(place.y, most.y)),
    };
}

function makeHand(thing: HTMLElement): SVGElement {
    const { x, y } = getTipOf(thing);
    const hand = makeSvgIcon(thing.ownerDocument, kHandIcon, kHandSize);
    setStyles(hand, {
        position: "absolute",
        left: `${x - kTip.x}px`,
        top: `${y - kTip.y}px`,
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
