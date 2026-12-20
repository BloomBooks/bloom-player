// The part of playing a game page that does not depend on what kind of game it is: counting the
// tries of the page's task, knowing when the page is finished, and offering Next and Play again on
// the finished page, as the page's settings (gamePageSettings.ts) ask. bloom-player's drag code
// (dragActivityRuntime.ts) calls it, and so will the code that plays Bloom's Multiple Choice pages,
// which imports it from the bloom-player package. This is shared with Bloom.
//
// A page's task is finished when the answer is right, when Show Answer has been pressed, or when
// its tries have run out. A finished page that names any setting shows Next and Play again; one
// that names none shows neither, as game pages did before these settings existed.

import {
    GamePageSettings,
    kDefaultGamePageSettings,
    readGamePageSettings,
} from "./gamePageSettings";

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

type PlayingPageState = {
    settings: GamePageSettings;
    triesUsed: number;
    isFinished: boolean;
    // Puts the page back as it was when play began, for Play again.
    putPageBackAsAtStart: () => void;
};

const playingPages = new WeakMap<HTMLElement, PlayingPageState>();

// Starts the count of tries and the finished state of a page that is about to be played.
// putPageBackAsAtStart is what Play again calls to put the page back as it was at the start.
// Calling it again for the same page starts afresh with the new putPageBackAsAtStart, so code that
// plays a kind of page that prepareActivity does not fully reset (such as Multiple Choice, whose
// selection it does not clear) calls it after prepareActivity with its own.
// A page whose settings cannot be read is reported with console.error and played as a page that
// names no setting, so that the player can still turn away from it.
export function startPlayingGamePage(
    page: HTMLElement,
    putPageBackAsAtStart: () => void,
) {
    let settings: GamePageSettings;
    try {
        settings = readGamePageSettings(page);
    } catch (e) {
        console.error(e);
        settings = { ...kDefaultGamePageSettings };
    }
    removeWhatPlayAdded(page);
    playingPages.set(page, {
        settings,
        triesUsed: 0,
        isFinished: false,
        putPageBackAsAtStart,
    });
    setWrapperClass(
        page,
        kGamePageHidesShowAnswerClass,
        !settings.offerShowAnswer,
    );
}

// Ends play of the page: takes off the buttons and classes that play added. Works on any page it is
// given, a detached copy of a playing page too, since Bloom saves from such a copy.
export function stopPlayingGamePage(page: HTMLElement) {
    removeWhatPlayAdded(page);
    playingPages.delete(page);
}

// The settings of a page being played, or the defaults for a page that is not.
export function getSettingsOfPlayingPage(page: HTMLElement): GamePageSettings {
    return playingPages.get(page)?.settings ?? { ...kDefaultGamePageSettings };
}

// The player's answer was right: the page's task is finished.
export function recordRightAnswer(page: HTMLElement) {
    finishGamePage(page);
}

// The player's answer was wrong: one more try is used. When that was the last one the page allows,
// the task counts as wrong and the page is finished.
export function recordWrongAnswer(page: HTMLElement) {
    const state = playingPages.get(page);
    if (!state || state.isFinished) return;
    state.triesUsed++;
    const limit = state.settings.allowTriesPerTask;
    if (limit !== undefined && state.triesUsed >= limit) {
        finishGamePage(page);
    }
}

// The player pressed Show Answer: the page's task is finished.
export function recordShowAnswer(page: HTMLElement) {
    finishGamePage(page);
}

function finishGamePage(page: HTMLElement) {
    const state = playingPages.get(page);
    if (!state || state.isFinished) return;
    state.isFinished = true;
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

// Starts the page again from the start, with no tries used.
function playAgain(page: HTMLElement) {
    const state = playingPages.get(page);
    if (!state) return;
    removeWhatFinishingAdded(page);
    state.triesUsed = 0;
    state.isFinished = false;
    state.putPageBackAsAtStart();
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
}

function setWrapperClass(
    page: HTMLElement,
    className: string,
    wanted: boolean,
) {
    page.parentElement?.classList.toggle(className, wanted);
}
