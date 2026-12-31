import { findMenuOfGame, isGame, leadsToOneOf } from "./gamesInBook";
import { offersNext } from "./shared/gameButtonsPlace";
import {
    getKeyOfGame,
    getPagesOfSameGame,
    kGameAttribute,
} from "./shared/gamesOfBook";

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
    // By the id of the game, or that of the page for a page that does not say which game it is in.
    private readonly starts = new Map<string, StartOfGame>();

    // The pages of the book that can be shown, in order.
    public constructor(private readonly pages: HTMLElement[]) {}

    /**
     * Where turning the page ends. It goes past the rest of the game that the page is in, but from a page with no button
     * that leads further into the game it goes to the next page, because the reader has no other way to that one.
     * Turning back from the page after a game goes to the first page from which turning on would have come here.
     */
    public getPageAfterTurn(from: number, to: number): number {
        if (to === from + 1) return this.getPageAfterTurnOn(from);
        if (to === from - 1 && this.getGame(to) !== this.getGame(from)) {
            for (let page = this.getFirstOfRun(to); page < to; page++) {
                if (this.getPageAfterTurnOn(page) === from) return page;
            }
        }
        return to;
    }

    private getPageAfterTurnOn(from: number): number {
        const last = this.getLastOfRun(from);
        if (last === from || !this.leadsFurther(from, last)) return from + 1;
        if (last + 1 < this.pages.length) return last + 1;
        // At the end of the book there is nothing after the game. The reader stays on a menu, and goes from a page of the
        // game to the next.
        return isGame(this.pages[from]) ? from + 1 : from;
    }

    // Whether the page has a button that leads to a later page of its game, up to the one with the index `last`.
    private leadsFurther(index: number, last: number): boolean {
        const page = this.pages[index];
        if (isGame(page)) return offersNext(page);
        return leadsToOneOf(page, this.pages.slice(index + 1, last + 1));
    }

    private getGame(index: number): string {
        return this.pages[index]?.getAttribute(kGameAttribute) ?? "";
    }

    // The first and the last of the pages around this one that are in its game, with no other page between. A page in no
    // game is both.
    private getFirstOfRun(index: number): number {
        const game = this.getGame(index);
        while (game && this.getGame(index - 1) === game) index--;
        return index;
    }

    private getLastOfRun(index: number): number {
        const game = this.getGame(index);
        while (game && this.getGame(index + 1) === game) index++;
        return index;
    }

    /** The reader pressed a button or a link, on the page `from`, that leads to a page. */
    public noteLinkFollowed(
        from: string,
        pageId: string,
        levelId: string | null,
    ): void {
        const page = this.findPage(pageId);
        if (!page || !isGame(page)) return;
        const key = getKeyOfGame(page);
        const fromPage = this.findPage(from);
        // A link from one page of the game to another, such as from the score to a level, is no way out of it.
        const isWithinGame =
            !!fromPage &&
            getKeyOfGame(fromPage) === key &&
            !this.isBeforeGame(fromPage);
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
        const start = this.starts.get(getKeyOfGame(page));
        if (start) return start;
        const first = getPagesOfSameGame(page, this.pages).find(isGame);
        return first && { pageId: first.id, levelId: null };
    }

    /**
     * The index of the page to go to when the reader leaves the game of this page: the page that sent them to the game,
     * or else its menu. A game with no menu, such as one in the middle of a story, is left for the page after it, or at
     * the end of the book for the one before it.
     */
    public getPageAfterLeaving(page: HTMLElement): number {
        const cameFrom = this.starts.get(getKeyOfGame(page))?.cameFrom;
        if (cameFrom) return this.indexOf(cameFrom);

        const menu = this.findMenu(page);
        if (menu) return this.indexOf(menu.id);

        const pagesOfGame = getPagesOfSameGame(page, this.pages);
        const after = this.indexOf(pagesOfGame[pagesOfGame.length - 1].id) + 1;
        return after < this.pages.length
            ? after
            : Math.max(this.indexOf(pagesOfGame[0].id) - 1, 0);
    }

    // Whether the page of a game comes before the first one that is played, as a menu or an explanation does.
    private isBeforeGame(page: HTMLElement): boolean {
        const pagesOfGame = getPagesOfSameGame(page, this.pages);
        return pagesOfGame.indexOf(page) < pagesOfGame.findIndex(isGame);
    }

    private findMenu(page: HTMLElement): HTMLElement | undefined {
        const game = page.getAttribute(kGameAttribute);
        return game ? findMenuOfGame(game, this.pages) : undefined;
    }

    private findPage(id: string): HTMLElement | undefined {
        return this.pages.find((page) => page.id === id);
    }

    private indexOf(id: string): number {
        return this.pages.findIndex((page) => page.id === id);
    }
}
