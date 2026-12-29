// The drawers of a game page while the reader plays it: scrolling them with an arrow, a finger, the mouse wheel or the
// keyboard, and letting a piece out of a drawer and back. gameDrawer.ts knows how the page marks a drawer, and where the things in
// it stand. dragActivityRuntime.ts calls this file. It is shared with Bloom.
//
// During play the left and top of a thing in a drawer stay what they are when nobody has scrolled: its home. What the
// reader sees, scrolled and with the room of missing pieces filled, is made with a translation and a clip-path. So the code that knows a
// piece by its left and top, such as what puts it back where it started, needs to know nothing of drawers, except that such a piece
// is on no target, wherever its home is.

import {
    decideGesture,
    GesturePoint,
    getSpeedAlong,
    kHoldMs,
    kMouseSlop,
    kTouchSlop,
} from "./drawerGesture";
import {
    Place,
    arrangeDrawer,
    getBoxOf,
    getDrawerOptions,
    getDrawers,
    getPlaceInDrawer,
    getThingsInDrawer,
    kDrawerCardBackClass,
    kDrawerClass,
    kDrawerControlClass,
    kInDrawerAttribute,
    kTopCardInPlay,
    putDrawersAsSaved,
    setCard,
    setClip,
    setPlace,
    setTranslation,
} from "./gameDrawer";
import { DrawerView } from "./drawerView";

// What play does with the things in the drawers. dragActivityRuntime.ts knows.
export type DrawerHooks = {
    // Whether the reader can do something with the thing: a piece, a choice, or whatever a script waits for.
    isItem: (thing: HTMLElement) => boolean;
    playSoundOf: (thing: HTMLElement) => void;
    // The reader has tapped a piece of a drag game, and its sound has been started.
    tapPiece: (piece: HTMLElement) => void;
};
let hooks: DrawerHooks;

// A game's script may ask to hear of each item that the reader chooses, however that is done. It returns whether it has heard.
let reportItemChosen: (item: HTMLElement) => boolean = () => false;
export function setReportItemChosen(report: (item: HTMLElement) => boolean) {
    reportItemChosen = report;
}

type DrawerInPlay = {
    // A faded copy of each piece that is out of the drawer, where the drawer keeps the places of used items.
    ghosts: Map<HTMLElement, HTMLElement>;
    view: DrawerView;
    // Everything in the drawer, in the order of this play.
    things: HTMLElement[];
    homes: Map<HTMLElement, Place>;
};

let pageInPlay: HTMLElement | undefined;
let drawersInPlay: DrawerInPlay[] = [];
// The piece that the reader holds, which has left its drawer.
let pieceHeld: HTMLElement | undefined;
let observer: MutationObserver | undefined;

// Gets the page's drawers ready for the reader, with every thing at its home.
export function startDrawers(page: HTMLElement, hooksForPage: DrawerHooks) {
    hooks = hooksForPage;
    pageInPlay = page;
    pieceHeld = undefined;
    putDrawersAsSaved(page);
    drawersInPlay = getDrawers(page).map((drawer) => {
        const things = getThingsInDrawer(drawer);
        const inPlay: DrawerInPlay = {
            ghosts: new Map(),
            view: new DrawerView(
                drawer,
                () => getRowOf(inPlay),
                (thing, { place, clip, card }) => {
                    const home = inPlay.homes.get(thing)!;
                    setTranslation(thing, place.x - home.x, place.y - home.y);
                    setClip(thing, clip);
                    setCard(thing, card, kTopCardInPlay);
                },
                () => {},
                true,
            ),
            things,
            homes: new Map(things.map((thing) => [thing, getHome(thing)])),
        };
        return inPlay;
    });
    if (drawersInPlay.length === 0) return;
    drawersInPlay.forEach(({ view, things }) =>
        [view.drawer, ...things].forEach((elt) => {
            if (elt !== view.drawer && hooks.isItem(elt)) {
                // Enter does what a tap does (handleKeyDown).
                elt.setAttribute("role", "button");
                elt.setAttribute("tabindex", "0");
            }
            // Without this the browser takes a finger's move for itself, and we hear no more of it.
            elt.style.touchAction = "none";
        }),
    );
    // The keyboard scrolls a drawer that has the focus. Bloom takes this off when it publishes a book.
    drawersInPlay.forEach(({ view }) =>
        view.drawer.firstElementChild?.setAttribute("tabindex", "0"),
    );
    listenersOnPage.forEach(([type, listener, options]) =>
        page.addEventListener(type, listener as EventListener, options),
    );
    // Anything may move a piece out of its drawer or back: the end of a drag, Try Again, a game's script. The row then closes up,
    // or makes room. An observer hears before the browser draws the page.
    observer = new MutationObserver((records) => {
        if (records.some(({ target }) => isPartOfDrawer(target as Element))) {
            showDrawers();
        }
    });
    drawersInPlay.forEach(({ view }) =>
        observer!.observe(view.drawer.parentElement!, {
            attributes: true,
            attributeFilter: ["style", "class", "hidden", kInDrawerAttribute],
            childList: true,
            subtree: true,
        }),
    );
    showDrawers();
}

