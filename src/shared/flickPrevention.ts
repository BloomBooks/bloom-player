// Keeps the end of a drag on a game page from being a flick, whichever code moves the element.
//
// When a finger lifts while it is still moving, Chrome starts the scrolling that a flick gives, even
// on an element whose touch-action is none and which scrolls nothing. For about half a second Chrome
// then takes the next tap as the one that stops the scrolling, and the page gets no click: Check
// looks dead right after a quick drag. A touch whose moves are prevented starts no flick.
//
// An element that takes a touch drag has touch-action none, because without it the browser takes the
// drag for itself. So these functions prevent the moves of a touch only where the browser already
// scrolls nothing: a box that the browser scrolls keeps its scrolling. (NiceScroll, which scrolls the
// text boxes that are too full, gives them touch-action none, and scrolls them from pointer events,
// which this does not affect. Swiper turns the page whether or not a move was prevented.)

// Prevents touchmove, not touchstart, because a tap must still give a click, which plays the sound
// of an element that has data-sound.
export const preventFlick = (e: TouchEvent) => {
    if (e.cancelable) e.preventDefault();
};

// Not passive, though it prevents nothing itself: Chrome may otherwise not wait for the listener
// that this adds, and would then ignore what that prevents.
const touchStartOptions = { capture: true, passive: false };

export function preventFlicksOnPage(page: HTMLElement): void {
    // Adding the same listener again does nothing.
    page.addEventListener("touchstart", watchTouch, touchStartOptions);
}

export function stopPreventingFlicksOnPage(page: HTMLElement): void {
    page.removeEventListener("touchstart", watchTouch, touchStartOptions);
}

function watchTouch(e: TouchEvent) {
    const touched = e.target as HTMLElement;
    if (!isTouchActionNone(touched, e.currentTarget as HTMLElement)) return;
    // Every event of a touch goes to the element that it started on, even one that a script has
    // since taken off the page, whose events no longer reach the page.
    touched.addEventListener("touchmove", preventFlick, { passive: false });
    touched.addEventListener("touchend", stopWatchingTouch);
    touched.addEventListener("touchcancel", stopWatchingTouch);
}

function stopWatchingTouch(e: TouchEvent) {
    if (e.targetTouches.length > 0) return; // another finger is still on the element
    const touched = e.currentTarget as HTMLElement;
    touched.removeEventListener("touchmove", preventFlick);
    touched.removeEventListener("touchend", stopWatchingTouch);
    touched.removeEventListener("touchcancel", stopWatchingTouch);
}

// Whether the element, or one around it on the page, has touch-action none. The property is not
// inherited, but it governs a touch on anything inside the element.
function isTouchActionNone(element: HTMLElement, page: HTMLElement): boolean {
    const view = page.ownerDocument.defaultView;
    for (
        let elt: HTMLElement | null = element;
        elt && view;
        elt = elt === page ? null : elt.parentElement
    ) {
        if (view.getComputedStyle(elt).touchAction === "none") return true;
    }
    return false;
}
