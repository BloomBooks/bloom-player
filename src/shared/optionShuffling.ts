// Where the options of a game page go when its settings ask for shuffleOptions (gamePageSettings.ts):
// the choices of a Multiple Choice page, or the starting places of a drag page's pieces.
// dragActivityRuntime.ts moves them there when play starts, and back when it ends. This is shared with
// Bloom.
//
// Every order is equally likely, the author's included: a shuffle that always moved something would
// tell a player who knows the book which places the right answer is not in.

import { kChoiceMarkerRoom } from "./gameDrawer";
import { getPageOfButtons, getPlacesFromCheck } from "./gameButtonsPlace";
import { isChoiceRightToLeft, isPageRightToLeft } from "./gamePageDirection";
import { readGamePageSettings } from "./gamePageSettings";

// Values for an option's style.left and style.top.
export type OptionPlace = { x: string; y: string };

// Options with their new places, in the order of the places as the author laid them out: a column from
// its top, and a row from the side where the page starts to read.
export type OptionInPlace = { option: HTMLElement; place: OptionPlace };

type Rect = { left: number; top: number; width: number; height: number };

// Whether the page's settings ask for its options to be shuffled. A page whose settings cannot be
// read does not; startPlayingGamePage reports that.
export function doesPageShuffleOptions(page: HTMLElement): boolean {
    try {
        return readGamePageSettings(page).shuffleOptions;
    } catch {
        return false;
    }
}

// How many orders to try for one whose options fit.
const kMostTries = 200;

// Draws a random order for the options, which are where the author put them now, and works out where
// each goes. `random` gives numbers as Math.random does.
//
// Options of one size trade places exactly. When sizes differ, a column is stacked again from its top,
// and a row from its left, with the author's gaps between the places, so that a long option in a short
// one's place pushes the others along. In any other layout, each option is centered on its new place.
// An order in which an option would cover another, or something that no option covered before, or
// would leave the page, is drawn again.
export function drawPlacesForOptions(
    options: HTMLElement[],
    random: () => number,
): OptionInPlace[] {
    const authored = options.map((option) => ({
        option,
        place: { x: option.style.left, y: option.style.top },
    }));
    // The bubble of an option that has one is drawn apart from it, and would stay behind.
    if (options.length < 2 || options.some(hasDrawnBubble)) return authored;

    const rects = options.map(getRect);
    const isSameSize = rects.every(
        (rect) =>
            Math.abs(rect.width - rects[0].width) < 1 &&
            Math.abs(rect.height - rects[0].height) < 1,
    );
    // The places, in the order that a column or a row has them.
    const slots = options.map((_, i) => i);
    const { arrange, isRow } = getArrangement(rects, slots);
    const inReadingOrder = (placed: OptionInPlace[]) =>
        isRow && isPageRightToLeft(options[0]) ? placed.reverse() : placed;
    const fits = makeFitTest(options, rects);

    for (let i = 0; i < kMostTries; i++) {
        const order = shuffleEvenly(slots, random);
        if (isSameSize) {
            return inReadingOrder(
                slots.map((slot, i) => ({
                    option: options[order[i]],
                    place: authored[slot].place,
                })),
            );
        }
        const placed = arrange(order);
        if (fits(placed)) {
            const result = order.map((optionIndex, i) => {
                // The option's own box, without the room of its marker.
                const own = getMarkerRoomAtLeft(options[optionIndex]);
                return {
                    option: options[optionIndex],
                    place: {
                        x: `${placed[i].left + own}px`,
                        y: `${placed[i].top}px`,
                    },
                };
            });
            return inReadingOrder(result);
        }
    }
    return authored;
}