// Ends that, and leaves the page's drawers as they are saved. Given a copy of a page being played, it cleans the copy and
// leaves play alone.
export function stopDrawers(page: HTMLElement) {
    if (page === pageInPlay) {
        observer?.disconnect();
        observer = undefined;
        listenersOnPage.forEach(([type, listener, options]) =>
            page.removeEventListener(type, listener as EventListener, options),
        );
        drawersInPlay.forEach(({ view }) => view.remove());
        drawersInPlay = [];
        pageInPlay = undefined;
        pieceHeld = undefined;
        endGesture();
        carried = undefined;
    }
    page.querySelectorAll<HTMLElement>(
        `.${kDrawerClass}, [${kInDrawerAttribute}]`,
    ).forEach((elt) => {
        elt.style.removeProperty("touch-action");
        if (elt.getAttribute("role") === "button") {
            elt.removeAttribute("role");
            elt.removeAttribute("tabindex");
        }
    });
    page.querySelectorAll(`.${kGhostClass}`).forEach((ghost) => ghost.remove());
    forgetUsedItems(page);
    putDrawersAsSaved(page);
}

const kGhostClass = "game-item-ghost";
const kUsedItemClass = "game-item-used";

// What stands in the row now, in order.
function getRowOf(inPlay: DrawerInPlay): HTMLElement[] {
    const { things, ghosts, homes, view } = inPlay;
    const keepsPlaces = getDrawerOptions(view.drawer).used === "stay";
    return things.reduce<HTMLElement[]>((row, thing) => {
        const isHome = isAtHome(inPlay, thing);
        if (isHome || !keepsPlaces || !thing.parentElement) {
            ghosts.get(thing)?.remove();
            return isHome ? row.concat(thing) : row;
        }
        const ghost = ghosts.get(thing) ?? makeGhost(thing);
        ghosts.set(thing, ghost);
        homes.set(ghost, homes.get(thing)!);
        setPlace(ghost, homes.get(thing)!);
        if (!ghost.parentElement) thing.parentElement.appendChild(ghost);
        return row.concat(ghost);
    }, []);
}

// It looks like the thing, and is nothing: no piece, no choice, and nothing that a script would find.
function makeGhost(thing: HTMLElement): HTMLElement {
    const ghost = thing.cloneNode(true) as HTMLElement;
    [ghost, ...Array.from(ghost.querySelectorAll("*"))].forEach((elt) =>
        Array.from(elt.attributes)
            .map(({ name }) => name)
            .filter((name) => /^(id|role|tabindex|data-.*)$/.test(name))
            .forEach((name) => elt.removeAttribute(name)),
    );
    ghost.classList.remove("game-choice", "bloom-ui-dragging");
    ghost.classList.add("bloom-ui", kGhostClass, kUsedItemClass);
    ghost.setAttribute("aria-hidden", "true");
    return ghost;
}

// The reader has used the item, such as a choice that was right while others are still to be found, or whatever a script says. It stays in its
// place, faded, or leaves the row, as its drawer says, and answers nothing any more.
export function markItemUsed(item: HTMLElement) {
    const inPlay = findDrawerInPlayOf(item);
    if (!inPlay) return;
    item.classList.add(kUsedItemClass);
    if (getDrawerOptions(inPlay.view.drawer).used === "leave") {
        item.style.display = "none";
    }
    showDrawers();
}

