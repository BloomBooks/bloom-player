// The part of playing a game page that does not depend on what kind of game it is: counting the
// tries of the page's task, knowing when the page is finished, and offering Next and Play again on
// the finished page, as the page's settings (gamePageSettings.ts) ask. dragActivityRuntime.ts calls
// it, for the drag games and the Multiple Choice pages alike. This is shared with Bloom.
//
// A page's task is finished when the answer is right, when Show Answer has been pressed, or when
// its tries have run out. A finished page that names any setting shows Next, and Play again unless
// the game goes on after it (goesOnInGame); one that names none shows neither, as game pages did before these
// settings existed.
//
// Pages whose settings name the same addScoreTo add to one score while the book is open, and Play
// again on any of them starts all of them again. Each shows that score above it while it is being
// played (gameScoreDisplay.ts). A page whose settings ask for
// keepPlayerOnPageUntilFinished keeps the player until it is finished: the host asks
// isPlayerKeptOnPage, and hears of each change through the function that it gives
// setReportGamePageChange.

import {
    GamePageSettings,
    kDefaultGamePageSettings,
    readGamePageSettings,
    readGamePageSettingsOrDefaults,
    Scoring,
} from "./gamePageSettings";
import { getPagesOfSameGame, kGameAttribute } from "./gamesOfBook";
import { holdGameButtons } from "./doubleTap";
import { getAttentionWhenQuiet } from "./nextButtonAnimation";
import {
    ButtonsState,
    getFinishedButtonsOf,
    placeRow,
} from "./gameButtonsPlace";
import { Direction, getDirectionOfPage } from "./gamePageDirection";
import { forgetDragHint, startDragHint, stopDragHint } from "./dragHint";
import { startGettingAttention } from "./getAttention";
import { makeSvgIcon } from "./svgIcon";
import { updateGameExitButton } from "./gameExitButton";
import { GameValues, getOwnText } from "./gameValues";
import {
    makeRoomForGameScore,
    removeGameScore,
    showGameScore,
} from "./gameScoreDisplay";

// Classes put on the element just outside the page (the one that also gets drag-activity-wrong
// and the like), for the stylesheets of bloom-player and of Bloom's Games template to honor.
// On a finished page, Try Again and Show Answer are hidden (Check already is): Next and Play again
// take their place.
export const kGamePageFinishedClass = "game-page-finished";
// On a page whose settings do not offer Show Answer, it is hidden.
export const kGamePageHidesShowAnswerClass = "game-page-hides-show-answer";
// On a page without a Check button, that is hidden.
export const kGamePageHidesCheckClass = "game-page-hides-check";
// The buttons that this code adds to a finished page, side by side in one row.
export const kGameFinishedButtonsClass = "game-finished-buttons";
export const kGameNextButtonClass = "game-next-button";
export const kGamePlayAgainButtonClass = "game-play-again-button";

// leave is what a screen reader says for the X.
export type GameButtonWords = {
    next: string;
    playAgain: string;
    leave?: string;
};

// The host (bloom-player, or Bloom's editor) sets the words of the Next and Play again buttons on a
// page, in the language that it chooses. Until it does, they are English.
let getGameButtonWords: (page: HTMLElement) => GameButtonWords = () => ({
    next: "Next",
    playAgain: "Play again",
});

// The pictures on those buttons, for players who are learning to read: Material's "replay" and
// "arrow forward", as paths in a 24 x 24 box.
const kPlayAgainIcon =
    "M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z";
const kNextIcon = "M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z";

export function setGameButtonWords(
    getWords: (page: HTMLElement) => GameButtonWords,
) {
    getGameButtonWords = getWords;
}

// The host sets what Next does: go to the page with the given id, or to the next page when the id
// is undefined. Until it does, Next does nothing.
let goToPage: (pageId: string | undefined) => void = () => {};

export function setGoToPage(goTo: (pageId: string | undefined) => void) {
    goToPage = goTo;
}

// The host sets what the X of a page does (gameExitButton.ts). Until it does, the X does nothing.
let leaveGame: (page: HTMLElement) => void = () => {};

export function setLeaveGame(leave: (page: HTMLElement) => void) {
    leaveGame = leave;
}

// Goes to the page with the given id, or to the next page when the id is undefined, as the host
// does it.
export function goToPageOfBook(pageId: string | undefined) {
    goToPage(pageId);
}

// The host sets a function that hears whenever a page starts or stops being played, is finished,
// or is played again, so that it can ask isPlayerKeptOnPage again. Until it does, nobody hears.
let reportGamePageChange: (page: HTMLElement) => void = () => {};

