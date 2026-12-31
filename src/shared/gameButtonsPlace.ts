// Where the buttons of a game page stand: Check, Try Again, Show Answer, Next and Play again. They are one row, which the author can move in Bloom.
// docs/scripted-games/game-buttons.md in Bloom's repo describes the HTML. This is shared with Bloom.
//
// A page whose author never moved them has none of the attributes below, and nothing here touches it: its buttons stand where the
// style of each says, as they always have.

import { getDirectionOfPage } from "./gamePageDirection";
import {
    goesOnInGame,
    readGamePageSettingsOrDefaults,
} from "./gamePageSettings";
import { kGameScriptAttribute, kGameScriptUsesAttribute } from "./gamesOfBook";

// The states of a game page in which its buttons can have a place of their own. They are also three of the tabs of Bloom's editor.
export type ButtonsState = "start" | "wrong" | "correct";

// The place of the row on the page. The place of "start" holds for the other two states, unless they have one of their own.
export const kButtonsPlaceAttributes: Record<ButtonsState, string> = {
    start: "data-game-buttons",
    wrong: "data-game-buttons-wrong",
    correct: "data-game-buttons-correct",
};

// Percentages of the page's margin box, so that the row stays on the page when the page gets another size.
export type ButtonsPlace = {
    // The row grows away from this side when its words are longer, or both ways from the middle.
    side: "left" | "center" | "right";
    // How far the row is from that side, or its middle from the left.
    along: number;
    edge: "top" | "bottom";
    // How far the row is from that edge.
    away: number;
};
type Size = { width: number; height: number };
type Box = Size & { left: number; top: number };

export const kButtonWidth = 50;
export const kButtonHeight = 36;
export const kButtonGap = 10;

export function parseButtonsPlace(
    value: string | null,
): ButtonsPlace | undefined {
    const number = "(\\d+(?:\\.\\d+)?)%";
    const match = new RegExp(
        `^(left|center|right) ${number} (top|bottom) ${number}$`,
    ).exec(value ?? "");
    if (!match) return undefined;
    return {
        side: match[1] as ButtonsPlace["side"],
        along: Number(match[2]),
        edge: match[3] as ButtonsPlace["edge"],
        away: Number(match[4]),
    };
}

const toPercent = (n: number) => `${Math.round(n * 100) / 100}%`;
export const formatButtonsPlace = (place: ButtonsPlace): string =>
    `${place.side} ${toPercent(place.along)} ${place.edge} ${toPercent(place.away)}`;

// The page's own place for the state, or the one that holds for it. Undefined where the author never moved the buttons.
export const getButtonsPlace = (
    page: Element,
    state: ButtonsState,
): ButtonsPlace | undefined =>
    parseButtonsPlace(page.getAttribute(kButtonsPlaceAttributes[state])) ??
    parseButtonsPlace(page.getAttribute(kButtonsPlaceAttributes.start));

// ---------- the rule for a row that the author moves ----------

const clamp = (n: number, least: number, most: number) =>
    Math.max(least, Math.min(n, Math.max(least, most)));

// The place for a row that the author has put there: at the side of the page where it is, or in the middle third. It is moved as far as it takes for the
// row to stay on the page when it is as wide as its longest words may make it (room).
export function choosePlace(
    row: Box,
    page: Size,
    room: number,
    // The distances are multiples of this, in pixels.
    step = 0,
): ButtonsPlace {
    const snap = (n: number) => (step > 0 ? Math.round(n / step) * step : n);
    const widest = Math.max(room, row.width);
    const middle = row.left + row.width / 2;
    let side: ButtonsPlace["side"] = "center";
    let along: number;
    if (middle < page.width / 3) {
        side = "left";
        along = clamp(snap(row.left), 0, page.width - widest);
    } else if (middle > (page.width * 2) / 3) {
        side = "right";
        along = clamp(
            snap(page.width - row.left - row.width),
            0,
            page.width - widest,
        );
    } else if (widest >= page.width) {
        along = page.width / 2;
    } else {
        // Steps from the middle of the page, so that a row can stand exactly there.
        along = clamp(
            page.width / 2 + snap(middle - page.width / 2),
            widest / 2,
            page.width - widest / 2,
        );
    }
    const isAtTop = row.top + row.height / 2 < page.height / 2;
    const away = clamp(
        snap(isAtTop ? row.top : page.height - row.top - row.height),
        0,
        page.height - row.height,
    );
    return {
        side,
        along: (along / page.width) * 100,
        edge: isAtTop ? "top" : "bottom",
        away: (away / page.height) * 100,
    };
}

