import { kGameAttribute, readGamePageSettings } from "./shared/gamePageSettings";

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
            const isInGame = (i: number) =>
                pages[i]?.getAttribute(kGameAttribute) === game;
            // The first page of the game is its menu. A page of it that comes later, such as the score, is not.
            if (pages.some((_, i) => i < menu && isInGame(i))) return;
            let last = menu;
            while (isInGame(last + 1)) last++;
            if (last > menu) games.push({ menu, last });
            return;
        }
        if (!keepsPlayer(pages[menu + 1])) return;
        const linked = getLinkedPages(page, indexes).filter((i) => i > menu);
        if (!linked.includes(menu + 1)) return;

        const belongs = new Set<number>();
        const toFollow = linked.filter((i) => isGame(pages[i]));
        while (toFollow.length) {
            const i = toFollow.pop()!;
            if (belongs.has(i)) continue;
            belongs.add(i);
            // A page that is no game ends the game: the reader goes back to the menu from there, or reads on.
            if (!isGame(pages[i])) continue;
            const named = indexes.get(getNextPageId(pages[i]) ?? "");
            const next = named ?? i + 1;
            if (next <= menu || next >= pages.length) continue;
            if (
                named !== undefined ||
                isGame(pages[next]) ||
                getLinkedPages(pages[next], indexes).includes(menu)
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

const isGame = (page: HTMLElement) => !!page.getAttribute("data-activity");

function readSettings(page: HTMLElement | undefined) {
    try {
        return page && isGame(page) ? readGamePageSettings(page) : undefined;
    } catch {
        // Playing the page reports this.
        return undefined;
    }
}

const keepsPlayer = (page: HTMLElement | undefined) =>
    !!readSettings(page)?.keepPlayerOnPageUntilFinished;

const getNextPageId = (page: HTMLElement) =>
    readSettings(page)?.goToPageWhenFinished;

function getLinkedPages(
    page: HTMLElement,
    indexes: Map<string, number>,
): number[] {
    return Array.from(page.querySelectorAll("[href^='#'], [data-href^='#']"))
        .map((link) =>
            indexes.get(
                (link.getAttribute("href") ||
                    link.getAttribute("data-href"))!.slice(1),
            ),
        )
        .filter((i): i is number => i !== undefined);
}