const isUsed = (item: Element) => item.classList.contains(kUsedItemClass);

// Every item can be used again.
export function forgetUsedItems(page: HTMLElement) {
    page.querySelectorAll<HTMLElement>(
        `.${kUsedItemClass}:not(.${kGhostClass})`,
    ).forEach((item) => {
        item.classList.remove(kUsedItemClass);
        item.style.removeProperty("display");
    });
}

function showDrawers() {
    // A copy that a script made of a thing brought the thing's looks with it, but it is not in the drawer.
    pageInPlay
        ?.querySelectorAll<HTMLElement>(`[${kInDrawerAttribute}]`)
        .forEach((thing) => {
            if (!findDrawerInPlayOf(thing)) showOutsideDrawer(thing);
        });
    drawersInPlay.forEach(({ view, things }) => {
        things
            .filter((thing) => !thing.hasAttribute(kInDrawerAttribute))
            .forEach(showOutsideDrawer);
        view.show();
    });
    // What this changed is no news.
    observer?.takeRecords();
}

function showOutsideDrawer(thing: HTMLElement) {
    setTranslation(thing, 0, 0);
    setClip(thing, "");
    // It goes on looking like a card.
    thing.classList.remove(kDrawerCardBackClass);
    if (thing.style.zIndex) thing.style.removeProperty("z-index");
}

const isPartOfDrawer = (elt: Element) =>
    drawersInPlay.some(
        ({ view, things }) =>
            elt === view.drawer ||
            elt === view.drawer.parentElement ||
            things.indexOf(elt as HTMLElement) >= 0,
    );

const getHome = (thing: HTMLElement): Place => {
    const { left, top } = getBoxOf(thing);
    return { x: left, y: top };
};

function isAtHome({ homes }: DrawerInPlay, thing: HTMLElement): boolean {
    const home = homes.get(thing)!;
    const now = getHome(thing);
    return (
        thing !== pieceHeld &&
        thing.hasAttribute(kInDrawerAttribute) &&
        !!pageInPlay?.contains(thing) &&
        Math.abs(home.x - now.x) < 0.6 &&
        Math.abs(home.y - now.y) < 0.6
    );
}

// The drawer that the thing now is in: not one that it has been dragged out of.
const findDrawerInPlayOf = (thing: Element): DrawerInPlay | undefined =>
    drawersInPlay.find(
        (inPlay) =>
            inPlay.homes.has(thing as HTMLElement) &&
            isAtHome(inPlay, thing as HTMLElement),
    );

export const isInDrawer = (thing: HTMLElement): boolean =>
    !!findDrawerInPlayOf(thing);

// Whether the reader sees the whole thing: true of anything that is in no drawer.
export const isWhollyInSight = (thing: HTMLElement): boolean =>
    findDrawerInPlayOf(thing)?.view.isWhollyInSight(thing) ?? true;

// Where the reader sees the piece, in the pixels of its canvas.
export function getShownPlaceOf(piece: HTMLElement): Place {
    return (
        findDrawerInPlayOf(piece)?.view.getPlaceOf(piece) ?? {
            x: piece.offsetLeft,
            y: piece.offsetTop,
        }
    );
}

// The reader starts to move the piece. If it is in a drawer, it comes out where it is seen, whole, and the rest close up. Any
// other place than its home that it is given afterwards leaves it out, and its home puts it back. Call letGoOfPiece at the end of the drag.
export function takeOutOfDrawer(piece: HTMLElement) {
    const inPlay = findDrawerInPlayOf(piece);
    if (!inPlay) return;
    setPlace(piece, getShownPlaceOf(piece));
    // The rest stay where they are, or spring back when they are past an end.
    inPlay.view.letGo();
    pieceHeld = piece;
    showOutsideDrawer(piece);
    showDrawers();
}

// Whether the reader holds the piece, which came out of a drawer, whether or not it has moved since.
export const isPieceOutOfDrawer = (piece: HTMLElement): boolean =>
    piece === pieceHeld;

export function letGoOfPiece() {
    pieceHeld = undefined;
    showDrawers();
}

