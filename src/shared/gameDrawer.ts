// A drawer on a game page: a tray that holds more things than fit in it, in one row or one column, which
// scrolls. This file knows how the page's HTML marks a drawer, and works out where the things in it stand. drawerView.ts shows it
// scrolled, and gameDrawerPlay.ts is the part for the reader. All of it is shared with Bloom, where the author fills the drawer.
//
// The things are canvas elements beside the drawer, not inside it, so everything that finds, drags, judges
// or saves the canvas elements of a page treats them like any other. Each names its drawer, and has a number that
// says its place in the row. What is saved in a thing's style is its place in the row as it is before anyone scrolls.
// docs/scripted-games/drawer.md in BloomDesktop describes the HTML.

import { getDirectionOfPage, getDirectionOfTextIn } from "./gamePageDirection";

export const kDrawerClass = "game-drawer";
export const kDrawerIdAttribute = "data-drawer-id";
// On a thing in a drawer: the id of the drawer, and the thing's place in the row.
export const kInDrawerAttribute = "data-in-drawer";
export const kDrawerOrderAttribute = "data-drawer-order";
// On the drawer, when it has more than one row, or, standing up, more than one column: how many.
export const kDrawerRowsAttribute = "data-drawer-rows";
// "false" on the drawer: a swipe does not scroll it, so that a piece can be pulled out in any direction.
export const kDrawerSwipeAttribute = "data-drawer-swipe";
// What the drawer shows to scroll it with: "scrollbar" or "buttons". Without it, nothing: the reader swipes.
export const kDrawerControlsAttribute = "data-drawer-controls";
// "leave": what is scrolled out of sight leaves the drawer. "stack": it lies at the ends like stacks of cards. Without it, see getDefaultForEnds.
export const kDrawerEndsAttribute = "data-drawer-ends";
// How the reader uses what is in it: "tap" or "drag". Without it, either.
export const kDrawerUseAttribute = "data-drawer-use";
// What becomes of an item that has been used: "stay" keeps it in its place, faded, and "leave" closes the row up. Without it, a page whose pieces are
// dragged to targets does the second, and any other the first.
export const kDrawerUsedAttribute = "data-drawer-used";
// "false": the pictures in it are not shown as cards.
export const kDrawerCardsAttribute = "data-drawer-cards";
// "none": the tray has no color and no border, so that the reader sees only what is in it.
export const kDrawerBackgroundAttribute = "data-drawer-background";
// On a picture, in a drawer or not, for which the author has said it: "true" or "false". In a drawer it wins over what the drawer says.
export const kShowAsCardAttribute = "data-show-as-card";
// On a picture that is shown as a card. The stylesheet draws it.
export const kCardClass = "game-card";
// Temporary: "blank" makes the cards in a stack show their backs, without it they show the things that they are. John will choose one of the two, and then this
// goes. The page's HTML can say it, so that both can be tried side by side.
export const kDrawerStackLookAttribute = "data-drawer-stack-look";
// On whatever the drawer shows for scrolling. None of it is saved.
export const kDrawerControlClass = "game-drawer-control";
// On a thing in a drawer that stacks its things, which makes it look like a card, and on a card that shows its back. They are saved with the page, so
// that a picture of the page has them.
export const kDrawerCardClass = "game-drawer-card";
export const kDrawerCardBackClass = "game-drawer-card-back";

export type DrawerControls = "none" | "scrollbar" | "buttons";
export type DrawerOptions = {
    controls: DrawerControls;
    swipe: boolean;
    ends: "leave" | "stack";
    rows: number;
    use: "tap" | "drag" | "either";
    used: "stay" | "leave";
    showsCards: boolean;
    background: "tray" | "none";
};

