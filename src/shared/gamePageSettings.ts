// Reads the settings that a game page of Bloom's Game tool carries, for the code that plays the
// page, in bloom-player and in Bloom's editor. This is shared with Bloom, which imports it from the
// bloom-player package.
//
// The settings are a JSON object in the page's data-game-settings attribute. That form is not yet
// final (a hidden element with one attribute per setting is the alternative), so every read of
// the settings goes through readGamePageSettings, and Bloom writes them through one function of its
// own; a change of form then touches those two places.

export const kGameSettingsAttribute = "data-game-settings";

// On every page of a game: the id of the game. The book holds what belongs to the whole game, once.
export const kGameAttribute = "data-game";

// On a page that the script of its game plays.
export const kPlayedByScriptAttribute = "data-played-by-script";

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

// The settings that belong to the game. On a page that is in a game, what the page itself says of them does not
// count. All others are the page's own.
export const kSettingsOfGame = [
    "scoring",
    "allowTriesPerTask",
    "tryAgainKeepsPlayersWork",
    "offerShowAnswer",
    "keepPlayerOnPageUntilFinished",
];

let gamesOfBook: GamesOfBook = {};

// The host gives the games of the book that it shows, before it plays or draws a page.
export function setGamesOfBook(games: GamesOfBook) {
    gamesOfBook = games;
}

// The pages of the book, in order. Bloom's editor has one page at a time, so the pages are not to be found in the document.
let pagesOfBook: { id: string; isScorePage: boolean }[] = [];

export function setPagesOfBook(pages: { id: string; isScorePage: boolean }[]) {
    pagesOfBook = pages;
}

/** Whether the reader comes to a page with the score when this page is finished. */
export function goesOnToScorePage(page: Element): boolean {
    const index = pagesOfBook.findIndex((one) => one.id === page.id);
    if (index < 0) return false;
    let named: string | undefined;
    try {
        named = readGamePageSettings(page as HTMLElement).goToPageWhenFinished;
    } catch {
        // Playing the page reports this.
    }
    const next =
        pagesOfBook.find((one) => one.id === named) ?? pagesOfBook[index + 1];
    return !!next?.isScorePage;
}

// On a page: the id of the level that it plays when no button has chosen another. On a button that leads to such a page:
// the id of the level that it starts there. Without it, or when the level is gone, a page plays the first of the game.
export const kLevelAttribute = "data-game-level";

// The level that a button has chosen for a page, by the page's id, for as long as the page shows.
const chosenLevels = new Map<string, string>();

/** The level that this page plays. Undefined for a page that has no levels to play. */
export function getLevelOfPage(page: Element): LevelOfGame | undefined {
    if (!page.hasAttribute(kPlayedByScriptAttribute)) return undefined;
    const levels = gamesOfBook[page.getAttribute(kGameAttribute) ?? ""]?.levels;
    const find = (id: string | null | undefined) =>
        levels?.find((level) => level.id === id);
    return (
        find(chosenLevels.get(page.id)) ??
        find(page.getAttribute(kLevelAttribute)) ??
        levels?.[0]
    );
}

/** Put the numbers of their levels on the buttons that show them. The levels can have changed places since. */
export function numberLevelButtons(page: Element) {
    const levels =
        gamesOfBook[page.getAttribute(kGameAttribute) ?? ""]?.levels ?? [];
    page.querySelectorAll(`[${kLevelNumberAttribute}]`).forEach((button) => {
        const id = button.getAttribute(kLevelAttribute);
        // A button whose level is gone starts the first.
        const index = Math.max(
            levels.findIndex((level) => level.id === id),
            0,
        );
        const number = String(index + 1);
        if (button.getAttribute(kLevelNumberAttribute) !== number) {
            button.setAttribute(kLevelNumberAttribute, number);
        }
    });
}

/** A button leads to this page, and starts this level there, or, if it names none, the page's own. */
export function chooseLevel(pageId: string, levelId: string | null) {
    if (levelId) chosenLevels.set(pageId, levelId);
    else chosenLevels.delete(pageId);
}