export function setReportGamePageChange(report: (page: HTMLElement) => void) {
    reportGamePageChange = report;
}

type PlayingPageState = {
    settings: GamePageSettings;
    triesUsed: number;
    isFinished: boolean;
    // Whether what the player does on the page counts toward its score: not when the player has come
    // back to a page that has already finished its part of the score.
    countsTowardScore: boolean;
    // Puts the page back as it was when play began, for Play again.
    putPageBackAsAtStart: () => void;
};

const playingPages = new WeakMap<HTMLElement, PlayingPageState>();

// The pages being played now that add to each score, by the score's name, so that Play again on one
// of them can start the others again too.
const playingPagesOfScore = new Map<string, Set<HTMLElement>>();

export type GameScoreTotals = { tasksPlayed: number; tasksRight: number };

// What one page has added to its score: the tasks that it finished, how many of those were
// answered right, by the page's setting `scoring`, its points, and the most that it could have had. Most pages
// have one task; a page whose play comes from a script can have several, and its script can add points
// (scriptedGamePlay.ts).
export type ScoreOfPage = GameScoreTotals & {
    // All the tasks of the page, and what they can give, also when the player leaves before the last one.
    total: number;
    points: number;
    mostPoints: number;
};

// What a question answered right gives after this many wrong tries, and the most that it can give.
export function getPointsFor(
    scoring: Scoring,
    wrongTries: number,
): { points: number; most: number } {
    if (scoring === "fewerEachTry") {
        return { points: Math.max(3 - wrongTries, 1), most: 3 };
    }
    return {
        points: scoring === "firstTry" && wrongTries > 0 ? 0 : 1,
        most: 1,
    };
}

// The score of the game that the player played last, for a page after it that shows the score: that of its
// page, or of all the pages that add to the same score. ownValues are those that its script made up.
type PlayedGame = {
    score: ScoreOfPage;
    scoreName?: string;
    ownValues: OwnValues;
};
let lastGame: PlayedGame | undefined;
// The same for each game of the book, by its id.
const playedGames = new Map<string, PlayedGame>();

function noteScoreOfGame(page: HTMLElement, played: PlayedGame) {
    lastGame = played;
    const game = page.getAttribute(kGameAttribute);
    if (game) playedGames.set(game, played);
}

export type OwnValues = Record<string, string | number>;

/** What the texts and repeated pictures of a page can show of a score, by the names that authors type. */
export const getValuesOfScore = (
    score: Omit<ScoreOfPage, "tasksPlayed">,
    ownValues: OwnValues = {},
): OwnValues => ({
    right: score.tasksRight,
    total: score.total,
    points: score.points,
    mostPoints: score.mostPoints,
    ...ownValues,
});

// The values that this page, which is not played itself, can show (gameValues.ts): those of its own game, or, when it is in
// none, of the last one played. A page in no game shows none before a game has been played, so that a book without games
// keeps its braces.
export function getValuesOfLastGame(page?: Element): GameValues {
    const game = page?.getAttribute(kGameAttribute);
    const played = game ? playedGames.get(game) : lastGame;
    if (!game && !played) {
        return { getText: () => undefined, getLargest: () => undefined };
    }
    const name = played?.scoreName;
    const get = (key: keyof ScoreOfPage) =>
        name === undefined || !pagesOfScore.has(name)
            ? (played?.score[key] ?? 0)
            : sumOverPagesOfScore(name, (score) => score[key]);
    const values = getValuesOfScore(
        {
            tasksRight: get("tasksRight"),
            total: get("total"),
            points: get("points"),
            mostPoints: get("mostPoints"),
        },
        played?.ownValues,
    );
    return {
        getText: (key) => getOwnText(values, key),
        getLargest: () => undefined,
    };
}

// What each page has added to each score while the book is open, by the score's name. A page is
// known by its id, so that the player can leave it and come back; a page with no id by the element
// itself. A page counts once: playing it again after finishing it (when the player came back to it)
// does not change the score until Play again, or a link (startScoreAgainForLinkTo), starts the score
// afresh.
const pagesOfScore = new Map<
    string,
    Map<string | HTMLElement, ScoreOfPage & { isPageFinished: boolean }>
>();

const keyOfPage = (page: HTMLElement) => page.getAttribute("id") || page;

