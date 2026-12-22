// The part of playing a game page that does not depend on what kind of game it is: counting the
// tries of the page's task, knowing when the page is finished, and offering Next and Play again on
// the finished page, as the page's settings (gamePageSettings.ts) ask. bloom-player's drag code
// (dragActivityRuntime.ts) calls it, and so will the code that plays Bloom's Multiple Choice pages,
// which imports it from the bloom-player package. This is shared with Bloom.
//
// A page's task is finished when the answer is right, when Show Answer has been pressed, or when
// its tries have run out. A finished page that names any setting shows Next and Play again; one
// that names none shows neither, as game pages did before these settings existed.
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
} from "./gamePageSettings";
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
// The buttons that this code adds to a finished page, side by side in one row.
export const kGameFinishedButtonsClass = "game-finished-buttons";
export const kGameNextButtonClass = "game-next-button";
export const kGamePlayAgainButtonClass = "game-play-again-button";

export type GameButtonWords = { next: string; playAgain: string };

// The host (bloom-player, or Bloom's editor) sets the words of the Next and Play again buttons, in
// the player's interface language. Until it does, they are English.
let getGameButtonWords: () => GameButtonWords = () => ({
    next: "Next",
    playAgain: "Play again",
});

export function setGameButtonWords(getWords: () => GameButtonWords) {
    getGameButtonWords = getWords;
}

// The host sets what Next does: go to the page with the given id, or to the next page when the id
// is undefined. Until it does, Next does nothing.
let goToPage: (pageId: string | undefined) => void = () => {};

export function setGoToPage(goTo: (pageId: string | undefined) => void) {
    goToPage = goTo;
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
    // Puts the page back as it was when play began, for Play again.
    putPageBackAsAtStart: () => void;
};

const playingPages = new WeakMap<HTMLElement, PlayingPageState>();

// The pages being played now that add to each score, by the score's name, so that Play again on one
// of them can start the others again too.
const playingPagesOfScore = new Map<string, Set<HTMLElement>>();

// Each score's finished tasks while the book is open, by the score's name: for each page that
// finished its task since the score last started, whether its answer was right. A page is known by
// its id, so that the player can leave it and come back; a page with no id by the element itself.
// A page counts once: finishing it again (after the player came back to it) does not change the
// score until Play again starts the score afresh.
const finishedTasksOfScore = new Map<
    string,
    Map<string | HTMLElement, boolean>
>();

export type GameScoreTotals = { tasksPlayed: number; tasksRight: number };

// The totals of the score that pages name with addScoreTo: how many of its pages have finished
// their task since the score last started, and how many of those finished with a right answer
// (whatever tries it took).
export function getTotalsOfScore(scoreName: string): GameScoreTotals {
    const finishedTasks = finishedTasksOfScore.get(scoreName);
    if (!finishedTasks) return { tasksPlayed: 0, tasksRight: 0 };
    let tasksRight = 0;
    finishedTasks.forEach((wasRight) => {
        if (wasRight) tasksRight++;
    });
    return { tasksPlayed: finishedTasks.size, tasksRight };
}

// Forgets every score, and which pages of each are being played, as the host does when another
// book opens or the player goes away: a score lasts while its book is open.
export function forgetGameScores() {
    finishedTasksOfScore.clear();
    playingPagesOfScore.clear();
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
    if (readSettingsOrDefaults(page).addScoreTo !== undefined) {
        makeRoomForGameScore(page, shownIn);
    }
}

// A page whose settings cannot be read is reported with console.error and played as a page that
// names no setting, so that the player can still turn away from it.
function readSettingsOrDefaults(page: HTMLElement): GamePageSettings {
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
// plays a kind of page that prepareActivity does not fully reset (such as Multiple Choice, whose
// selection it does not clear) calls it after prepareActivity with its own.
export function startPlayingGamePage(
    page: HTMLElement,
    putPageBackAsAtStart: () => void,
) {
    const settings = readSettingsOrDefaults(page);
    removeWhatPlayAdded(page);
    forgetPlayingPageOfScore(page);
    playingPages.set(page, {
        settings,
        triesUsed: 0,
        isFinished: false,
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
    reportGamePageChange(page);
}

// Ends play of the page: takes off the buttons and classes that play added. Works on any page it is
// given, a detached copy of a playing page too, since Bloom saves from such a copy.
export function stopPlayingGamePage(page: HTMLElement) {
    removeWhatPlayAdded(page);
    const wasPlaying = playingPages.has(page);
    forgetPlayingPageOfScore(page);
    playingPages.delete(page);
    if (wasPlaying) reportGamePageChange(page);
}

function forgetPlayingPageOfScore(page: HTMLElement) {
    const scoreName = playingPages.get(page)?.settings.addScoreTo;
    if (scoreName === undefined) return;
    const pages = playingPagesOfScore.get(scoreName);
    pages?.delete(page);
    if (pages && pages.size === 0) playingPagesOfScore.delete(scoreName);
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
    state.isFinished = true;
    addToScore(page, state.settings, wasRight);
    reportGamePageChange(page);
    if (!state.settings.pageSetsAnySetting) return;
    setWrapperClass(page, kGamePageFinishedClass, true);
    // The finished page hides Check, Try Again and Show Answer. Next and Play again go in one row
    // where Check was, at the edge of the page where the template puts its buttons, so that their
    // words never overlap.
    const words = getGameButtonWords();
    const row = page.ownerDocument.createElement("div");
    // bloom-ui keeps the row out of anything Bloom saves.
    row.classList.add(kGameFinishedButtonsClass, "bloom-ui");
    row.appendChild(
        makeButton(page, kGamePlayAgainButtonClass, words.playAgain, () =>
            playAgain(page),
        ),
    );
    row.appendChild(
        makeButton(page, kGameNextButtonClass, words.next, () =>
            goToPage(state.settings.goToPageWhenFinished),
        ),
    );
    const checkButton = page.querySelector(".check-button");
    if (checkButton && checkButton.parentElement) {
        const style = checkButton.getAttribute("style");
        if (style) row.setAttribute("style", style);
        checkButton.parentElement.insertBefore(row, checkButton.nextSibling);
    } else {
        page.appendChild(row);
    }
}

function addToScore(
    page: HTMLElement,
    settings: GamePageSettings,
    wasRight: boolean,
) {
    if (settings.addScoreTo === undefined) return;
    let finishedTasks = finishedTasksOfScore.get(settings.addScoreTo);
    if (!finishedTasks) {
        finishedTasks = new Map<string | HTMLElement, boolean>();
        finishedTasksOfScore.set(settings.addScoreTo, finishedTasks);
    }
    const key = page.getAttribute("id") || page;
    if (!finishedTasks.has(key)) finishedTasks.set(key, wasRight);
    showScoreOnItsPages(settings.addScoreTo);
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
    finishedTasksOfScore.delete(scoreName);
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
    state.putPageBackAsAtStart();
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
    button.addEventListener("click", (e) => {
        // In bloom-player, a click would otherwise also toggle the toolbars.
        e.preventDefault();
        e.stopPropagation();
        action();
    });
    return button;
}

function removeWhatFinishingAdded(page: HTMLElement) {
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
