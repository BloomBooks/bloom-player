import { setPagesOfBook } from "./shared/gamePageSettings";
import {
    forgetChosenLevelUnlessOf,
    kGameAttribute,
    kKindOfPageAttribute,
    kMenuPage,
    kScorePage,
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
            isScorePage: isScorePage(page),
        })),
    );
    pages.forEach(numberLevelButtons);
    writeScriptsOnPages(pages);
}

// A menu page with the pages of its game right after it. Turning the page from the menu goes past them all.
export type GameWithMenu = { menu: number; last: number };

/** Finds the games with a menu, by the indexes of the pages. The pages say which game they are in. */
export function findGamesWithMenu(pages: HTMLElement[]): GameWithMenu[] {
    const games: GameWithMenu[] = [];
    pages.forEach((page, menu) => {
        const game = page.getAttribute(kGameAttribute);
        if (!game || findMenuOfGame(game, pages) !== page) return;
        let last = menu;
        while (pages[last + 1]?.getAttribute(kGameAttribute) === game) last++;
        if (last > menu) games.push({ menu, last });
    });
    return games;
}

const isScorePage = (page: HTMLElement) =>
    page.getAttribute(kKindOfPageAttribute) === kScorePage;

/** Whether the page is itself played. A menu, or a page with the score, is not. */
export const isGame = (page: HTMLElement) =>
    !!page.getAttribute("data-activity");

/**
 * The page from which the reader starts this game, of the pages that say that they are in it: the one that says that it
 * is the menu, or else the first, unless that one is played or is for something else.
 */
export function findMenuOfGame(
    game: string,
    pages: HTMLElement[],
): HTMLElement | undefined {
    const getKind = (page: HTMLElement) =>
        page.getAttribute(kKindOfPageAttribute);
    const pagesOfGame = pages.filter(
        (page) => page.getAttribute(kGameAttribute) === game,
    );
    const marked = pagesOfGame.find((page) => getKind(page) === kMenuPage);
    if (marked) return marked;
    const first = pagesOfGame[0];
    return first && !isGame(first) && !getKind(first) ? first : undefined;
}
