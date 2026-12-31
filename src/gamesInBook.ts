import { setPagesOfBook } from "./shared/gamePageSettings";
import {
    forgetChosenLevelUnlessOf,
    kGameAttribute,
    kLevelAttribute,
    kLevelNumberAttribute,
    numberLevelButtons,
    readGamesOfBook,
    setGamesOfBook,
    writeScriptsOnPages,
} from "./shared/gamesOfBook";

/** Gives the games of a book that opens to the shared code that plays them, and makes the pages ready for it. */
export function prepareGamesOfBook(book: HTMLElement, pages: HTMLElement[]) {
    forgetChosenLevelUnlessOf(null);
    setGamesOfBook(readGamesOfBook(book));
    setPagesOfBook(
        pages.map((page) => ({
            id: page.id,
            game: page.getAttribute(kGameAttribute) ?? "",
        })),
    );
    pages.forEach(numberLevelButtons);
    writeScriptsOnPages(pages);
}

/** Whether the page is itself played. A menu, an explanation, or a page with the score is not. */
export const isGame = (page: HTMLElement) =>
    !!page.getAttribute("data-activity");

/**
 * The page from which the reader starts this game, of the pages that say that they are in it: the one with a button for
 * a level, or else the first of them. A page that is played is never it.
 */
export function findMenuOfGame(
    game: string,
    pages: HTMLElement[],
): HTMLElement | undefined {
    const pagesOfGame = pages.filter(
        (page) => page.getAttribute(kGameAttribute) === game,
    );
    const withLevels = pagesOfGame.find(
        (page) =>
            !isGame(page) &&
            page.querySelector(
                `[${kLevelAttribute}], [${kLevelNumberAttribute}]`,
            ),
    );
    if (withLevels) return withLevels;
    const first = pagesOfGame[0];
    return first && !isGame(first) ? first : undefined;
}
