import { fullUrl } from "./bookLoader";
import {
    GameMediaItem,
    kGameMediaPageClass,
    readGameMediaPage,
    setGameMedia,
} from "./shared/gameMedia";
import { setPagesOfBook } from "./shared/gamePageSettings";
import {
    forgetChosenLevelUnlessOf,
    getLevelOfPage,
    kGameAttribute,
    kLevelAttribute,
    kLevelNumberAttribute,
    numberLevelButtons,
    readGamesOfBook,
    setGamesOfBook,
    writeScriptsOnPages,
} from "./shared/gamesOfBook";

/**
 * Takes the pages that readers never see out of a book that opens, so that nothing counts them, and gives what the Game Media
 * pages among them hold to the shared code that plays the games. A page of a kind that this player does not know is taken out
 * too: a later Bloom can add kinds, and readers must not see those either.
 */
export function takeOutHiddenPages(book: HTMLElement, urlPrefix: string) {
    const sets: Record<string, GameMediaItem[]> = {};
    book.querySelectorAll(".bloom-page.bloom-hide-in-player").forEach(
        (page) => {
            if (page.classList.contains(kGameMediaPageClass)) {
                sets[page.id] = readGameMediaPage(page, (src) =>
                    fullUrl(src, urlPrefix),
                );
            }
            page.remove();
        },
    );
    setGameMedia(sets);
}

/** Gives the games of a book that opens to the shared code that plays them, and makes the pages ready for it. */
export function prepareGamesOfBook(book: HTMLElement, pages: HTMLElement[]) {
    forgetChosenLevelUnlessOf(null);
    setGamesOfBook(readGamesOfBook(book));
    setPagesOfBook(
        pages.map((page) => ({
            id: page.id,
            game: page.getAttribute(kGameAttribute) ?? "",
            level: getLevelOfPage(page)?.id ?? "",
        })),
    );
    pages.forEach(numberLevelButtons);
    writeScriptsOnPages(pages);
}

/** Whether the page is itself played. A menu, an explanation, or a page with the score is not. */
export const isGame = (page: HTMLElement) =>
    !!page.getAttribute("data-activity");

/** Whether the page has a button or a link to one of these pages. */
export const leadsToOneOf = (page: HTMLElement, pages: HTMLElement[]) =>
    Array.from(page.querySelectorAll('[data-href^="#"], [href^="#"]')).some(
        (link) => {
            const id = (link.getAttribute("data-href") ??
                link.getAttribute("href"))!.slice(1);
            return pages.some((one) => one.id === id);
        },
    );

/**
 * The page from which the reader starts this game, of the pages that say that they are in it and come before the first one
 * that is played: the last with a button for a level, or else the last with a button that leads further into the game.
 * Undefined when there is none. An explanation without a button is not one: turning the page there leads into the game, so
 * a reader who leaves the game for it would never get past the game.
 */
export function findMenuOfGame(
    game: string,
    pages: HTMLElement[],
): HTMLElement | undefined {
    const pagesOfGame = pages.filter(
        (page) => page.getAttribute(kGameAttribute) === game,
    );
    const firstPlayed = pagesOfGame.findIndex(isGame);
    const start = pagesOfGame.slice(0, Math.max(firstPlayed, 0)).reverse();
    return (
        start.find((page) =>
            page.querySelector(
                `[${kLevelAttribute}], [${kLevelNumberAttribute}]`,
            ),
        ) ??
        start.find((page) =>
            leadsToOneOf(
                page,
                pagesOfGame.slice(pagesOfGame.indexOf(page) + 1),
            ),
        )
    );
}