// Whether the middle of the piece is over the opening of the drawer that it came from.
export function isOverItsDrawer(piece: HTMLElement): boolean {
    const inPlay = drawersInPlay.find(({ homes }) => homes.has(piece));
    if (!inPlay) return false;
    const drawer = getBoxOf(inPlay.view.drawer);
    const box = getBoxOf(piece);
    const x = box.left + box.width / 2 - drawer.left;
    const y = box.top + box.height / 2 - drawer.top;
    return x > 0 && x < drawer.width && y > 0 && y < drawer.height;
}

// Puts what isOption says is an option in another order in its drawer. The other things in the drawer keep their places in the row.
export function shuffleDrawers(
    isOption: (thing: HTMLElement) => boolean,
    shuffleItems: (items: HTMLElement[]) => HTMLElement[],
) {
    drawersInPlay.forEach((inPlay) => {
        const { drawer } = inPlay.view;
        // From the author's order, so that a test can know what an order drawn at random gives.
        const things = getThingsInDrawer(drawer);
        const shuffled = shuffleItems(things.filter(isOption));
        inPlay.things = things.map((thing) =>
            isOption(thing) ? shuffled.shift()! : thing,
        );
        const arrangement = arrangeDrawer(drawer, inPlay.things);
        arrangement.entries.forEach((entry) => {
            const home = getPlaceInDrawer(arrangement, entry, 0);
            setPlace(entry.thing!, home);
            inPlay.homes.set(entry.thing!, getHome(entry.thing!));
        });
    });
    showDrawers();
}

// Everything in the page's drawers, in the order in which the reader sees it.
export const getThingsInDrawersInOrder = (): HTMLElement[] =>
    drawersInPlay.reduce<HTMLElement[]>(
        (all, { things }) => all.concat(things),
        [],
    );

// Scrolls every drawer to its start, for Play again.
export function scrollDrawersToStart() {
    drawersInPlay.forEach(({ view }) => view.scrollTo(0));
}

// Scrolls a drawer as far as it takes to show the thing that holds this element, if that is in a drawer.
export function revealInDrawer(elt: Element) {
    const thing = elt.closest(`[${kInDrawerAttribute}]`);
    const inPlay = thing && findDrawerInPlayOf(thing);
    if (!inPlay) return;
    inPlay.view.reveal(thing as HTMLElement);
    observer?.takeRecords();
}

// What follows turns what the reader does with a finger, a pen or the mouse into scrolling, picking up and tapping, by the rules in drawerGesture.ts. An
// author who tries the game with a mouse gets what a child gets on a phone. Until it is clear which of them it is, nothing on the page is told
// that the pointer is down: a sound that plays at a touch would otherwise play at each swipe. When it is a tap or a piece is picked
// up, the page gets a copy of the event that it missed.

type Gesture = {
    inPlay: DrawerInPlay;
    down: PointerEvent;
    target: Element;
    // What the pointer went down on, if the reader can do something with it, and whether it can be pulled out.
    item: HTMLElement | undefined;
    canPull: boolean;
    placeAtDown: Place | undefined;
    points: GesturePoint[];
    // Set while the row follows the pointer: how far it was pulled, and where the pointer was, when that began.
    scrolling: { pull: number; along: number } | undefined;
    pullAtDown: number;
    // The pointer stopped a row that moved, so it does not tap what is under it.
    hasStoppedRow: boolean;
    holdTimer: ReturnType<typeof setTimeout> | undefined;
};
let gesture: Gesture | undefined;
// An item that is no piece, such as a choice, while the reader drags it: its place from the pointer, in the pixels of the canvas.
let carried:
    | { item: HTMLElement; pointerId: number; grip: Place; hasMoved: boolean }
    | undefined;
// The pointer has scrolled or stopped the row since it went down, so a click now is not a tap.
let isClickFromScrolling = false;
const replays = new WeakSet<Event>();
// What answers the pointer itself. A swipe can start on a stack, whose button answers only a click.
const kButtonsAndBar = `.${kDrawerControlClass}:not(.game-drawer-stack)`;