function sumOverPagesOfScore(
    scoreName: string,
    getNumber: (score: ScoreOfPage) => number,
): number {
    let sum = 0;
    pagesOfScore.get(scoreName)?.forEach((score) => (sum += getNumber(score)));
    return sum;
}

// The totals of the score that pages name with addScoreTo: how many tasks its pages have finished
// since the score last started, and how many of those count as right by the scoring of
// their page.
export function getTotalsOfScore(scoreName: string): GameScoreTotals {
    return {
        tasksPlayed: sumOverPagesOfScore(scoreName, (s) => s.tasksPlayed),
        tasksRight: sumOverPagesOfScore(scoreName, (s) => s.tasksRight),
    };
}

// The points of the score that pages name with addScoreTo: what the scoring of each page gives, plus
// those that a game's script added.
export function getPointsOfScore(scoreName: string): number {
    return sumOverPagesOfScore(scoreName, (s) => s.points);
}

// Forgets every score, and which pages of each are being played, as the host does when another
// book opens or the player goes away: a score lasts while its book is open. So does what the book's
// drag hint remembers.
export function forgetGameScores() {
    forgetDragHint();
    lastGame = undefined;
    playedGames.clear();
    pagesOfScore.clear();
    playingPagesOfScore.clear();
}

const getScoreName = (page: HTMLElement) =>
    readGamePageSettingsOrDefaults(page).addScoreTo;

// The player followed a link to the page with this id. When that is the first page of the book that adds
// to a score, the score starts again, so that a button that links there plays the whole game again.
// Following a link is something that the player chose to press; bloom-player does not call this when the
// player turns pages, presses Next or goes back, so looking back through a finished game keeps the
// score. pages are those of the book, in order. Call it before going to the page.
export function startScoreAgainForLinkTo(pageId: string, pages: HTMLElement[]) {
    const linkedPage = pages.find((page) => page.getAttribute("id") === pageId);
    if (!linkedPage) return;
    const scoreName = getScoreName(linkedPage);
    if (
        scoreName === undefined ||
        pages.find((page) => getScoreName(page) === scoreName) !== linkedPage
    ) {
        return;
    }
    pagesOfScore.delete(scoreName);
}

// The player pressed Play again on a page beside the game, such as the one with its score. The game starts at the page with
// this id, and what its pages add to starts again, wherever in the score that page comes.
export function startScoreOfGameAgain(pageId: string, pages: HTMLElement[]) {
    const start = pages.find((page) => page.id === pageId);
    if (!start) return;
    getPagesOfSameGame(start, pages).forEach((page) => {
        const scoreName = getScoreName(page);
        if (scoreName !== undefined) pagesOfScore.delete(scoreName);
    });
}

// Whether the host should keep the player on this page now: the page's settings ask for that, and
// its task is not finished yet. False for a page that is not being played.
export function isPlayerKeptOnPage(page: HTMLElement): boolean {
    const state = playingPages.get(page);
    return (
        !!state &&
        state.settings.keepPlayerOnPageUntilFinished &&
        !state.isFinished
    );
}

// Makes the room above the page for its score, if it adds to one, before the page is played, so that
// it does not change size when play starts or stops. bloom-player calls it on each game page as it
// loads a book; it is not for a page that will be saved. `shownIn` is the document that will show
// the page.
export function prepareGamePageForScore(page: HTMLElement, shownIn: Document) {
    if (readGamePageSettingsOrDefaults(page).addScoreTo !== undefined) {
        makeRoomForGameScore(page, shownIn);
    }
}

// A page whose settings cannot be read is reported with console.error and played as a page that
// names no setting, so that the player can still turn away from it.
function readSettingsToPlay(page: HTMLElement): GamePageSettings {
    try {
        return readGamePageSettings(page);
    } catch (e) {
        console.error(e);
        return { ...kDefaultGamePageSettings };
    }
}

