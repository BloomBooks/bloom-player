import {
    findGamesWithMenu,
    findMenuOfGame,
    GameWithMenu,
    isGame,
} from "./gamesInBook";
import { kGameAttribute } from "./shared/gamesOfBook";

// Where the reader started a game: the page, and the level that a button chose there, if any.
type StartOfGame = {
    pageId: string;
    levelId: string | null;
    // The page with the button that led there, if one did.
    cameFrom?: string;
};

/**
 * Where the reader of a book goes when they turn the page at a game, leave a game, or play it again. It remembers how
 * they came to each game. Pages are known by their ids, and by their indexes in the order in which the book shows them.
 */
export class GameNavigation {
    private readonly gamesWithMenu: GameWithMenu[];
    // By the id of the game, or that of the page for a page that does not say which game it is in.
    private readonly starts = new Map<string, StartOfGame>();

    // The pages of the book that can be shown, in order.
    public constructor(private readonly pages: HTMLElement[]) {
        this.gamesWithMenu = findGamesWithMenu(pages);
    }

    /**
     * Where turning the page ends. From the menu of a game it goes past the whole game, and turning back from the page
     * after the game goes to the menu.
     */
    public getPageAfterTurn(from: number, to: number): number {
        if (to === from + 1) {
            const game = this.gamesWithMenu.find((g) => g.menu === from);
            if (!game) return to;
            // At the end of the book there is nothing to go on to.
            return game.last + 1 < this.pages.length ? game.last + 1 : from;
        }
        if (to === from - 1) {
            return this.gamesWithMenu.find((g) => g.last === to)?.menu ?? to;
        }
        return to;
    }

    /** The reader pressed a button or a link, on the page `from`, that leads to a page. */
    public noteLinkFollowed(
        from: string,
        pageId: string,
        levelId: string | null,
    ): void {
        const page = this.findPage(pageId);
        if (!page || !isGame(page)) return;
        const key = keyOf(page);
        const fromPage = this.findPage(from);
        // A link from one page of the game to another, such as from the score to a level, is no way out of it.
        const isWithinGame =
            !!fromPage &&
            keyOf(fromPage) === key &&
            fromPage.id !== this.findMenu(page)?.id;
        const cameFrom = isWithinGame ? this.starts.get(key)?.cameFrom : from;
        this.starts.set(key, { pageId, levelId, cameFrom });
    }

    /** This page shows now, however the reader came to it. */
    public notePageShown(page: HTMLElement): void {
        const game = page.getAttribute(kGameAttribute);
        if (!game) return;
        if (page.id === this.findMenu(page)?.id) {
            // The reader starts anew from here.
            this.starts.delete(game);
        } else if (isGame(page) && !this.starts.has(game)) {
            this.starts.set(game, { pageId: page.id, levelId: null });
        }
    }

    /**
     * Where the game of this page starts when it is played again. A reader who has not played yet starts at the
     * beginning. Undefined: it has no page to play.
     */
    public getStartOfGame(page: HTMLElement): StartOfGame | undefined {
        const start = this.starts.get(keyOf(page));
        if (start) return start;
        const first = this.getPagesOfSameGame(page).find(isGame);
        return first && { pageId: first.id, levelId: null };
    }

    /**
     * The index of the page to go to when the reader leaves the game of this page: the page that sent them to the game,
     * or else its menu. A game with no menu, such as one in the middle of a story, is left for the page after it, or at
     * the end of the book for the one before it.
     */
    public getPageAfterLeaving(page: HTMLElement): number {
        const cameFrom = this.starts.get(keyOf(page))?.cameFrom;
        if (cameFrom) return this.indexOf(cameFrom);

        const menu = this.findMenu(page);
        if (menu) return this.indexOf(menu.id);
        const index = this.indexOf(page.id);
        const gameWithMenu = this.gamesWithMenu.find(
            (g) => g.menu < index && index <= g.last,
        );
        if (gameWithMenu) return gameWithMenu.menu;

        const pagesOfGame = this.getPagesOfSameGame(page);
        const after = this.indexOf(pagesOfGame[pagesOfGame.length - 1].id) + 1;
        return after < this.pages.length
            ? after
            : Math.max(this.indexOf(pagesOfGame[0].id) - 1, 0);
    }

    private findMenu(page: HTMLElement): HTMLElement | undefined {
        const game = page.getAttribute(kGameAttribute);
        return game ? findMenuOfGame(game, this.pages) : undefined;
    }

    // Only the page itself, when it does not say which game it is in.
    private getPagesOfSameGame(page: HTMLElement): HTMLElement[] {
        return this.pages.filter((one) => keyOf(one) === keyOf(page));
    }

    private findPage(id: string): HTMLElement | undefined {
        return this.pages.find((page) => page.id === id);
    }

    private indexOf(id: string): number {
        return this.pages.findIndex((page) => page.id === id);
    }
}

const keyOf = (page: HTMLElement) =>
    page.getAttribute(kGameAttribute) || page.id;