function findDrawerAt(target: EventTarget | null): DrawerInPlay | undefined {
    const elt = target as Element | null;
    const drawer = elt?.closest?.(`.${kDrawerClass}`);
    if (drawer) return drawersInPlay.find(({ view }) => view.drawer === drawer);
    const thing = elt?.closest?.(`[${kInDrawerAttribute}]`);
    return thing ? findDrawerInPlayOf(thing) : undefined;
}

function endGesture() {
    clearTimeout(gesture?.holdTimer);
    gesture = undefined;
}

// The event's place in the direction in which the row goes on, and across it.
function getPoint(view: DrawerView, e: PointerEvent): GesturePoint {
    const time = performance.now();
    if (view.isUpright) return { along: e.clientY, across: e.clientX, time };
    return {
        along: view.isReversed ? -e.clientX : e.clientX,
        across: e.clientY,
        time,
    };
}

function getZoomOf(view: DrawerView): number {
    const canvas = view.drawer.parentElement!;
    return canvas.getBoundingClientRect().width / canvas.offsetWidth || 1;
}

const isMouse = (e: PointerEvent) => e.pointerType === "mouse";

function decide(
    { inPlay, points, canPull, down }: Gesture,
    isReleased = false,
) {
    const { drawer, isUpright } = inPlay.view;
    const box = drawer.getBoundingClientRect();
    return decideGesture(
        points,
        {
            canPickUp: canPull,
            swipeScrolls: getDrawerOptions(drawer).swipe,
            slop: isMouse(down) ? kMouseSlop : kTouchSlop,
            edges: isUpright
                ? { from: box.left, to: box.right }
                : { from: box.top, to: box.bottom },
        },
        isReleased,
    );
}

function handlePointerDown(e: PointerEvent) {
    if (replays.has(e)) return;
    // A second finger changes nothing.
    if (gesture || carried) return;
    isClickFromScrolling = false;
    if (e.button !== 0 || e.ctrlKey) return;
    const target = e.target as Element;
    const inPlay = findDrawerAt(target);
    if (!inPlay || target.closest(kButtonsAndBar)) return;
    e.stopPropagation();
    const { view } = inPlay;
    const hasStoppedRow = view.isMoving;
    view.stopMoving();
    const thing = target.closest<HTMLElement>(`[${kInDrawerAttribute}]`);
    const item =
        thing && !isUsed(thing) && hooks.isItem(thing) ? thing : undefined;
    gesture = {
        inPlay,
        down: e,
        target,
        item,
        canPull: !!item && getDrawerOptions(view.drawer).use !== "tap",
        placeAtDown: item && getShownPlaceOf(item),
        points: [getPoint(view, e)],
        scrolling: undefined,
        pullAtDown: view.getPull(),
        hasStoppedRow,
        holdTimer: undefined,
    };
    if (gesture.canPull) gesture.holdTimer = setTimeout(handleHold, kHoldMs);
    // So that we hear of a mouse that leaves the page. (A finger's events always go to where it went down.)
    if (isMouse(e)) target.setPointerCapture(e.pointerId);
}

// The pointer has been still on a piece.
function handleHold() {
    if (!gesture || gesture.scrolling) return;
    gesture.points.push({
        ...gesture.points[gesture.points.length - 1],
        time: gesture.points[0].time + kHoldMs,
    });
    if (decide(gesture) !== "pickUp") return;
    const { item } = gesture;
    pickUp();
    // It has not moved yet, but it shows that the reader has it.
    takeOutOfDrawer(item!);
}

// The piece under the pointer comes along with it from here.
function pickUp() {
    const { inPlay, item, placeAtDown, down } = gesture!;
    const zoom = getZoomOf(inPlay.view);
    const now = getShownPlaceOf(item!);
    // It may have scrolled since the pointer went down on it.
    const moved = {
        x: (now.x - placeAtDown!.x) * zoom,
        y: (now.y - placeAtDown!.y) * zoom,
    };
    if (item!.hasAttribute("data-draggable-id")) {
        isClickFromScrolling = false;
        replayPointerDown(moved);
        return;
    }
    // Nothing on the page knows how to drag this one.
    isClickFromScrolling = true;
    carried = {
        item: item!,
        pointerId: down.pointerId,
        hasMoved: false,
        grip: {
            x: (down.clientX + moved.x) / zoom - now.x,
            y: (down.clientY + moved.y) / zoom - now.y,
        },
    };
    takeOutOfDrawer(item!);
    item!.classList.add("bloom-ui-dragging");
    endGesture();
}