// Where a row of that size stands on a page of that size.
export function getRowBox(place: ButtonsPlace, row: Size, page: Size): Box {
    const along = (place.along / 100) * page.width;
    const away = (place.away / 100) * page.height;
    let left = along;
    if (place.side === "right") left = page.width - along - row.width;
    if (place.side === "center") left = along - row.width / 2;
    return {
        ...row,
        left,
        top: place.edge === "top" ? away : page.height - away - row.height,
    };
}

// ---------- which buttons there are ----------

export type GameButton =
    | "check"
    | "tryAgain"
    | "showAnswer"
    | "playAgain"
    | "next";

// In data-game-script-uses: the script of the page judges no answers, so that the page has no game buttons.
export const kJudgesNothing = "judges-nothing";

/** The buttons of a finished page that has any. */
export const getFinishedButtonsOf = (page: Element): ("playAgain" | "next")[] =>
    // Only the end of a game, or of a level, offers to start it again.
    goesOnInGame(page) ? ["next"] : ["playAgain", "next"];

/** Whether the page has a Next of its own once it is finished. The older games that set nothing have none. */
export const offersNext = (page: Element): boolean =>
    getButtonsOf(page, "correct").includes("next");

// The buttons that a reader can get in this state of the page, by its settings, in the order in which they are read. Where a page has a limit of more than one
// try, a wrong answer brings Try Again, until the last one.
export function getButtonsOf(page: Element, state: ButtonsState): GameButton[] {
    const uses = page.getAttribute(kGameScriptUsesAttribute) ?? "";
    if (uses.split(/\s+/).includes(kJudgesNothing)) return [];
    const { allowTriesPerTask, offerShowAnswer, showCheckButton, ...others } =
        readGamePageSettingsOrDefaults(page);
    const isScripted = page.hasAttribute(kGameScriptAttribute);
    const finished: GameButton[] =
        others.pageSetsAnySetting || isScripted
            ? getFinishedButtonsOf(page)
            : [];
    if (state === "start") return showCheckButton ? ["check"] : [];
    if (state === "correct") return finished;
    // A script that shows no Wrong screen offers no Try Again. Its Next stands where the Correct tab has it, after a wrong answer too.
    if (isScripted && !showsResultScreens(page)) return [];
    if (allowTriesPerTask === 1) return finished;
    // Bloom's own games without Check say at once that an answer is wrong, and show a result only when that was the last try.
    if (!showCheckButton && !isScripted) {
        return allowTriesPerTask === undefined ? [] : finished;
    }
    return offerShowAnswer ? ["tryAgain", "showAnswer"] : ["tryAgain"];
}

// scriptedGamePlay.ts has this setting to itself.
function showsResultScreens(page: Element): boolean {
    try {
        return (
            JSON.parse(page.getAttribute("data-game-settings") || "{}")
                .showResultScreens !== false
        );
    } catch {
        return true;
    }
}

// ---------- the buttons of the page's HTML ----------

const kClasses = {
    check: "check-button",
    tryAgain: "try-again-button",
    showAnswer: "show-correct-button",
};

// The buttons of a page of the Games template. The older choosing pages of the Activity template have none that this is about.
export const findGameButton = (
    page: Element,
    button: keyof typeof kClasses,
): HTMLElement | null =>
    // Not `:not(.bloom-ui *)`, which Chrome before 88 cannot read.
    Array.from(
        page.querySelectorAll<HTMLElement>(`.game-button.${kClasses[button]}`),
    ).find((elt) => !elt.parentElement?.closest(".bloom-ui")) ?? null;

export const canButtonsMove = (page: Element): boolean =>
    !!findGameButton(page, "check");

// The box that the places are percentages of.
export const getPageOfButtons = (page: Element): HTMLElement | null =>
    findGameButton(page, "check")?.offsetParent as HTMLElement | null;

