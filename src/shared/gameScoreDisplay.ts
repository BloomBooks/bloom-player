// Shows the score that game pages share (addScoreTo in gamePageSettings.ts) in a strip above the
// page, in bloom-player and in the Play tab of Bloom's editor. gamePagePlay.ts keeps the score, and
// calls showGameScore whenever a page starts being played or its score changes.
//
// The strip never covers the page: the page is drawn a little smaller, toward its bottom edge, and
// the strip takes the room that this leaves at the top. The strip is beside the page in the
// document, not in it, so that it is no part of what the player drags or of what Bloom saves.
//
// To change how the score looks, change getStyles below; what it says is in showGameScore. The strip
// shows a star and "right / played", with no words, since the player's interface may not be in the
// language of the book. The words, for screen readers, come from the host (setGameScoreWords).

import type { GameScoreTotals } from "./gamePagePlay";

// The part of the page's height that the strip takes. A portrait page gives less, so that the strip
// is about as high as on a landscape page of the same size.
const kStripPartOfLandscapePage = 0.08;
const kStripPartOfPortraitPage = 0.05;

// Makes the room for the strip, when on the page, or on the element just outside it.
export const kPageWithGameScoreClass = "page-with-game-score";
export const kGameScoreClass = "game-score";
// The score that the player sees.
export const kGameScoreNumbersClass = "game-score-numbers";
// The same score in words, for screen readers.
const kGameScoreWordsClass = "game-score-words";
const kStylesId = "game-score-styles";

// Sizes are in em: showGameScore makes the strip's font size the height of the strip.
const getStyles = () => `
.${kPageWithGameScoreClass} > .bloom-page,
.bloom-page.${kPageWithGameScoreClass} {
    transform: scale(${1 - kStripPartOfLandscapePage});
    transform-origin: center bottom;
}
.${kPageWithGameScoreClass} > .bloom-page[class*="Portrait"],
.bloom-page.${kPageWithGameScoreClass}[class*="Portrait"] {
    transform: scale(${1 - kStripPartOfPortraitPage});
}
.${kGameScoreClass} {
    position: absolute;
    height: 1em;
    line-height: 1em;
    background-color: #2e2e2e;
    color: white;
    text-align: center;
    direction: ltr;
    overflow: hidden;
    pointer-events: none;
    -webkit-user-select: none;
    user-select: none;
}
.${kGameScoreNumbersClass} {
    display: inline-block;
    vertical-align: top;
    font-family: Roboto, "Noto Sans", sans-serif;
    font-size: 0.66em;
    line-height: 1.4em;
    font-weight: bold;
    padding-left: 1.3em;
    white-space: nowrap;
    background: left center / 1em 1em no-repeat
        url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='%23febf00' d='M12 1l3.4 7.2 7.6 1-5.6 5.4 1.4 7.8L12 18.6l-6.8 3.8 1.4-7.8L1 9.2l7.6-1z'/%3E%3C/svg%3E");
}
.${kGameScoreWordsClass} {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
}
`;

export type GameScoreWords = {
    // The language (a BCP 47 tag) whose digits and separators the numbers use. Undefined: the
    // browser's own.
    language: string | undefined;
    // A sentence for screen readers, in which {0} is the number of tasks answered right and {1} the
    // number of tasks played.
    sentence: string;
};

// The host (bloom-player, or Bloom's editor) sets the words, in the language of its interface. Until
// it does, they are English.
let getGameScoreWords: () => GameScoreWords = () => ({
    language: undefined,
    sentence: "Score: {0} of {1}",
});

export function setGameScoreWords(getWords: () => GameScoreWords) {
    getGameScoreWords = getWords;
}

// This must choose the same pages as [class*="Portrait"] in getStyles.
const getStripPartOfPage = (page: HTMLElement) =>
    /Portrait/.test(page.className)
        ? kStripPartOfPortraitPage
        : kStripPartOfLandscapePage;

// How much smaller than its full size the page is drawn, to make room for the score: 1 for a page
// that shows none.
export function getScaleForGameScore(page: HTMLElement): number {
    const hasRoom =
        page.classList.contains(kPageWithGameScoreClass) ||
        !!page.parentElement?.classList.contains(kPageWithGameScoreClass);
    return hasRoom ? 1 - getStripPartOfPage(page) : 1;
}