function moveCarried(e: PointerEvent) {
    const { item, grip } = carried!;
    carried!.hasMoved = true;
    const canvas = item.parentElement!;
    const zoom = canvas.getBoundingClientRect().width / canvas.offsetWidth || 1;
    setPlace(item, {
        x: e.clientX / zoom - grip.x,
        y: e.clientY / zoom - grip.y,
    });
    e.stopPropagation();
}

// The reader has let go of an item that is no piece. Anywhere but on its drawer, that is choosing it. It goes back to its place in any case.
function putCarriedDown(isChosen: boolean) {
    const { item, hasMoved } = carried!;
    // One that was only pressed for long has been tapped.
    const isAnswer = isChosen && (!hasMoved || !isOverItsDrawer(item));
    carried = undefined;
    item.classList.remove("bloom-ui-dragging");
    const inPlay = drawersInPlay.find(({ homes }) => homes.has(item));
    setPlace(item, inPlay!.homes.get(item)!);
    letGoOfPiece();
    if (isAnswer) choose(item);
}

// What a tap on the item does, for a reader who has not tapped it: who has dragged it out, or used the keyboard.
function choose(item: HTMLElement) {
    if (!reportItemChosen(item)) {
        isClickFromScrolling = false;
        item.click();
    }
    // The browser's own click, after a drag, is not another.
    isClickFromScrolling = true;
}

// The pointer came up where it went down.
function handleTap() {
    const { item, inPlay } = gesture!;
    const isDragOnly = getDrawerOptions(inPlay.view.drawer).use === "drag";
    if (!item) {
        // Something that has been used says nothing more.
        if (gesture!.target.closest(`.${kUsedItemClass}`)) {
            isClickFromScrolling = true;
            endGesture();
        } else {
            replayPointerDown();
        }
        return;
    }
    if (item.hasAttribute("data-draggable-id")) {
        // This plays its sound. The event that is being handled goes on, and ends what this starts.
        replayPointerDown();
        if (!isDragOnly) setTimeout(() => hooks.tapPiece(item));
        return;
    }
    if (isDragOnly) {
        hooks.playSoundOf(item);
        isClickFromScrolling = true;
        endGesture();
        return;
    }
    replayPointerDown();
    if (reportItemChosen(item)) isClickFromScrolling = true;
}

function handlePointerMove(e: PointerEvent) {
    if (carried?.pointerId === e.pointerId) {
        moveCarried(e);
        return;
    }
    if (!gesture || e.pointerId !== gesture.down.pointerId) return;
    const { view } = gesture.inPlay;
    const point = getPoint(view, e);
    gesture.points.push(point);
    const meaning = decide(gesture);
    if (meaning === "pickUp") {
        // This event goes on, and moves the piece.
        pickUp();
        if (carried) moveCarried(e);
        return;
    }
    e.stopPropagation();
    if (meaning !== "scroll") return;
    if (!gesture.scrolling) {
        clearTimeout(gesture.holdTimer);
        isClickFromScrolling = true;
        // From here, and not from where the pointer went down, or the row would jump.
        gesture.scrolling = { pull: gesture.pullAtDown, along: point.along };
    }
    const { pull, along } = gesture.scrolling;
    view.pullTo(pull - (point.along - along) / getZoomOf(view));
}

function handlePointerUp(e: PointerEvent) {
    if (carried?.pointerId === e.pointerId) {
        e.stopPropagation();
        putCarriedDown(true);
        return;
    }
    if (!gesture || e.pointerId !== gesture.down.pointerId) return;
    const { view } = gesture.inPlay;
    gesture.points.push(getPoint(view, e));
    if (gesture.scrolling) {
        e.stopPropagation();
        view.letGo(-getSpeedAlong(gesture.points) / getZoomOf(view));
        endGesture();
        return;
    }
    // It may have been stopped past an end.
    view.letGo();
    if (decide(gesture, true) === "tap" && !gesture.hasStoppedRow) {
        handleTap();
        return;
    }
    e.stopPropagation();
    isClickFromScrolling = true;
    endGesture();
}