// The room at each end of the drawer that a button takes, and the room that a scrollbar takes along it, big enough for a finger.
const kButtonRoom = 40;
const kScrollbarRoom = 26;
// The room between the drawer's edges and what it shows: its border, and a little more.
const kDrawerEdge = 4;
const kGapBetweenThings = 12;
// The room before the first thing, and after the last.
const kGapAtEnds = 8;
// How far a card goes beyond the picture on it, on each side (gameDrawer.less).
const kCardEdge = 9;
// How much of each card in a stack shows, and how many of them.
const kSliver = 9;
const kMostSlivers = 3;
// The room that a stack takes at its end of the drawer.
const kStackRoom = kSliver * kMostSlivers;

export type Box = { left: number; top: number; width: number; height: number };
export type Place = { x: number; y: number };

export const getDrawers = (page: ParentNode): HTMLElement[] =>
    Array.from(
        page.querySelectorAll<HTMLElement>(
            `.${kDrawerClass}[${kDrawerIdAttribute}]`,
        ),
    );

// The drawer that the thing is in, if there is one.
export function getDrawerOf(thing: Element): HTMLElement | undefined {
    const id = thing.getAttribute(kInDrawerAttribute);
    return id && thing.parentElement
        ? getDrawers(thing.parentElement).find(
              (drawer) => drawer.getAttribute(kDrawerIdAttribute) === id,
          )
        : undefined;
}

// Everything in the drawer, in the order of the row.
export function getThingsInDrawer(drawer: HTMLElement): HTMLElement[] {
    const id = drawer.getAttribute(kDrawerIdAttribute);
    const orderOf = (thing: HTMLElement) => {
        const order = parseFloat(
            thing.getAttribute(kDrawerOrderAttribute) ?? "",
        );
        return isNaN(order) ? Infinity : order;
    };
    return Array.from(drawer.parentElement?.children ?? [])
        .filter(
            (elt): elt is HTMLElement =>
                !!id && elt.getAttribute(kInDrawerAttribute) === id,
        )
        .map((thing, i) => ({ thing, order: orderOf(thing), i }))
        .sort((a, b) => (a.order === b.order ? a.i - b.i : a.order - b.order))
        .map(({ thing }) => thing);
}

// Whether the element takes no room in the row: something has hidden it, such as a script, or a language that does
// not use it.
export const isGone = (thing: HTMLElement) => {
    // By the class too, because a detached copy of a page has no computed styles.
    if (thing.classList.contains("bloom-unused-in-lang")) return true;
    const style = thing.ownerDocument.defaultView?.getComputedStyle(thing);
    return style?.display === "none" && !isHiddenByResult(thing);
};

// While a result shows, the pieces that the player did not place are hidden. They keep their places.
const isHiddenByResult = (thing: HTMLElement) =>
    thing.hasAttribute("data-draggable-id") &&
    !!thing.closest(".drag-activity-correct, .drag-activity-wrong");

const px = (value: string): number | undefined => {
    const number = value.endsWith("px") ? parseFloat(value) : NaN;
    return isNaN(number) ? undefined : number;
};

// The element's own box in its canvas. This goes by the style, which every canvas element has, because an
// element that is hidden or in a detached copy of the page has no layout.
export const getBoxOf = (elt: HTMLElement): Box => ({
    left: px(elt.style.left) ?? elt.offsetLeft,
    top: px(elt.style.top) ?? elt.offsetTop,
    width: px(elt.style.width) ?? elt.offsetWidth,
    height: px(elt.style.height) ?? elt.offsetHeight,
});

export const kMostDrawerRows = 6;
export function getRowsOfDrawer(drawer: HTMLElement): number {
    const rows = parseInt(drawer.getAttribute(kDrawerRowsAttribute) ?? "", 10);
    return rows >= 1 ? Math.min(rows, kMostDrawerRows) : 1;
}

