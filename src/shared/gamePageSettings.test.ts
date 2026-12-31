import { afterEach, describe, expect, test } from "vitest";
import {
    goesOnInGame,
    readGamePageSettings,
    setPagesOfBook,
} from "./gamePageSettings";
import { chooseLevel, setGamesOfBook } from "./gamesOfBook";

function pageWithSettings(json?: string): HTMLElement {
    const page = document.createElement("div");
    page.classList.add("bloom-page");
    if (json !== undefined) {
        page.setAttribute("data-game-settings", json);
    }
    return page;
}

describe("readGamePageSettings", () => {
    test("a page with no data-game-settings gets every default, and sets nothing", () => {
        expect(readGamePageSettings(pageWithSettings())).toEqual({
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
        });
    });

    test("each of the settings is read", () => {
        const settings = readGamePageSettings(
            pageWithSettings(
                JSON.stringify({
                    allowTriesPerTask: 2,
                    tryAgainKeepsPlayersWork: true,
                    offerShowAnswer: false,
                    addScoreTo: "vowels",
                    keepPlayerOnPageUntilFinished: true,
                    goToPageWhenFinished: "menu-page",
                    shuffleOptions: true,
                    showCheckButton: false,
                    scoring: "firstTry",
                }),
            ),
        );
        expect(settings).toEqual({
            allowTriesPerTask: 2,
            tryAgainKeepsPlayersWork: true,
            offerShowAnswer: false,
            addScoreTo: "vowels",
            keepPlayerOnPageUntilFinished: true,
            goToPageWhenFinished: "menu-page",
            shuffleOptions: true,
            showCheckButton: false,
            scoring: "firstTry",
            pageSetsAnySetting: true,
        });
    });

    test("a setting named at its default still counts as set", () => {
        expect(
            readGamePageSettings(pageWithSettings('{"offerShowAnswer": true}'))
                .pageSetsAnySetting,
        ).toBe(true);
    });

    test("a page without Check that only shuffles its choices sets nothing, like the older games", () => {
        const sets = (json: string) =>
            readGamePageSettings(pageWithSettings(json)).pageSetsAnySetting;
        expect(sets('{"showCheckButton": false, "shuffleOptions": true}')).toBe(
            false,
        );
        expect(sets('{"shuffleOptions": true}')).toBe(true);
    });

    test("an empty object, or only settings of later work, sets nothing", () => {
        expect(
            readGamePageSettings(pageWithSettings("{}")).pageSetsAnySetting,
        ).toBe(false);
        const settings = readGamePageSettings(
            pageWithSettings(
                '{"showCheckButton": false, "setGame": {"beans": 3}, "shuffleTasks": true}',
            ),
        );
        expect(settings.pageSetsAnySetting).toBe(false);
        expect(settings.offerShowAnswer).toBe(true);
    });

    test.each([
        ["not JSON", "{allowTriesPerTask: 2}"],
        ["not an object", "[1, 2]"],
        ["null", "null"],
        ["tries of zero", '{"allowTriesPerTask": 0}'],
        ["a fraction of a try", '{"allowTriesPerTask": 1.5}'],
        ["tries as a string", '{"allowTriesPerTask": "2"}'],
        ["a boolean as a string", '{"tryAgainKeepsPlayersWork": "true"}'],
        ["offerShowAnswer as a number", '{"offerShowAnswer": 0}'],
        [
            "keepPlayerOnPageUntilFinished as null",
            '{"keepPlayerOnPageUntilFinished": null}',
        ],
        ["an empty score name", '{"addScoreTo": ""}'],
        ["a page id that is a number", '{"goToPageWhenFinished": 7}'],
    ])("a bad value throws: %s", (_, json) => {
        expect(() => readGamePageSettings(pageWithSettings(json))).toThrow(
            /data-game-settings/,
        );
    });
});

describe("the settings of the game that a page is in", () => {
    const makePage = (game: string) => {
        const page = document.createElement("div");
        page.setAttribute("data-game", game);
        page.setAttribute(
            "data-game-settings",
            '{"scoring":"anyTry","offerShowAnswer":false,"goToPageWhenFinished":"end"}',
        );
        return page;
    };
    afterEach(() => setGamesOfBook({}));

    test("count, whatever the page says of them, and the page keeps its own", () => {
        setGamesOfBook({ a: { settings: { scoring: "firstTry" } } });
        const settings = readGamePageSettings(makePage("a"));
        expect(settings.scoring).toBe("firstTry");
        expect(settings.offerShowAnswer).toBe(true);
        expect(settings.goToPageWhenFinished).toBe("end");
    });

    test("a page whose game the book does not have goes by what it says itself", () => {
        setGamesOfBook({ a: { settings: { scoring: "firstTry" } } });
        expect(readGamePageSettings(makePage("b")).offerShowAnswer).toBe(false);
    });
});

describe("goesOnInGame", () => {
    const page = (settings: object) => {
        const it = pageWithSettings(JSON.stringify(settings));
        it.id = "one";
        return it;
    };
    test.each([
        ["the next page of the game", {}, ["one", "g2"], true],
        ["the next page, outside the game", {}, ["one", "story", "g2"], false],
        [
            "a named page of the game",
            { goToPageWhenFinished: "g2" },
            ["one", "story", "g2"],
            true,
        ],
        [
            "a named page outside the game",
            { goToPageWhenFinished: "story" },
            ["one", "g2", "story"],
            false,
        ],
        [
            "back to the menu of the game",
            { goToPageWhenFinished: "gMenu" },
            ["gMenu", "one", "g2"],
            false,
        ],
        ["a page of the same level", {}, ["one", "a2"], true],
        ["a page of another level", {}, ["one", "b1"], false],
        ["nothing at the end of the book", {}, ["one"], false],
    ])("%s", (_, settings, ids, expected) => {
        setPagesOfBook(
            ids.map((id) => ({
                id,
                game: id === "story" ? "" : "g",
                // "one" plays the level "a", and "b1" the level "b".
                level: { one: "a", a2: "a", b1: "b" }[id] ?? "",
            })),
        );
        expect(goesOnInGame(page(settings))).toBe(expected);
        setPagesOfBook([]);
    });

    test("the level that a button chose for this page counts, not its own", () => {
        const levels = ["a", "b"].map((id) => ({ id, rounds: [] }));
        setGamesOfBook({ g: { levels } });
        const one = page({});
        one.setAttribute("data-game", "g");
        one.setAttribute("data-played-by-script", "true");
        setPagesOfBook([
            { id: "one", game: "g", level: "a" },
            { id: "b1", game: "g", level: "b" },
        ]);
        expect(goesOnInGame(one)).toBe(false);
        chooseLevel("one", "b");
        expect(goesOnInGame(one)).toBe(true);
        chooseLevel("one", null);
        setGamesOfBook({});
        setPagesOfBook([]);
    });
});