// Starts the count of tries and the finished state of a page that is about to be played.
// putPageBackAsAtStart is what Play again calls to put the page back as it was at the start.
// Calling it again for the same page starts afresh with the new putPageBackAsAtStart, so code that
// plays a kind of page that prepareActivity does not fully reset calls it after prepareActivity
// with its own.
export function startPlayingGamePage(
    page: HTMLElement,
    putPageBackAsAtStart: () => void,
) {
    const settings = readSettingsToPlay(page);
    removeWhatPlayAdded(page);
    forgetPlayingPageOfScore(page);
    playingPages.set(page, {
        settings,
        triesUsed: 0,
        isFinished: false,
        countsTowardScore: !(
            settings.addScoreTo !== undefined &&
            pagesOfScore.get(settings.addScoreTo)?.get(keyOfPage(page))
                ?.isPageFinished
        ),
        putPageBackAsAtStart,
    });
    if (settings.addScoreTo !== undefined) {
        let pages = playingPagesOfScore.get(settings.addScoreTo);
        if (!pages) {
            pages = new Set<HTMLElement>();
            playingPagesOfScore.set(settings.addScoreTo, pages);
        }
        pages.add(page);
        showScoreOnItsPages(settings.addScoreTo);
    }
    setWrapperClass(
        page,
        kGamePageHidesShowAnswerClass,
        !settings.offerShowAnswer,
    );
    updateGameExitButton(
        page,
        getGameButtonWords(page).leave ?? "Leave this game",
        () => leaveGame(page),
    );
    startDragHint(page);
    reportGamePageChange(page);
}

// Ends play of the page: takes off the buttons and classes that play added. Works on any page it is
// given, a detached copy of a playing page too, since Bloom saves from such a copy.
export function stopPlayingGamePage(page: HTMLElement) {
    removeWhatPlayAdded(page);
    const wasPlaying = playingPages.has(page);
    forgetPlayingPageOfScore(page);
    playingPages.delete(page);
    if (wasPlaying) {
        stopDragHint();
        reportGamePageChange(page);
    }
}

function forgetPlayingPageOfScore(page: HTMLElement) {
    const scoreName = playingPages.get(page)?.settings.addScoreTo;
    if (scoreName === undefined) return;
    const pages = playingPagesOfScore.get(scoreName);
    pages?.delete(page);
    if (pages && pages.size === 0) playingPagesOfScore.delete(scoreName);
}

// Whether the page is being played and its task is over.
export function isPlayingPageFinished(page: HTMLElement): boolean {
    return !!playingPages.get(page)?.isFinished;
}

// The settings of a page being played, or the defaults for a page that is not.
export function getSettingsOfPlayingPage(page: HTMLElement): GamePageSettings {
    return playingPages.get(page)?.settings ?? { ...kDefaultGamePageSettings };
}

// The player's answer was right: the page's task is finished.
export function recordRightAnswer(page: HTMLElement) {
    finishGamePage(page, true);
}

// The player's answer was wrong: one more try is used. When that was the last one the page allows,
// the task counts as wrong and the page is finished.
export function recordWrongAnswer(page: HTMLElement) {
    const state = playingPages.get(page);
    if (!state || state.isFinished) return;
    state.triesUsed++;
    const limit = state.settings.allowTriesPerTask;
    if (limit !== undefined && state.triesUsed >= limit) {
        finishGamePage(page, false);
    }
}

// The player pressed Show Answer: the page's task is finished.
export function recordShowAnswer(page: HTMLElement) {
    finishGamePage(page, false);
}

function finishGamePage(page: HTMLElement, wasRight: boolean) {
    const state = playingPages.get(page);
    if (!state || state.isFinished) return;
    const { points, most } = getPointsFor(
        state.settings.scoring,
        state.triesUsed,
    );
    recordScoreOfPage(page, {
        tasksPlayed: 1,
        total: 1,
        tasksRight: wasRight && points > 0 ? 1 : 0,
        points: wasRight ? points : 0,
        mostPoints: most,
    });
    markGamePageFinished(page);
    if (state.settings.pageSetsAnySetting) {
        showNextAndPlayAgain(page, wasRight ? "correct" : "wrong");
    }
}

// The player has come to this game. Until they answer something in a game, a later page shows the score of the
// first one that they came to.
export function noteGameNotYetAnswered(page: HTMLElement, score: ScoreOfPage) {
    const scoreName = playingPages.get(page)?.settings.addScoreTo;
    const game = page.getAttribute(kGameAttribute);
    if (game ? playedGames.has(game) : lastGame) return;
    noteScoreOfGame(page, { score, scoreName, ownValues: {} });
}

// Sets what the page has added so far to the score that it names, if it names one. A page of one
// task is recorded once, when it finishes; the play of a page with several tasks calls this as each
// one ends.
export function recordScoreOfPage(
    page: HTMLElement,
    score: ScoreOfPage,
    ownValues: OwnValues = {},
) {
    const state = playingPages.get(page);
    const scoreName = state?.settings.addScoreTo;
    if (state) noteScoreOfGame(page, { score, scoreName, ownValues });
    if (!state?.countsTowardScore || scoreName === undefined) return;
    let pages = pagesOfScore.get(scoreName);
    if (!pages) {
        pages = new Map();
        pagesOfScore.set(scoreName, pages);
    }
    pages.set(keyOfPage(page), {
        ...score,
        isPageFinished: state.isFinished,
    });
    showScoreOnItsPages(scoreName);
}

