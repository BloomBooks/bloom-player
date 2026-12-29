// A quick second tap on Check must not press the button that has just come in its place, such as Show Answer. So the buttons of a game page do nothing for a
// moment after others of them come. They don't look different meanwhile. This is shared with Bloom.

// How long, in milliseconds. A double tap is quicker, and somebody who has seen the new button is slower.
export const kDoubleTapTime = 400;

// On the buttons of the page while they do nothing.
export const kWaitingAttribute = "data-waits";

// When the reader last pressed Next.
let lastNext = -Infinity;

const timers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
const pages = new WeakSet<Document>();

// Call it when the page shows other buttons than before.
export function holdGameButtons(page: HTMLElement) {
    listenForQuickPresses(page.ownerDocument);
    clearTimeout(timers.get(page));
    page.querySelectorAll(".game-button").forEach((button) => {
        button.setAttribute(kWaitingAttribute, "true");
    });
    timers.set(
        page,
        setTimeout(() => releaseGameButtons(page), kDoubleTapTime),
    );
}

// Call it when a page starts to be played: Next may have brought it, and Check may stand where Next was.
export function holdGameButtonsAfterNext(page: HTMLElement) {
    listenForQuickPresses(page.ownerDocument);
    if (performance.now() - lastNext < kDoubleTapTime) holdGameButtons(page);
}

// Ends that at once, on the page or on a copy of it.
export function releaseGameButtons(page: HTMLElement) {
    clearTimeout(timers.get(page));
    page.querySelectorAll(`[${kWaitingAttribute}]`).forEach((button) => {
        button.removeAttribute(kWaitingAttribute);
    });
}

// On the window, so that nothing on the page hears of such a click.
function listenForQuickPresses(doc: Document) {
    const view = doc.defaultView;
    if (!view || pages.has(doc)) return;
    pages.add(doc);
    const isWaiting = (target: EventTarget | null) =>
        !!(target as Element | null)?.closest?.(`[${kWaitingAttribute}]`);
    // A press that began too early is too early, however long it lasts.
    let hasBegunTooEarly = false;
    ["pointerdown", "keydown"].forEach((type) =>
        view.addEventListener(
            type,
            (e) => (hasBegunTooEarly = isWaiting(e.target)),
            true,
        ),
    );
    view.addEventListener(
        "click",
        (e) => {
            const isTooEarly =
                isWaiting(e.target) ||
                (hasBegunTooEarly &&
                    !!(e.target as Element).closest?.(".game-button"));
            // A click by a program is no double tap.
            if (!e.isTrusted) return;
            if (!isTooEarly) {
                if ((e.target as Element).closest?.(".game-next-button")) {
                    lastNext = performance.now();
                }
                return;
            }
            e.stopImmediatePropagation();
            e.preventDefault();
        },
        true,
    );
}