// Puts something at the place, and this many pixels on from there: to the left when it is at the right, or else to the right.
// !important, because the stylesheets of older players place Try Again and Show Answer so on a page that reads from right to left.
function putAt(elt: HTMLElement, place: ButtonsPlace, on: number) {
    const along =
        on === 0
            ? toPercent(place.along)
            : `calc(${toPercent(place.along)} ${on < 0 ? "-" : "+"} ${Math.abs(on)}px)`;
    const away = toPercent(place.away);
    const isAtRight = place.side === "right";
    const isAtTop = place.edge === "top";
    const set = (name: string, wanted: string) =>
        elt.style.setProperty(name, wanted, "important");
    set("left", isAtRight ? "auto" : along);
    set("right", isAtRight ? along : "auto");
    set("top", isAtTop ? away : "auto");
    set("bottom", isAtTop ? "auto" : away);
}

// Puts a button with a picture at the place, as the one that is so many pixels from the left of a row of this width.
function putInRowAt(
    button: HTMLElement,
    place: ButtonsPlace,
    left: number,
    rowWidth: number,
) {
    if (place.side === "left") putAt(button, place, left);
    else if (place.side === "center") putAt(button, place, left - rowWidth / 2);
    else putAt(button, place, rowWidth - left - kButtonWidth);
}

// The buttons of a wrong answer from left to right. Try Again is the first to be read.
function getWrongRow(
    page: Element,
    isRightToLeft: boolean,
): ("tryAgain" | "showAnswer")[] {
    const wanted = getButtonsOf(page, "wrong");
    // Where the page never shows them, their place still says where they would be.
    const row: ("tryAgain" | "showAnswer")[] =
        wanted.includes("tryAgain") && !wanted.includes("showAnswer")
            ? ["tryAgain"]
            : ["tryAgain", "showAnswer"];
    return isRightToLeft ? row.reverse() : row;
}

const widthOfRow = (count: number) =>
    count * kButtonWidth + (count - 1) * kButtonGap;

// Puts Check, Try Again and Show Answer where the page says, if it does. inPlay: a page that reads from right to left has Try Again at the right, which a
// book does not save, because it can be read in another language.
export function placeGameButtons(page: Element, inPlay: boolean) {
    const check = findGameButton(page, "check");
    if (!check) return;
    const start = getButtonsPlace(page, "start");
    if (start) putInRowAt(check, start, 0, kButtonWidth);
    const wrong = getButtonsPlace(page, "wrong");
    if (!wrong) return;
    const row = getWrongRow(page, inPlay && getDirectionOfPage(page) === "rtl");
    row.forEach((name, i) => {
        const button = findGameButton(page, name);
        if (button) {
            putInRowAt(
                button,
                wrong,
                i * (kButtonWidth + kButtonGap),
                widthOfRow(row.length),
            );
        }
    });
}

// Puts a row that is as wide as its words where the buttons of the state stand. Returns false for a page whose buttons nobody has moved.
export function placeRow(
    row: HTMLElement,
    page: Element,
    state: ButtonsState,
): boolean {
    const place = getButtonsPlace(page, state);
    if (!place) return false;
    putRowAt(row, place);
    return true;
}
export function putRowAt(row: HTMLElement, place: ButtonsPlace) {
    putAt(row, place, 0);
    row.style.transform = place.side === "center" ? "translateX(-50%)" : "";
}

// How far Try Again and Show Answer are from Check, in pixels, when the page says where they stand. (Both are hidden while Check shows, so they can't be measured.)
export function getPlacesFromCheck(
    page: Element,
    size: Size,
): { left: number; top: number }[] | undefined {
    const start = getButtonsPlace(page, "start");
    const wrong = getButtonsPlace(page, "wrong");
    if (!start || !wrong) return undefined;
    const button = { width: kButtonWidth, height: kButtonHeight };
    const check = getRowBox(start, button, size);
    const count = getWrongRow(page, false).length;
    const row = getRowBox(wrong, { ...button, width: widthOfRow(count) }, size);
    return Array.from({ length: count }, (_, i) => ({
        left: row.left + i * (kButtonWidth + kButtonGap) - check.left,
        top: row.top - check.top,
    }));
}