/** This page shows now. What a button chose for any other page no longer counts. */
export function forgetChosenLevelsExceptOf(pageId: string | null) {
    Array.from(chosenLevels.keys()).forEach((id) => {
        if (id !== pageId) chosenLevels.delete(id);
    });
}

/**
 * Write on the pages of a book that is to be played what the code that plays a page looks for on it: the script of its
 * game. Not for pages that will be saved: there, the game has it.
 */
export function writeScriptsOnPages(pages: Iterable<Element>) {
    for (const page of Array.from(pages)) {
        const game = gamesOfBook[page.getAttribute(kGameAttribute) ?? ""];
        if (game?.script && page.hasAttribute(kPlayedByScriptAttribute)) {
            page.setAttribute(kGameScriptAttribute, game.script);
            page.setAttribute("data-game-script-uses", game.scriptUses ?? "");
        }
    }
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

// The settings for a page as a JSON object: its own, and those of its game. Throws when the page's are not one.
export function readSettingsObject(page: Element): Record<string, unknown> {
    const json = page.getAttribute(kGameSettingsAttribute);
    let own: unknown = {};
    if (json !== null) {
        try {
            own = JSON.parse(json);
        } catch {
            throw new Error(
                `${kGameSettingsAttribute} is not valid JSON: ${json}`,
            );
        }
        if (typeof own !== "object" || own === null || Array.isArray(own)) {
            throw new Error(
                `${kGameSettingsAttribute} must be a JSON object: ${json}`,
            );
        }
    }
    const settings = { ...(own as Record<string, unknown>) };
    const game = gamesOfBook[page.getAttribute(kGameAttribute) ?? ""];
    if (game) {
        kSettingsOfGame.forEach((name) => {
            const value = game.settings?.[name];
            if (value === undefined) delete settings[name];
            else settings[name] = value;
        });
        const level = getLevelOfPage(page);
        if (level) {
            settings.shuffleTasks = level.shuffleRounds === true;
            settings.stopAfterTasks = level.stopAfterRounds;
        }
    }
    return settings;
}

// On a game page whose play comes from a script: the name of the script, a file in the book's folder
// (gameScript.ts).
export const kGameScriptAttribute = "data-game-script";

export type Scoring = "anyTry" | "firstTry" | "fewerEachTry";

// The settings that Bloom carries out on every game page of the Game tool, with or without a
// script, each with its default. A page names only those that differ from the default.
export type GamePageSettings = {
    // How many wrong answers the page's task allows before it counts as wrong and the Wrong screen
    // offers Next in place of Try Again and Show Answer. Undefined: no limit.
    allowTriesPerTask: number | undefined;
    // What Try Again does. false: every piece goes back where it started (a fresh start).
    // true: the Wrong screen goes away and the pieces stay where the player left them.
    tryAgainKeepsPlayersWork: boolean;
    // Whether the Wrong screen offers Show Answer.
    offerShowAnswer: boolean;
    // The name of a score that this page adds to, shared by every page that names it.
    // Undefined: the page keeps its own score.
    addScoreTo: string | undefined;
    // Whether bloom-player keeps the player on this page until the page is finished.
    keepPlayerOnPageUntilFinished: boolean;
    // The id of the page that the finished page's Next goes to. Undefined: the next page.
    goToPageWhenFinished: string | undefined;
    // Whether the choices of a Multiple Choice page, or the starting places of a drag page's pieces,
    // are in a random order: a new one each time the page starts, on Play again, and on a Try Again that
    // is a fresh start. When tryAgainKeepsPlayersWork is true, Try Again keeps the order, since the
    // player is then correcting that arrangement. On a page whose play comes from a script, the order is
    // drawn only when the page starts.
    shuffleOptions: boolean;
    // Whether the page has a Check button. false: each answer is judged at once. On a Multiple Choice page that is
    // each tap on a choice, as in the older quizzes and choosing games. On a page with pieces to drag, it is each
    // piece dropped on a target: a right one stays, and a wrong one goes back. With allowTriesPerTask 1, the first wrong
    // answer ends the page. Order Words always has Check. On a page whose play comes from a script, the script has a say
    // (scriptedGamePlay.ts).
    showCheckButton: boolean;
    // What the child gets for a question, by the number of wrong tries before the right answer (getPointsFor in
    // gamePagePlay.ts). "anyTry": a point. "firstTry": a point only without a wrong try. "fewerEachTry": 3 points, 2
    // after one wrong try, and 1 after more.
    scoring: Scoring;
    // Whether the page names any of the settings above, even at its default. A page that names
    // none plays as game pages did before these settings existed: its finished page offers no
    // Next and no Play again. showCheckButton does not count, nor does shuffleOptions on a page
    // without Check, because the older games shuffled and offered neither.
    pageSetsAnySetting: boolean;
};

export const kDefaultGamePageSettings: Readonly<GamePageSettings> = {
    allowTriesPerTask: undefined,
    tryAgainKeepsPlayersWork: false,
    offerShowAnswer: true,
    addScoreTo: undefined,
    keepPlayerOnPageUntilFinished: false,
    goToPageWhenFinished: undefined,
    shuffleOptions: false,
    showCheckButton: true,
    scoring: "anyTry",
    pageSetsAnySetting: false,
};

type SettingName = Exclude<keyof GamePageSettings, "pageSetsAnySetting">;

type SettingKind = {
    isValid: (value: unknown) => boolean;
    description: string;
};
const kTrueOrFalse: SettingKind = {
    isValid: (value) => typeof value === "boolean",
    description: "true or false",
};
const kNonEmptyText: SettingKind = {
    isValid: (value) => typeof value === "string" && value !== "",
    description: "a non-empty string",
};
// Number.isInteger needs Chrome 34, well within what bloom-player supports.
const kWholeNumberOfOneOrMore: SettingKind = {
    isValid: (value) =>
        typeof value === "number" && Number.isInteger(value) && value >= 1,
    description: "a whole number of 1 or more",
};
const kScoring: SettingKind = {
    isValid: (value) =>
        value === "anyTry" || value === "firstTry" || value === "fewerEachTry",
    description: '"anyTry", "firstTry" or "fewerEachTry"',
};
// The kind of value that each setting takes.
const kSettingKinds: Record<SettingName, SettingKind> = {
    allowTriesPerTask: kWholeNumberOfOneOrMore,
    tryAgainKeepsPlayersWork: kTrueOrFalse,
    offerShowAnswer: kTrueOrFalse,
    addScoreTo: kNonEmptyText,
    keepPlayerOnPageUntilFinished: kTrueOrFalse,
    goToPageWhenFinished: kNonEmptyText,
    showCheckButton: kTrueOrFalse,
    shuffleOptions: kTrueOrFalse,
    scoring: kScoring,
};

// Returns the page's settings, each at its default when the page does not name it.
// Throws when data-game-settings is not a JSON object, or a setting has a value of the wrong kind,
// so that a bad page is noticed rather than quietly played as some other page.
// Keys that this function does not know are ignored: the same object holds settings of work that
// this version of the code does not carry out (such as a script's own settings), and a book made
// by a newer Bloom must stay playable.
export function readGamePageSettings(page: HTMLElement): GamePageSettings {
    const named = readSettingsObject(page);
    const settings: GamePageSettings = { ...kDefaultGamePageSettings };
    for (const key of Object.keys(kSettingKinds) as SettingName[]) {
        const value = named[key];
        if (value === undefined) continue;
        const kind = kSettingKinds[key];
        if (!kind.isValid(value)) {
            throw new Error(
                `${kGameSettingsAttribute}: ${key} must be ${kind.description}, not ${JSON.stringify(value)}`,
            );
        }
        (settings as Record<SettingName, unknown>)[key] = value;
        const isLikeOlderGames =
            key === "showCheckButton" ||
            (key === "shuffleOptions" && named.showCheckButton === false);
        if (!isLikeOlderGames) settings.pageSetsAnySetting = true;
    }
    return settings;
}
