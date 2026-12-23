// The page-turn buttons lie over the page when the window has no room beside it. Each is much taller
// than the arrow that shows, so that turning the page takes no aim. These functions say what on a page
// a reader can press, so that the rest of the button can give way to it.

const kSmallThings = [
    ".game-choice",
    ".game-button",
    "[data-draggable-id]",
    "[data-sound]",
    // The words of an Order Words game, and the choices of older kinds of question pages.
    ".drag-item-order-sentence",
    ".checkbox-and-textbox-choice",
    ".player-button",
    "[href]",
    "[data-href]",
    "button",
    "input",
    "textarea",
    "select",
];

// These can fill most of a page: a video, and what a game's script works with, which may be the
// whole scene.
const kLargeThings = [
    ".bloom-videoContainer",
    "video",
    "audio",
    "[data-game-role]",
];

const kThings = [...kSmallThings, ...kLargeThings].join(",");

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

// What an arrow that shows must leave to the page, if it lies there under this point. A large thing
// has plenty of room beside the arrow, so there the arrow turns the page.
export function getThingUnderArrow(
    page: Element,
    x: number,
    y: number,
): HTMLElement | null {
    const top = getTopElementOfPage(page, x, y);
    if (!top || top.closest(".bloom-videoContainer")) return null;
    return top.closest<HTMLElement>(kSmallThings.join(","));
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