function handlePointerCancel(e: PointerEvent) {
    if (carried?.pointerId === e.pointerId) {
        putCarriedDown(false);
        return;
    }
    if (!gesture || e.pointerId !== gesture.down.pointerId) return;
    gesture.inPlay.view.letGo();
    endGesture();
}

// The page has not heard of the pointer that is down, so it cannot keep the browser from selecting text with it, or dragging a
// picture.
function handleMouseDown(e: MouseEvent) {
    if (gesture?.target.closest(`[${kInDrawerAttribute}]`)) e.preventDefault();
}

// A long press would otherwise open the browser's menu for a picture, which ends the touch.
function handleContextMenu(e: Event) {
    if (gesture || pieceHeld) e.preventDefault();
}

// Lets the page hear that the pointer went down, there or that far from there on the screen.
function replayPointerDown(moved: Place = { x: 0, y: 0 }) {
    const { down, target } = gesture!;
    endGesture();
    const view = target.ownerDocument.defaultView!;
    const copy = new (view as Window & typeof globalThis).PointerEvent(
        "pointerdown",
        {
            bubbles: true,
            cancelable: true,
            composed: true,
            view,
            pointerId: down.pointerId,
            pointerType: down.pointerType,
            isPrimary: down.isPrimary,
            button: 0,
            buttons: 1,
            clientX: down.clientX + moved.x,
            clientY: down.clientY + moved.y,
            screenX: down.screenX + moved.x,
            screenY: down.screenY + moved.y,
            ctrlKey: down.ctrlKey,
            altKey: down.altKey,
            shiftKey: down.shiftKey,
            metaKey: down.metaKey,
        },
    );
    replays.add(copy);
    target.dispatchEvent(copy);
}

function handleClick(e: MouseEvent) {
    if (!isClickFromScrolling) return;
    isClickFromScrolling = false;
    e.stopImmediatePropagation();
    e.preventDefault();
}

function handleWheel(e: WheelEvent) {
    // With Ctrl it zooms.
    if (e.ctrlKey) return;
    if (findDrawerAt(e.target)?.view.turnWheel(e)) {
        e.preventDefault();
        e.stopPropagation();
    }
}

// The arrow keys turn the pages of a book, but not from inside a drawer.
function handleKeyDown(e: KeyboardEvent) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const target = e.target as HTMLElement;
    // Whatever the drawer asks of a pointer, the keyboard has no other way than this.
    if (
        (e.key === "Enter" || e.key === " ") &&
        target.hasAttribute(kInDrawerAttribute) &&
        isInDrawer(target) &&
        hooks.isItem(target)
    ) {
        e.preventDefault();
        e.stopPropagation();
        if (isUsed(target)) return;
        if (target.hasAttribute("data-draggable-id")) {
            hooks.playSoundOf(target);
            hooks.tapPiece(target);
        } else {
            choose(target);
        }
        return;
    }
    if (findDrawerAt(e.target)?.view.pressKey(e.key)) {
        e.preventDefault();
        e.stopPropagation();
    }
}

function handleFocus(e: FocusEvent) {
    const elt = e.target as Element;
    const canvas = findDrawerAt(elt)?.view.drawer.parentElement;
    if (!canvas) return;
    // The browser may already have scrolled the canvas, which should never scroll, to show what got the focus.
    canvas.scrollLeft = 0;
    canvas.scrollTop = 0;
    revealInDrawer(elt);
}

// Those of the pointer capture, so that they come before what hears the event at a piece or a choice.
const listenersOnPage: [string, unknown, AddEventListenerOptions][] = [
    ["pointerdown", handlePointerDown, { capture: true }],
    ["pointermove", handlePointerMove, { capture: true }],
    ["pointerup", handlePointerUp, { capture: true }],
    ["pointercancel", handlePointerCancel, { capture: true }],
    ["mousedown", handleMouseDown, { capture: true }],
    ["contextmenu", handleContextMenu, { capture: true }],
    ["click", handleClick, { capture: true }],
    ["wheel", handleWheel, { passive: false }],
    ["keydown", handleKeyDown, {}],
    ["focusin", handleFocus, {}],
];