// The page is finished: it no longer keeps the player, and its part of the score stands. Record its
// score first.
export function markGamePageFinished(page: HTMLElement) {
    const state = playingPages.get(page);
    if (!state || state.isFinished) return;
    state.isFinished = true;
    const scoreName = state.settings.addScoreTo;
    if (scoreName !== undefined) {
        const score = pagesOfScore.get(scoreName)?.get(keyOfPage(page));
        if (score) score.isPageFinished = true;
    }
    reportGamePageChange(page);
}

// Offers Next and Play again on a finished page, in place of Check, Try Again and Show Answer.
// The one that is the next thing to press may ask for attention. state says after which answer, for a page where they stand somewhere else then.
export function showNextAndPlayAgain(
    page: HTMLElement,
    state = getStateShown(page),
) {
    showFinishedButtons(
        page,
        describeFinishedButtons(
            page,
            () => playAgain(page),
            () => goToPage(getSettingsOfPlayingPage(page).goToPageWhenFinished),
        ),
        state,
    );
    const toPress = page.querySelector<HTMLElement>(
        `.${kGameFinishedButtonsClass} .${
            hasNextPage(page) ? kGameNextButtonClass : kGamePlayAgainButtonClass
        }`,
    );
    if (toPress) getAttentionWhenQuiet(page, toPress);
}

// Whether Next goes anywhere. In bloom-player the pages of a book are slides in a row. In Bloom's Play tab there is one page, and Next always does something.
function hasNextPage(page: HTMLElement): boolean {
    const slide = page.closest(".swiper-slide");
    return (
        !slide ||
        !!slide.nextElementSibling ||
        getSettingsOfPlayingPage(page).goToPageWhenFinished !== undefined
    );
}

// After which answer Next comes, for its place. The solution comes after a wrong answer. A script that shows neither the Correct nor the Wrong
// screen can offer Next, too; the author sees and moves it on the Correct tab.
function getStateShown(page: HTMLElement): ButtonsState {
    return page.closest(".drag-activity-wrong, .drag-activity-solution")
        ? "wrong"
        : "correct";
}

// Offers only Next, which does the action given: a page with several tasks shows it after each task
// but the last.
export function showNextButton(page: HTMLElement, action: () => void) {
    showFinishedButtons(
        page,
        [describeNextButton(page, action)],
        getStateShown(page),
    );
    getAttentionWhenQuiet(
        page,
        page.querySelector<HTMLElement>(
            `.${kGameFinishedButtonsClass} .${kGameNextButtonClass}`,
        )!,
    );
}

type FinishedButton = { className: string; words: string; action: () => void };

const describeNextButton = (
    page: HTMLElement,
    action: () => void,
): FinishedButton => ({
    className: kGameNextButtonClass,
    words: getGameButtonWords(page).next,
    action,
});

function describeFinishedButtons(
    page: HTMLElement,
    again: () => void,
    goOn: () => void,
): FinishedButton[] {
    return getFinishedButtonsOf(page).map((button) =>
        button === "next"
            ? describeNextButton(page, goOn)
            : {
                  className: kGamePlayAgainButtonClass,
                  words: getGameButtonWords(page).playAgain,
                  action: again,
              },
    );
}

function makeRowOfButtons(
    page: HTMLElement,
    buttons: FinishedButton[],
): HTMLElement {
    const row = page.ownerDocument.createElement("div");
    // bloom-ui keeps the row out of anything Bloom saves.
    row.classList.add(kGameFinishedButtonsClass, "bloom-ui");
    row.setAttribute("dir", getDirectionOfPage(page));
    buttons.forEach(({ className, words, action }) =>
        row.appendChild(makeButton(page, className, words, action)),
    );
    return row;
}

// Play again and Next as a finished page shows them, but doing nothing, for the author to see where they stand.
export function makePictureOfFinishedButtons(page: HTMLElement): HTMLElement {
    const doNothing = () => {};
    return makeRowOfButtons(
        page,
        describeFinishedButtons(page, doNothing, doNothing),
    );
}

