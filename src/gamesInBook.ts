import { findLinksIn, getTargetOfLink } from "./navigation";
import {
    readGamePageSettingsOrDefaults,
    setPagesOfBook,
} from "./shared/gamePageSettings";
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

// A menu page with the pages of the game right after it: its levels, and the pages that these go on to, such as
// one for the score. Turning the page from the menu goes past them all, and leaving the game goes to the menu.
export type GameWithMenu = { menu: number; last: number };

/**
 * Finds the games with a menu among the pages of a book, by the indexes of the pages. Only a menu that is followed
 * by a game page that keeps the reader counts, so that a table of contents, or a book from before there was such a
 * setting, is read page by page as always. Where the pages say which game they are in, that decides instead.
 */
export function findGamesWithMenu(pages: HTMLElement[]): GameWithMenu[] {
    const indexes = new Map(pages.map((page, i) => [page.id, i]));
    const games: GameWithMenu[] = [];
    pages.forEach((page, menu) => {
        if (isGame(page)) return;
        const game = page.getAttribute(kGameAttribute);
        if (game) {
            if (findMenuOfGame(game, pages) !== page) return;
            let last = menu;
            while (pages[last + 1]?.getAttribute(kGameAttribute) === game) {
                last++;
            }
            if (last > menu) games.push({ menu, last });
            return;
        }
        if (!keepsPlayer(pages[menu + 1])) return;
        const linked = getLinkedPages(page, indexes).filter((i) => i > menu);
        if (!linked.includes(menu + 1)) return;

        const belongs = new Set<number>();
        const levels = linked.filter((i) => isGame(pages[i]));
        const toFollow = [...levels];
        while (toFollow.length) {
            const i = toFollow.pop()!;
            if (belongs.has(i)) continue;
            belongs.add(i);
            // A page that is no game ends the game: the reader goes back to the menu from there, or reads on.
            if (!isGame(pages[i])) continue;
            const next = indexes.get(getNextPageId(pages[i]) ?? "") ?? i + 1;
            if (next <= menu || next >= pages.length) continue;
            if (
                isGame(pages[next]) ||
                isScorePage(pages[next]) ||
                // A page with the score leads back to the menu or to a level.
                getLinkedPages(pages[next], indexes).some(
                    (to) => to === menu || levels.includes(to),
                )
            ) {
                toFollow.push(next);
            }
        }
        let last = menu;
        while (belongs.has(last + 1)) last++;
        games.push({ menu, last });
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

const keepsPlayer = (page: HTMLElement | undefined) =>
    !!page &&
    isGame(page) &&
    readGamePageSettingsOrDefaults(page).keepPlayerOnPageUntilFinished;

const getNextPageId = (page: HTMLElement) =>
    readGamePageSettingsOrDefaults(page).goToPageWhenFinished;

function getLinkedPages(
    page: HTMLElement,
    indexes: Map<string, number>,
): number[] {
    return findLinksIn(page)
        .map((link) => getTargetOfLink(link) ?? "")
        .filter((target) => target.startsWith("#"))
        .map((target) => indexes.get(target.slice(1)))
        .filter((i): i is number => i !== undefined);
}
