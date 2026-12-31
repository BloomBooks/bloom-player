// The games of a book. Each page of a game has the game's id, and the book holds the game itself once: its name, settings,
// script and levels. The host gives them to this code (setGamesOfBook), for the code that plays or draws a page to find
// the game and the level of the page. This is shared with Bloom.

// On every page of a game: the id of the game. The book holds what belongs to the whole game, once.
export const kGameAttribute = "data-game";

// On a page that the script of its game plays.
export const kPlayedByScriptAttribute = "data-played-by-script";

// On a game page whose play comes from a script: the name of the script, a file in the book's folder
// (gameScript.ts).
export const kGameScriptAttribute = "data-game-script";
// On the same page: what the game's scriptUses says.
export const kGameScriptUsesAttribute = "data-game-script-uses";

// On a page of a game that is not itself played: what it is for. "score" shows the score of the game, and "menu" has a
// button for each of its levels.
export const kKindOfPageAttribute = "data-game-page";
export const kScorePage = "score";
export const kMenuPage = "menu";

// On a button that starts a level: the number to show on it, which is the place of the level in the game.
export const kLevelNumberAttribute = "data-level-number";

// On a button of a game: what it does, for one that does not lead to a page that the author chose. "menu" goes to the page
// that sent the reader to the game, and "playAgain" starts the same level again.
export const kGameButtonAttribute = "data-game-button";

export type GameOfBook = {
    name?: string;
    settings?: Record<string, unknown>;
    // The file in the book's folder that plays those of its pages that have kPlayedByScriptAttribute. Any other page plays
    // as its own kind of game does.
    script?: string;
    // What the Game Tool can offer because the script uses it, with spaces between.
    scriptUses?: string;
    // The part of the pages' theme class after "game-theme-". Bloom writes the class on the pages.
    theme?: string;
    levels?: LevelOfGame[];
};

// A level is a list of rounds. It knows nothing of pages: a button or a page says which level it starts.
export type LevelOfGame = {
    id: string;
    // A row of values for each round (TaskRow in scriptedGamePlay.ts).
    rounds: object[];
    shuffleRounds?: boolean;
    // Undefined: all rounds are played.
    stopAfterRounds?: number;
};
// By the ids of the games.
export type GamesOfBook = Record<string, GameOfBook>;

let gamesOfBook: GamesOfBook = {};

// The host gives the games of the book that it shows, before it plays or draws a page.
export function setGamesOfBook(games: GamesOfBook) {
    gamesOfBook = games;
}

/** The game that the page is in, if any. */
export const getGameOfPage = (page: Element): GameOfBook | undefined =>
    gamesOfBook[page.getAttribute(kGameAttribute) ?? ""];

/** What tells the game of this page from the others: its id, or that of the page when it does not say which game it is in. */
export const getKeyOfGame = (page: Element): string =>
    page.getAttribute(kGameAttribute) || page.id;

/** Those of the pages that are in the same game as this one: only itself when it does not say which game it is in. */
export const getPagesOfSameGame = (
    page: Element,
    pages: HTMLElement[],
): HTMLElement[] =>
    pages.filter((one) => getKeyOfGame(one) === getKeyOfGame(page));

// On a page: the id of the level that it plays when no button has chosen another. On a button that leads to such a page:
// the id of the level that it starts there. Without it, or when the level is gone, a page plays the first of the game.
export const kLevelAttribute = "data-game-level";

// The level that a button has chosen for the page to which it leads, for as long as that page shows.
let chosenLevel: { pageId: string; levelId: string } | undefined;

// A level that is gone, or not named, is the first.
const getIndexOfLevel = (levels: LevelOfGame[], id: string | null) =>
    Math.max(
        levels.findIndex((level) => level.id === id),
        0,
    );

/** The level that this page plays. Undefined for a page that has no levels to play. */
export function getLevelOfPage(page: Element): LevelOfGame | undefined {
    if (!page.hasAttribute(kPlayedByScriptAttribute)) return undefined;
    const levels = getGameOfPage(page)?.levels;
    const id =
        chosenLevel?.pageId === page.id
            ? chosenLevel.levelId
            : page.getAttribute(kLevelAttribute);
    return levels?.[getIndexOfLevel(levels, id)];
}

/** Put the numbers of their levels on the buttons that show them. The levels can have changed places since. */
export function numberLevelButtons(page: Element) {
    const levels = getGameOfPage(page)?.levels ?? [];
    page.querySelectorAll(`[${kLevelNumberAttribute}]`).forEach((button) => {
        const id = button.getAttribute(kLevelAttribute);
        const number = String(getIndexOfLevel(levels, id) + 1);
        if (button.getAttribute(kLevelNumberAttribute) !== number) {
            button.setAttribute(kLevelNumberAttribute, number);
        }
    });
}

/** A button leads to this page, and starts this level there, or, if it names none, the page's own. */
export function chooseLevel(pageId: string, levelId: string | null) {
    chosenLevel = levelId ? { pageId, levelId } : undefined;
}

/** This page shows now. What a button chose for any other page no longer counts. */
export function forgetChosenLevelUnlessOf(pageId: string | null) {
    if (chosenLevel?.pageId !== pageId) chosenLevel = undefined;
}

/**
 * Write on the pages of a book that is to be played what the code that plays a page looks for on it: the script of its
 * game. Not for pages that will be saved: there, the game has it.
 */
export function writeScriptsOnPages(pages: Element[]) {
    pages.forEach((page) => {
        const game = getGameOfPage(page);
        if (game?.script && page.hasAttribute(kPlayedByScriptAttribute)) {
            page.setAttribute(kGameScriptAttribute, game.script);
            page.setAttribute(kGameScriptUsesAttribute, game.scriptUses ?? "");
        }
    });
}

// The games that a book's HTML holds, as Bloom writes them (GamesOfBook.cs).
export function readGamesOfBook(book: ParentNode): GamesOfBook {
    const json = book.querySelector(
        "#bloomDataDiv > [data-book='games']",
    )?.textContent;
    if (!json) return {};
    const games: GamesOfBook = {};
    try {
        (JSON.parse(json) as (GameOfBook & { id: string })[]).forEach(
            ({ id, ...game }) => (games[id] = game),
        );
    } catch (e) {
        console.error(e);
    }
    return games;
}