export function getDrawerOptions(drawer: HTMLElement): DrawerOptions {
    const controls = drawer.getAttribute(kDrawerControlsAttribute);
    const use = drawer.getAttribute(kDrawerUseAttribute);
    const used = drawer.getAttribute(kDrawerUsedAttribute);
    const ends = drawer.getAttribute(kDrawerEndsAttribute);
    return makeDrawerScrollable({
        controls:
            controls === "scrollbar" || controls === "buttons"
                ? controls
                : "none",
        swipe: drawer.getAttribute(kDrawerSwipeAttribute) !== "false",
        ends:
            ends === "stack" || ends === "leave"
                ? ends
                : getDefaultForEnds(drawer),
        rows: getRowsOfDrawer(drawer),
        use: use === "tap" || use === "drag" ? use : "either",
        used:
            used === "stay" || used === "leave"
                ? used
                : getDefaultForUsed(drawer),
        showsCards: doesDrawerShowCards(drawer),
        background:
            drawer.getAttribute(kDrawerBackgroundAttribute) === "none"
                ? "none"
                : "tray",
    });
}

const doesDrawerShowCards = (drawer: HTMLElement) =>
    drawer.getAttribute(kDrawerCardsAttribute) !== "false";

// What lies over something else in a stack has to hide it. So a drawer stacks unless something in it can be seen through,
// such as a plain text, or has its radio button or checkbox beside it.
const getDefaultForEnds = (drawer: HTMLElement): "stack" | "leave" =>
    getThingsInDrawer(drawer).every(hidesWhatIsBehind) ? "stack" : "leave";

const kSeeThroughColor = /^(transparent$|rgba\(.*,\s*(0|0?\.\d+)\s*\)$)/;