// Hides Check, Try Again and Show Answer, and puts these buttons in one row, so that their words never overlap: where the author has put the buttons, or where
// Check was, at the edge of the page where the template puts its buttons.
function showFinishedButtons(
    page: HTMLElement,
    buttons: FinishedButton[],
    state: ButtonsState,
) {
    removeWhatFinishingAdded(page);
    setWrapperClass(page, kGamePageFinishedClass, true);
    const row = makeRowOfButtons(page, buttons);
    const checkButton = page.querySelector(".check-button");
    if (checkButton && checkButton.parentElement) {
        if (!placeRow(row, page, state)) {
            const style = checkButton.getAttribute("style");
            if (style) row.setAttribute("style", style);
            // Check may be dim, on a page whose script has not enabled it.
            row.style.opacity = "";
        }
        checkButton.parentElement.insertBefore(row, checkButton.nextSibling);
    } else {
        page.appendChild(row);
    }
    holdGameButtons(page);
}

function showScoreOnItsPages(scoreName: string) {
    const totals = getTotalsOfScore(scoreName);
    playingPagesOfScore
        .get(scoreName)
        ?.forEach((page) => showGameScore(page, totals));
}

// Starts the page again from the start, with no tries used. When the page adds to a score, the
// score starts afresh, and so does every other page of that score that is being played; a page of
// the score that is not being played now starts afresh anyway when the player comes back to it.
// The player stays on the page where they pressed Play again.
function playAgain(page: HTMLElement) {
    const state = playingPages.get(page);
    if (!state) return;
    const scoreName = state.settings.addScoreTo;
    if (scoreName === undefined) {
        startPageAgain(page);
        return;
    }
    pagesOfScore.delete(scoreName);
    showScoreOnItsPages(scoreName);
    // Copy the set first: a page's putPageBackAsAtStart could start the page playing again
    // (startPlayingGamePage), which takes it out of the set and puts it back.
    Array.from(playingPagesOfScore.get(scoreName) ?? []).forEach(
        startPageAgain,
    );
}

function startPageAgain(page: HTMLElement) {
    const state = playingPages.get(page);
    if (!state) return;
    removeWhatFinishingAdded(page);
    state.triesUsed = 0;
    state.isFinished = false;
    state.countsTowardScore = true;
    state.putPageBackAsAtStart();
    startGettingAttention(page);
    holdGameButtons(page);
    reportGamePageChange(page);
}

function makeButton(
    page: HTMLElement,
    className: string,
    words: string,
    action: () => void,
): HTMLElement {
    const button = page.ownerDocument.createElement("button");
    // game-button gives it the template's look.
    button.classList.add("game-button", className);
    button.textContent = words;
    const direction = getDirectionOfPage(page);
    if (className === kGameNextButtonClass) {
        button.appendChild(makeIcon(page, kNextIcon, "after", direction));
    } else {
        button.insertBefore(
            makeIcon(page, kPlayAgainIcon, "before", direction),
            button.firstChild,
        );
    }
    button.addEventListener("click", (e) => {
        // In bloom-player, a click would otherwise also toggle the toolbars.
        e.preventDefault();
        e.stopPropagation();
        action();
    });
    return button;
}

// A picture that goes before or after the words of a button, in the color of the words. Its look is in
// its own style, because a published book brings its own copy of the games stylesheet.
function makeIcon(
    page: HTMLElement,
    path: string,
    place: "before" | "after",
    direction: Direction,
): SVGElement {
    const icon = makeSvgIcon(page.ownerDocument, path, 20);
    // The words already say it to a screen reader.
    icon.setAttribute("aria-hidden", "true");
    icon.style.fill = "currentColor";
    icon.style.verticalAlign = "middle";
    const isLeftOfWords = (place === "before") === (direction === "ltr");
    icon.style[isLeftOfWords ? "marginRight" : "marginLeft"] = "4px";
    // Next points the way that the pages turn.
    if (place === "after" && direction === "rtl") {
        icon.style.transform = "scaleX(-1)";
    }
    return icon;
}

// Takes away the buttons that showNextAndPlayAgain or showNextButton added.
export function removeWhatFinishingAdded(page: HTMLElement) {
    page.querySelectorAll(`.${kGameFinishedButtonsClass}`).forEach((row) =>
        row.remove(),
    );
    setWrapperClass(page, kGamePageFinishedClass, false);
}

function removeWhatPlayAdded(page: HTMLElement) {
    removeWhatFinishingAdded(page);
    setWrapperClass(page, kGamePageHidesShowAnswerClass, false);
    removeGameScore(page);
}

function setWrapperClass(
    page: HTMLElement,
    className: string,
    wanted: boolean,
) {
    page.parentElement?.classList.toggle(className, wanted);
}
