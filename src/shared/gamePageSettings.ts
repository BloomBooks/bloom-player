// Reads the settings that a game page of Bloom's Game tool carries, for the code that plays the
// page, in bloom-player and in Bloom's editor. This is shared with Bloom, which imports it from the
// bloom-player package.
//
// The settings are a JSON object in the page's data-game-settings attribute. That form is not yet
// final (a hidden element with one attribute per setting is the alternative), so every read of
// the settings goes through readGamePageSettings, and Bloom writes them through one function of its
// own; a change of form then touches those two places.

export const kGameSettingsAttribute = "data-game-settings";

// On a game page whose play comes from a script: the name of the script, a file in the book's folder
// (gameScript.ts).
export const kGameScriptAttribute = "data-game-script";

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
};

// Returns the page's settings, each at its default when the page does not name it.
// Throws when data-game-settings is not a JSON object, or a setting has a value of the wrong kind,
// so that a bad page is noticed rather than quietly played as some other page.
// Keys that this function does not know are ignored: the same object holds settings of work that
// this version of the code does not carry out (such as a script's own settings), and a book made
// by a newer Bloom must stay playable.
export function readGamePageSettings(page: HTMLElement): GamePageSettings {
    const json = page.getAttribute(kGameSettingsAttribute);
    if (json === null) {
        return { ...kDefaultGamePageSettings };
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(json);
    } catch (e) {
        throw new Error(`${kGameSettingsAttribute} is not valid JSON: ${json}`);
    }
    if (
        typeof parsed !== "object" ||
        parsed === null ||
        Array.isArray(parsed)
    ) {
        throw new Error(
            `${kGameSettingsAttribute} must be a JSON object: ${json}`,
        );
    }
    const named = parsed as Record<string, unknown>;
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