/** A copy of the items in which every order is as likely, also the one that they have. (shuffle in dragActivityRuntime.ts moves as many of them as it can.) */
export function shuffleEvenly<T>(items: T[], random: () => number): T[] {
    const result = items.slice();
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

// Sorts the slots as the layout has them, and returns the function that places options in them: given
// the index of the option for each slot, the box of each.
function getArrangement(
    rects: Rect[],
    slots: number[],
): { arrange: (order: number[]) => Rect[]; isRow: boolean } {
    const stackAlong = (
        start: "left" | "top",
        size: "width" | "height",
        acrossStart: "left" | "top",
        acrossSize: "width" | "height",
    ) => {
        const sorted = slots
            .slice()
            .sort((a, b) => rects[a][start] - rects[b][start]);
        const gaps = sorted.slice(1).map((slot, i) => {
            const before = rects[sorted[i]];
            return rects[slot][start] - (before[start] + before[size]);
        });
        // Options that the author let touch or overlap a little are still a column or a row.
        const smallest = Math.min(...rects.map((rect) => rect[size]));
        if (gaps.some((gap) => gap < -smallest / 4)) return undefined;
        sorted.forEach((slot, i) => (slots[i] = slot));
        // How far across its place an option goes: at its start or at its end, when the author lined
        // the options up there, or else in the middle.
        const isSame = (getEdge: (rect: Rect) => number) =>
            rects.every(
                (rect) => Math.abs(getEdge(rect) - getEdge(rects[0])) < 1,
            );
        const partBefore = isSame((rect) => rect[acrossStart])
            ? 0
            : isSame((rect) => rect[acrossStart] + rect[acrossSize])
              ? 1
              : 0.5;
        return (order: number[]) => {
            let next = rects[sorted[0]][start];
            return order.map((optionIndex, i) => {
                const slot = rects[sorted[i]];
                const { width, height } = rects[optionIndex];
                const placed: Rect = { left: 0, top: 0, width, height };
                placed[start] = next;
                next += placed[size] + (gaps[i] ?? 0);
                placed[acrossStart] =
                    slot[acrossStart] +
                    (slot[acrossSize] - placed[acrossSize]) * partBefore;
                return placed;
            });
        };
    };
    const column = stackAlong("top", "height", "left", "width");
    if (column) return { arrange: column, isRow: false };
    const row = stackAlong("left", "width", "top", "height");
    if (row) return { arrange: row, isRow: true };
    const arrange = (order: number[]) =>
        order.map((optionIndex, i) => {
            const slot = rects[slots[i]];
            const { width, height } = rects[optionIndex];
            return {
                left: slot.left + (slot.width - width) / 2,
                top: slot.top + (slot.height - height) / 2,
                width,
                height,
            };
        });
    return { arrange, isRow: false };
}

// Returns a function that says whether options placed in these boxes make a page as clear as the
// author's: no two options overlap more deeply than the author let two of them do.
function makeFitTest(
    options: HTMLElement[],
    rects: Rect[],
): (placed: Rect[]) => boolean {
    const getDeepestOverlap = (boxes: Rect[]) => {
        let deepest = 0;
        boxes.forEach((a, i) =>
            boxes.slice(i + 1).forEach((b) => {
                deepest = Math.max(deepest, getOverlapDepth(a, b));
            }),
        );
        return deepest;
    };
    const deepestAllowed = getDeepestOverlap(rects) + 1;
    const page = options[0].closest(".bloom-page");
    const area = options[0].offsetParent as HTMLElement | null;
    const mustStayClear = Array.from(
        page?.querySelectorAll<HTMLElement>(
            ".bloom-canvas-element, [data-target-of]",
        ) ?? [],
    )
        .filter(
            (elt) =>
                options.indexOf(elt) < 0 &&
                // The page's background, and what shows only once the page is answered.
                !elt.matches(
                    ".bloom-backgroundImage, .drag-item-correct, .drag-item-wrong, .bloom-unused-in-lang",
                ),
        )
        .map(getRect)
        .concat(getBoxesOfButtons(page, area))
        .filter((box) => !rects.some((rect) => overlap(rect, box)));
    const areaWidth = area?.offsetWidth || Infinity;
    const areaHeight = area?.offsetHeight || Infinity;
    const isOnArea = (rect: Rect) =>
        rect.left >= -1 &&
        rect.top >= -1 &&
        rect.left + rect.width <= areaWidth + 1 &&
        rect.top + rect.height <= areaHeight + 1;
    const mayLeaveArea = !rects.every(isOnArea);
    return (placed) =>
        getDeepestOverlap(placed) <= deepestAllowed &&
        (mayLeaveArea || placed.every(isOnArea)) &&
        !placed.some((rect) => mustStayClear.some((box) => overlap(rect, box)));
}

// The boxes of Check, Try Again and Show Answer, measured as the options are: from the corner of the area
// that the options are placed in, in its own pixels, whatever the page's zoom. Only Check shows when the
// order is drawn. The others have no box yet, so theirs is worked out from Check's: the template puts all
// three at a distance from the page's right and bottom edges. (Next and Play again take their room.)
function getBoxesOfButtons(
    page: Element | null,
    area: HTMLElement | null,
): Rect[] {
    const check = page?.querySelector(".check-button");
    const view = page?.ownerDocument.defaultView;
    if (!page || !area || !check || !view) return [];
    const areaBox = area.getBoundingClientRect();
    const zoom = areaBox.width / area.offsetWidth || 1;
    const box = check.getBoundingClientRect();
    if (!box.width) return [];
    const checkRect = {
        left: (box.left - areaBox.left) / zoom,
        top: (box.top - areaBox.top) / zoom,
        width: box.width / zoom,
        height: box.height / zoom,
    };
    const checkStyle = view.getComputedStyle(check);
    const result = [checkRect];
    const around = getPageOfButtons(page);
    const others =
        around &&
        getPlacesFromCheck(page, {
            width: around.clientWidth,
            height: around.clientHeight,
        });
    if (others) {
        return result.concat(
            others.map(({ left, top }) => ({
                ...checkRect,
                left: checkRect.left + left,
                top: checkRect.top + top,
            })),
        );
    }
    page.querySelectorAll(".try-again-button, .show-correct-button").forEach(
        (button) => {
            const style = view.getComputedStyle(button);
            const left = parseFloat(checkStyle.right) - parseFloat(style.right);
            const down =
                parseFloat(checkStyle.bottom) - parseFloat(style.bottom);
            if (isNaN(left) || isNaN(down)) return;
            result.push({
                ...checkRect,
                left: checkRect.left + left,
                top: checkRect.top + down,
            });
        },
    );
    return result;
}

// How far one box would have to move to leave the other; 0 when they are apart.
const getOverlapDepth = (a: Rect, b: Rect) =>
    Math.max(
        0,
        Math.min(
            a.left + a.width - b.left,
            b.left + b.width - a.left,
            a.top + a.height - b.top,
            b.top + b.height - a.top,
        ),
    );

const overlap = (a: Rect, b: Rect) => getOverlapDepth(a, b) > 1;

// The element's box, with the room of its marker.
function getRect(elt: HTMLElement): Rect {
    const px = (value: string) => parseFloat(value) || 0;
    return {
        left: px(elt.style.left) - getMarkerRoomAtLeft(elt),
        top: px(elt.style.top),
        width: (elt.offsetWidth || px(elt.style.width)) + getMarkerRoom(elt),
        height: elt.offsetHeight || px(elt.style.height),
    };
}

function getMarkerRoom(elt: HTMLElement): number {
    return elt.classList.contains("game-choice") &&
        elt.closest(".bloom-page")?.getAttribute("data-show-choice-markers") !==
            "false"
        ? kChoiceMarkerRoom
        : 0;
}

const getMarkerRoomAtLeft = (elt: HTMLElement) =>
    isChoiceRightToLeft(elt) ? 0 : getMarkerRoom(elt);

// data-bubble is JSON with backquotes for its quotes.
function hasDrawnBubble(option: HTMLElement): boolean {
    const style = /`style`:`([^`]*)`/.exec(
        option.getAttribute("data-bubble") ?? "",
    )?.[1];
    return style !== undefined && style !== "none";
}