// Makes the room for the score on a page that is not being played yet, and keeps it there after play
// stops, so that the page does not change size as the player turns to it or away. It marks the page
// itself, so it is not for a page that will be saved. `shownIn` is the document that will show the
// page, which may still be in the one it was loaded into.
export function makeRoomForGameScore(page: HTMLElement, shownIn: Document) {
    addStyles(shownIn);
    page.classList.add(kPageWithGameScoreClass);
}

// Shows these totals above the page, in place of any that it showed before.
export function showGameScore(page: HTMLElement, totals: GameScoreTotals) {
    const wrapper = page.parentElement;
    if (!wrapper) return;
    addStyles(page.ownerDocument);
    wrapper.classList.add(kPageWithGameScoreClass);
    const strip = findStrip(page) ?? addStrip(page, wrapper);

    const { language, sentence } = getGameScoreWords();
    const format = getNumberFormat(language);
    const right = format.format(totals.tasksRight);
    const played = format.format(totals.tasksPlayed);
    strip.querySelector(`.${kGameScoreNumbersClass}`)!.textContent =
        `${right} / ${played}`;
    strip.querySelector(`.${kGameScoreWordsClass}`)!.textContent = sentence
        .replace("{0}", right)
        .replace("{1}", played);
}

// The browser's own format when the language is not a valid tag, so that a host's bad tag does not
// stop the game.
function getNumberFormat(language: string | undefined): Intl.NumberFormat {
    try {
        return new Intl.NumberFormat(language);
    } catch (e) {
        console.error(e);
        return new Intl.NumberFormat();
    }
}

// Takes away what showGameScore added. Safe on a page that shows no score, and on a detached copy.
export function removeGameScore(page: HTMLElement) {
    findStrip(page)?.remove();
    pageSizeObservers.get(page)?.disconnect();
    pageSizeObservers.delete(page);
    page.parentElement?.classList.remove(kPageWithGameScoreClass);
}

function findStrip(page: HTMLElement): HTMLElement | undefined {
    return Array.from(page.parentElement?.children ?? []).find((child) =>
        child.classList.contains(kGameScoreClass),
    ) as HTMLElement | undefined;
}

function addStrip(page: HTMLElement, wrapper: HTMLElement): HTMLElement {
    const doc = page.ownerDocument;
    const strip = doc.createElement("div");
    // bloom-ui keeps the strip out of anything Bloom saves.
    strip.classList.add(kGameScoreClass, "bloom-ui");
    // Screen readers say the words when they change.
    strip.setAttribute("role", "status");
    const numbers = doc.createElement("span");
    numbers.classList.add(kGameScoreNumbersClass);
    numbers.setAttribute("aria-hidden", "true");
    const words = doc.createElement("span");
    words.classList.add(kGameScoreWordsClass);
    strip.appendChild(numbers);
    strip.appendChild(words);

    fitStripToPage(strip, page);
    wrapper.insertBefore(strip, page);
    // bloom-player turns a page between portrait and landscape by changing its size class.
    const observer = new MutationObserver(() => fitStripToPage(strip, page));
    observer.observe(page, { attributes: true, attributeFilter: ["class"] });
    pageSizeObservers.set(page, observer);
    return strip;
}

// What watches the size class of each page that shows a score.
const pageSizeObservers = new WeakMap<HTMLElement, MutationObserver>();

// Puts the strip at the top of the page's full-size box, which its transform does not change, as
// wide as the page is drawn.
function fitStripToPage(strip: HTMLElement, page: HTMLElement) {
    const part = getStripPartOfPage(page);
    strip.style.top = `${page.offsetTop}px`;
    strip.style.left = `${page.offsetLeft + (page.offsetWidth * part) / 2}px`;
    strip.style.width = `${page.offsetWidth * (1 - part)}px`;
    strip.style.fontSize = `${page.offsetHeight * part}px`;
}

function addStyles(doc: Document) {
    if (doc.getElementById(kStylesId)) return;
    const styles = doc.createElement("style");
    styles.id = kStylesId;
    styles.textContent = getStyles();
    doc.head.appendChild(styles);
}
