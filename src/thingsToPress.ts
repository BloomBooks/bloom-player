// The page-turn buttons lie over the page when the window has no room beside it. Each is much taller
// than the arrow that shows, so that turning the page takes no aim. These functions say what on a page
// a reader can press, so that the rest of the button can give way to it.

// What a click presses.
const kClickableThings = [
    ".game-choice",
    ".game-button",
    "[data-sound]",
    // The choices of older kinds of question pages.
    ".checkbox-and-textbox-choice",
    ".player-button",
    "[href]",
    "[data-href]",
    "[data-game-button]",
    "button",
    "input",
    "textarea",
    "select",
].join(",");

const kThings = [
    kClickableThings,
    // What the reader drags: pieces, the words of an Order Words game, and the scrollbars that
    // scrolling.ts adds.
    "[data-draggable-id]",
    ".drag-item-order-sentence",
    ".nicescroll-rails",
    // A game plays its recorded text when the reader presses it.
    "[data-activity] .audio-sentence",
    ".bloom-videoContainer",
    "video",
    "audio",
    // What a game's script works with.
    "[data-game-role]",
].join(",");

// Whether the reader can press anything on the page. A page that holds an iframe activity has nothing
// that we can see.
export function hasThingsToPress(page: Element): boolean {
    return !!page.querySelector(kThings);
}

// How close to a thing, in screen pixels, a press still seems meant for it. This is more than the gap
// between the radio button of an answer and its text.
const kNearMiss = 12;

// Whether there is something to press on the page at this point, or so near it that the reader was
// probably aiming at it.
export function isThingToPressNear(
    page: Element,
    x: number,
    y: number,
): boolean {
    return [
        [0, 0],
        [-kNearMiss, 0],
        [kNearMiss, 0],
        [0, -kNearMiss],
        [0, kNearMiss],
    ].some(
        ([dx, dy]) =>
            !!getTopElementOfPage(page, x + dx, y + dy)?.closest(kThings),
    );
}

// What the visible arrow leaves the click to, if it lies there under this point. Over the rest the
// arrow turns the page: a video is far larger than the arrow, and a piece is dragged, which a click on
// the arrow cannot start.
export function getThingUnderArrow(
    page: Element,
    x: number,
    y: number,
): HTMLElement | null {
    const top = getTopElementOfPage(page, x, y);
    if (!top || top.closest(".bloom-videoContainer")) return null;
    return top.closest<HTMLElement>(kClickableThings);
}

// The element of the page that shows at this point, whatever of the player's own lies over it.
function getTopElementOfPage(
    page: Element,
    x: number,
    y: number,
): Element | undefined {
    return page.ownerDocument
        .elementsFromPoint(x, y)
        .find((e) => page.contains(e));
}