function hidesWhatIsBehind(thing: HTMLElement): boolean {
    if (getMarkerRoom(thing) > 0) return false;
    const backgrounds = /backgroundColors`:\[`([^`]*)`/.exec(
        thing.getAttribute("data-bubble") ?? "",
    );
    return (
        isShownAsCard(thing) ||
        // A word tile; a choice that looks like a button because it has no radio button.
        thing.classList.contains("draggable-text") ||
        thing.classList.contains("game-choice") ||
        !!thing.querySelector(
            '[data-icon-type="audio"], .bloom-videoContainer',
        ) ||
        (!!backgrounds && !kSeeThroughColor.test(backgrounds[1]))
    );
}

// A piece that has gone to its target has left the row. Where the reader chooses, or a script judges, the row stays as it is.
function getDefaultForUsed(drawer: HTMLElement): "stay" | "leave" {
    const page = drawer.closest(".bloom-page");
    return page?.getAttribute("data-activity") === "multiple-choice" ||
        page?.hasAttribute("data-game-script")
        ? "stay"
        : "leave";
}

// A phone has neither wheel nor keyboard, so a drawer that shows nothing to scroll it with and takes no swipes would keep the rest from its
// reader. It gets buttons.
export const makeDrawerScrollable = (options: DrawerOptions): DrawerOptions =>
    options.controls === "none" && !options.swipe && options.ends === "leave"
        ? { ...options, controls: "buttons" }
        : options;

// Writes on the drawer what differs from the defaults.
export function setDrawerOptions(drawer: HTMLElement, wanted: DrawerOptions) {
    const options = makeDrawerScrollable(wanted);
    const { controls, swipe, ends, rows, use, used, showsCards } = options;
    const set = (name: string, value: string | undefined) =>
        value === undefined
            ? drawer.removeAttribute(name)
            : drawer.setAttribute(name, value);
    set(kDrawerControlsAttribute, controls === "none" ? undefined : controls);
    set(kDrawerSwipeAttribute, swipe ? undefined : "false");
    set(
        kDrawerEndsAttribute,
        ends === getDefaultForEnds(drawer) ? undefined : ends,
    );
    set(
        kDrawerRowsAttribute,
        rows > 1 ? `${Math.min(rows, kMostDrawerRows)}` : undefined,
    );
    set(kDrawerUseAttribute, use === "either" ? undefined : use);
    set(
        kDrawerUsedAttribute,
        used === getDefaultForUsed(drawer) ? undefined : used,
    );
    set(kDrawerCardsAttribute, showsCards ? undefined : "false");
    set(
        kDrawerBackgroundAttribute,
        options.background === "none" ? "none" : undefined,
    );
}

export function isUprightDrawer(drawer: HTMLElement): boolean {
    const { width, height } = getBoxOf(drawer);
    return height > width;
}

// The room that the radio button or checkbox of a choice takes, beside the choice's own box: to its
// left, or to its right when the choice reads from right to left.
export const kChoiceMarkerRoom = 34;

const getMarkerRoom = (thing: HTMLElement) => {
    const page = thing.closest('[data-activity="multiple-choice"]');
    return thing.classList.contains("game-choice") &&
        page &&
        page.getAttribute("data-show-choice-markers") !== "false"
        ? kChoiceMarkerRoom
        : 0;
};

const getAngleOf = (thing: HTMLElement) =>
    (parseFloat(
        /rotate\(\s*(-?[\d.]+)deg/.exec(thing.style.transform)?.[1] ?? "0",
    ) *
        Math.PI) /
    180;

// Bloom's button object holds an icon in the same way, and is no picture.
export const isPicture = (thing: HTMLElement): boolean =>
    !thing.classList.contains("bloom-canvas-button") &&
    Array.from(thing.children).some((child) =>
        child.classList.contains("bloom-imageContainer"),
    );

// Whether a picture is shown as a card: as its author said, or else as its drawer does. One that is in no drawer goes on looking as it did when it was.
export function isShownAsCard(thing: HTMLElement): boolean {
    if (!isPicture(thing)) return false;
    const own = thing.getAttribute(kShowAsCardAttribute);
    if (own) return own === "true";
    const drawer = getDrawerOf(thing);
    return drawer
        ? doesDrawerShowCards(drawer)
        : thing.classList.contains(kCardClass);
}

// Says for the picture itself whether it is a card, or, with undefined, that its drawer decides.
export function setShownAsCard(
    picture: HTMLElement,
    isCard: boolean | undefined,
) {
    if (isCard === undefined) picture.removeAttribute(kShowAsCardAttribute);
    else picture.setAttribute(kShowAsCardAttribute, `${isCard}`);
    dressAsCard(picture);
}

function dressAsCard(thing: HTMLElement) {
    const isCard = isShownAsCard(thing);
    if (thing.classList.contains(kCardClass) !== isCard) {
        thing.classList.toggle(kCardClass, isCard);
    }
}

// The upright box that the thing takes in the row, with its marker, and also when it is turned. x and y are
// where the thing's own left and top are, from the left and top of that box.
type Footprint = { x: number; y: number; width: number; height: number };
function getFootprintOf(thing: HTMLElement, isPageRtl: boolean): Footprint {
    const box = getBoxOf(thing);
    const edge = isShownAsCard(thing) ? kCardEdge : 0;
    const width = box.width + 2 * edge;
    const height = box.height + 2 * edge;
    const marker = getMarkerRoom(thing);
    const isMarkerAtRight =
        marker > 0 &&
        (getDirectionOfTextIn(thing) ?? (isPageRtl ? "rtl" : "ltr")) === "rtl";
    const angle = getAngleOf(thing);
    const sin = Math.abs(Math.sin(angle));
    const cos = Math.abs(Math.cos(angle));
    const turnedWidth = width * cos + height * sin;
    const turnedHeight = width * sin + height * cos;
    return {
        x: (turnedWidth - width) / 2 + (isMarkerAtRight ? 0 : marker) + edge,
        y: (turnedHeight - height) / 2 + edge,
        width: turnedWidth + marker,
        height: turnedHeight,
    };
}

// Room in the row for a thing that is not in it, such as one that the author is dragging over it.
export type RoomInDrawer = { room: number };

// What stands side by side across the row: one thing, or, in a drawer of several rows, one for each. It is as long as the longest of them.
export type Rank = { start: number; length: number };

export type DrawerEntry = {
    thing: HTMLElement | undefined;
    footprint: Footprint;
    rank: Rank;
    // Which of the rows it is in, from 0.
    line: number;
    // Where it starts, from the start of the row, and how long it is: in the middle of its rank.
    start: number;
    length: number;
};

export type DrawerArrangement = {
    isUpright: boolean;
    // The row goes from right to left.
    isReversed: boolean;
    // How many rows there are, and whether the first of them is at the right, as in a standing drawer that reads from right to left.
    lines: number;
    areLinesReversed: boolean;
    // Whether what is scrolled out of sight lies in a stack at the end.
    isStacking: boolean;
    hasBlankBacks: boolean;
    // The part of the drawer in which its things show.
    opening: Box;
    ranks: Rank[];
    // The room between two ranks, and before the first and after the last.
    gap: number;
    gapAtEnds: number;
    entries: DrawerEntry[];
    // How far the row can scroll: 0 when all of it shows.
    maxScroll: number;
};

export const isRoom = (
    item: HTMLElement | RoomInDrawer,
): item is RoomInDrawer => "room" in item;

// Works out where the things stand in the drawer, in the order given.
export function arrangeDrawer(
    drawer: HTMLElement,
    items: (HTMLElement | RoomInDrawer)[],
): DrawerArrangement {
    const box = getBoxOf(drawer);
    const isUpright = isUprightDrawer(drawer);
    const page = drawer.closest(".bloom-page");
    const isPageRtl = !!page && getDirectionOfPage(page) === "rtl";
    const { controls, ends, rows: lines } = getDrawerOptions(drawer);
    const isStacking = ends === "stack";
    const gapAtEnds = isStacking ? kStackRoom : kGapAtEnds;
    // The buttons stand at the two ends, and the scrollbar along the side that is read last.
    const atEnds = controls === "buttons" ? kButtonRoom : kDrawerEdge;
    const alongX = isUpright ? kDrawerEdge : atEnds;
    const alongY = isUpright ? atEnds : kDrawerEdge;
    const bar = controls === "scrollbar" ? kScrollbarRoom - kDrawerEdge : 0;
    const opening = {
        left: box.left + alongX + (isUpright && isPageRtl ? bar : 0),
        top: box.top + alongY,
        width: Math.max(0, box.width - 2 * alongX - (isUpright ? bar : 0)),
        height: Math.max(0, box.height - 2 * alongY - (isUpright ? 0 : bar)),
    };
    // The drawer fills up rank by rank, so that the first things are the ones in sight.
    const ranks: Rank[] = [];
    const entries = items.map((item, i): DrawerEntry => {
        const thing = isRoom(item) ? undefined : item;
        const footprint = isRoom(item)
            ? { x: 0, y: 0, width: item.room, height: item.room }
            : getFootprintOf(item, isPageRtl);
        const length = isUpright ? footprint.height : footprint.width;
        const line = i % lines;
        if (line === 0) ranks.push({ start: 0, length: 0 });
        const rank = ranks[ranks.length - 1];
        rank.length = Math.max(rank.length, length);
        return { thing, footprint, rank, line, start: 0, length };
    });
    const openingLength = isUpright ? opening.height : opening.width;
    const gap =
        controls === "none" && !isStacking
            ? getGapThatCutsOne(ranks, openingLength)
            : kGapBetweenThings;
    let total = 0;
    ranks.forEach((rank, i) => {
        rank.start = i === 0 ? gapAtEnds : total + gap;
        total = rank.start + rank.length;
    });
    entries.forEach((entry) => {
        entry.start = entry.rank.start + (entry.rank.length - entry.length) / 2;
    });
    return {
        isUpright,
        isReversed: isPageRtl && !isUpright,
        lines,
        areLinesReversed: isPageRtl && isUpright,
        isStacking,
        hasBlankBacks:
            drawer.getAttribute(kDrawerStackLookAttribute) === "blank",
        opening,
        ranks,
        gap,
        gapAtEnds,
        entries,
        maxScroll: Math.max(
            0,
            (ranks.length > 0 ? total + gapAtEnds : 0) - openingLength,
        ),
    };
}

// Without buttons or a scrollbar, what says that there is more is a thing that is cut off at the end of the drawer. When the drawer would end between two
// things, or where hardly anything of one shows, or nearly all of it, this spaces the things a little differently.
function getGapThatCutsOne(ranks: Rank[], openingLength: number): number {
    const isCut = (gap: number) => {
        let start = kGapAtEnds;
        for (const { length } of ranks) {
            const shown = openingLength - start;
            const least = Math.min(length * 0.25, 20);
            if (shown < length + gap) {
                return shown >= least && shown <= length - least;
            }
            start += length + gap;
        }
        return true; // all of them fit
    };
    for (let more = 0; more <= 16; more++) {
        if (isCut(kGapBetweenThings + more)) return kGapBetweenThings + more;
        if (more <= 6 && isCut(kGapBetweenThings - more)) {
            return kGapBetweenThings - more;
        }
    }
    return kGapBetweenThings;
}

export const getOpeningLength = ({ isUpright, opening }: DrawerArrangement) =>
    isUpright ? opening.height : opening.width;

// Where a rank shows, from the start of the opening, when the row is scrolled this far, and how many cards lie over it in a stack: 0 for one that is
// in no stack, or on top of it. In between, a card is on its way over the one under it.
export type ShownRank = { along: number; cardsOver: number };

// In a drawer that stacks its things, a card that comes to the stack stops there. The next one slides over it, and pushes it on by a sliver
// while it does. So the cards move into the stacks and out of them without a jump.
export function getShownRank(
    arrangement: DrawerArrangement,
    rank: Rank,
    scroll: number,
): ShownRank {
    const along = rank.start - scroll;
    if (!arrangement.isStacking) return { along, cardsOver: 0 };
    const { ranks, gapAtEnds } = arrangement;
    const index = ranks.indexOf(rank);
    // How many cards lie over this one, going through its neighbors on the side of the row that shows. toGo says how far a neighbor still has to go to
    // lie wholly over the one before it, and step how far that is in all.
    const countOver = (
        toGoOf: (i: number) => { toGo: number; step: number },
        direction: 1 | -1,
    ) => {
        let count = 0;
        for (let i = index + direction; ranks[i]; i += direction) {
            const { toGo, step } = toGoOf(i);
            const over = Math.max(0, Math.min(1 - toGo / step, 1));
            if (over === 0) break;
            count += over;
        }
        return count;
    };
    if (along <= gapAtEnds) {
        const cardsOver = countOver(
            (i) => ({
                toGo: ranks[i].start - scroll - gapAtEnds,
                step: ranks[i].start - ranks[i - 1].start,
            }),
            1,
        );
        return {
            along: gapAtEnds - kSliver * Math.min(cardsOver, kMostSlivers),
            cardsOver,
        };
    }
    const far = getOpeningLength(arrangement) - gapAtEnds;
    const endOf = (r: Rank) => r.start + r.length - scroll;
    if (endOf(rank) >= far) {
        const cardsOver = countOver(
            (i) => ({
                toGo: far - endOf(ranks[i]),
                step: endOf(ranks[i + 1]) - endOf(ranks[i]),
            }),
            -1,
        );
        return {
            along:
                far - rank.length + kSliver * Math.min(cardsOver, kMostSlivers),
            cardsOver,
        };
    }
    return { along, cardsOver: 0 };
}

// Where the entry's thing has its left and top when the row is scrolled this far.
export function getPlaceInDrawer(
    arrangement: DrawerArrangement,
    { start, length, footprint, line, rank }: DrawerEntry,
    scroll: number,
): Place {
    const { isUpright, isReversed, opening, lines, areLinesReversed } =
        arrangement;
    const along =
        getShownRank(arrangement, rank, scroll).along + start - rank.start;
    const lineFromStart = areLinesReversed ? lines - 1 - line : line;
    // In the middle of its row.
    const getAcross = (room: number, size: number) =>
        (room / lines) * (lineFromStart + 0.5) - size / 2;
    if (isUpright) {
        return {
            x:
                opening.left +
                getAcross(opening.width, footprint.width) +
                footprint.x,
            y: opening.top + along + footprint.y,
        };
    }
    return {
        x:
            (isReversed
                ? opening.left + opening.width - along - length
                : opening.left + along) + footprint.x,
        y:
            opening.top +
            getAcross(opening.height, footprint.height) +
            footprint.y,
    };
}

// The clip-path that cuts the entry's thing off at the edge of the opening when the thing is at this place, or "" when
// all of it shows.
function getClipInDrawer(
    { opening }: DrawerArrangement,
    { thing, footprint }: DrawerEntry,
    place: Place,
): string {
    if (!thing) return "";
    const left = place.x - footprint.x;
    const top = place.y - footprint.y;
    if (
        left >= opening.left - 0.5 &&
        top >= opening.top - 0.5 &&
        left + footprint.width <= opening.left + opening.width + 0.5 &&
        top + footprint.height <= opening.top + opening.height + 0.5
    ) {
        return "";
    }
    // The corners of the opening, from the left top of the thing, turned back when the thing is turned.
    const { width, height } = getBoxOf(thing);
    const angle = -getAngleOf(thing);
    const right = opening.left + opening.width;
    const bottom = opening.top + opening.height;
    const corners = [
        [opening.left, opening.top],
        [right, opening.top],
        [right, bottom],
        [opening.left, bottom],
    ].map(([x, y]) => {
        const fromMiddleX = x - place.x - width / 2;
        const fromMiddleY = y - place.y - height / 2;
        const cornerX =
            fromMiddleX * Math.cos(angle) - fromMiddleY * Math.sin(angle);
        const cornerY =
            fromMiddleX * Math.sin(angle) + fromMiddleY * Math.cos(angle);
        const rounded = (n: number) => `${Math.round(n * 10) / 10}px`;
        return `${rounded(cornerX + width / 2)} ${rounded(cornerY + height / 2)}`;
    });
    return `polygon(${corners.join(", ")})`;
}

// How the entry's thing looks when the row is scrolled this far.
export type ShownThing = {
    place: Place;
    clip: string;
    // Undefined in a drawer that does not stack its things.
    card: ShownCard | undefined;
};
export type ShownCard = {
    // How many cards lie over it.
    cardsOver: number;
    showsBack: boolean;
};

export function showEntry(
    arrangement: DrawerArrangement,
    entry: DrawerEntry,
    scroll: number,
): ShownThing {
    const place = getPlaceInDrawer(arrangement, entry, scroll);
    const { cardsOver } = getShownRank(arrangement, entry.rank, scroll);
    return {
        place,
        // More cards than a stack shows would only show where they are bigger than those over them.
        clip:
            cardsOver > kMostSlivers + 0.5
                ? "polygon(0px 0px, 0px 0px, 0px 0px)"
                : getClipInDrawer(arrangement, entry, place),
        card: arrangement.isStacking
            ? {
                  cardsOver,
                  showsBack: arrangement.hasBlankBacks && cardsOver > 0.02,
              }
            : undefined,
    };
}

// The z-index of a card that nothing lies over, in what is saved and in Bloom's editor. In play the pieces are higher (Games2027.less).
const kTopCard = 10;
export const kTopCardInPlay = 1003;

// Makes the thing look like a card, and puts it over those that lie under it. The order of the page's HTML cannot do that, because at one end of the
// drawer the later card is on top, and at the other the earlier. Without a card, it is an ordinary thing again.
export function setCard(
    thing: HTMLElement,
    card: ShownCard | undefined,
    topLevel = kTopCard,
) {
    const { classList, style } = thing;
    const set = (name: string, wanted: boolean) => {
        if (classList.contains(name) !== wanted) classList.toggle(name, wanted);
    };
    dressAsCard(thing);
    if (!card && !classList.contains(kDrawerCardClass)) return;
    set(kDrawerCardClass, !!card);
    set(kDrawerCardBackClass, !!card?.showsBack);
    const level = card
        ? `${topLevel - Math.min(Math.ceil(card.cardsOver - 0.01), 5)}`
        : "";
    if (style.zIndex !== level) style.zIndex = level;
}

// Whether the middle of the thing is where its drawer shows it, going by the left and top of the thing, which in Bloom's editor
// are where it is seen. True of a thing that is in no drawer.
export function isInSightInEditor(thing: HTMLElement): boolean {
    const drawer = getDrawerOf(thing);
    if (!drawer) return true;
    // It lies under another card.
    if (thing.style.zIndex && thing.style.zIndex !== `${kTopCard}`)
        return false;
    const { opening } = arrangeDrawer(drawer, []);
    const { left, top, width, height } = getBoxOf(thing);
    const x = left + width / 2 - opening.left;
    const y = top + height / 2 - opening.top;
    return x > 0 && x < opening.width && y > 0 && y < opening.height;
}

export function setClip(thing: HTMLElement, clip: string) {
    // The one with the prefix is for iOS and Chrome 54, where the other cannot be set.
    const name = "clipPath" in thing.style ? "clip-path" : "-webkit-clip-path";
    if (!clip) {
        thing.style.removeProperty(name);
    } else if (thing.style.getPropertyValue(name) !== clip) {
        thing.style.setProperty(name, clip);
    }
}

// Moves the thing from its left and top without changing those. transform is left to scripts, and to things that the author has
// turned, except in browsers that have no translate (before Chrome 104 and iOS 14.5).
export function setTranslation(thing: HTMLElement, x: number, y: number) {
    const isMoved = Math.abs(x) >= 0.01 || Math.abs(y) >= 0.01;
    const rounded = (n: number) => `${Math.round(n * 100) / 100}px`;
    if ("translate" in thing.style) {
        if (isMoved) thing.style.translate = `${rounded(x)} ${rounded(y)}`;
        else if (thing.style.translate) {
            thing.style.removeProperty("translate");
        }
        return;
    }
    const style = (thing as HTMLElement).style;
    const own = style.transform.replace(/^translate\([^)]*\) ?/, "");
    const transform = isMoved
        ? `translate(${rounded(x)}, ${rounded(y)}) ${own}`.trim()
        : own;
    if (style.transform === transform) return;
    if (transform) style.transform = transform;
    else style.removeProperty("transform");
}

// Puts every thing of the page's drawers where it stands before anyone scrolls, cut off at the edge of its drawer, and
// takes away what showing the drawers added. This is what is saved. It works on a detached copy of a page too.
export function putDrawersAsSaved(page: HTMLElement) {
    page.querySelectorAll(`.${kDrawerControlClass}`).forEach((control) =>
        control.remove(),
    );
    page.querySelectorAll<HTMLElement>(`[${kInDrawerAttribute}]`).forEach(
        (thing) => {
            setTranslation(thing, 0, 0);
            // One that names no drawer of the page is not in one.
            if (!getDrawerOf(thing)) {
                setClip(thing, "");
                setCard(thing, undefined);
            }
        },
    );
    page.querySelectorAll<HTMLElement>(`[${kShowAsCardAttribute}]`).forEach(
        dressAsCard,
    );
    getDrawers(page).forEach((drawer) => {
        const arrangement = arrangeDrawer(
            drawer,
            getThingsInDrawer(drawer).filter((thing) => !isGone(thing)),
        );
        arrangement.entries.forEach((entry) => {
            const { place, clip, card } = showEntry(arrangement, entry, 0);
            setPlace(entry.thing!, place);
            setClip(entry.thing!, clip);
            setCard(entry.thing!, card);
        });
    });
}

export function setPlace(thing: HTMLElement, { x, y }: Place) {
    const rounded = (n: number) => `${Math.round(n * 100) / 100}px`;
    // Setting a style to what it is still counts as a change to whoever watches the page.
    if (thing.style.left !== rounded(x)) thing.style.left = rounded(x);
    if (thing.style.top !== rounded(y)) thing.style.top = rounded(y);
}
