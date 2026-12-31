import { afterEach, beforeEach, describe, expect, test } from "vitest";
import {
    chooseLevel,
    forgetChosenLevelsExceptOf,
    getLevelOfPage,
    goesOnToScorePage,
    numberLevelButtons,
    setPagesOfBook,
    readGamePageSettings,
    readGamesOfBook,
    readSettingsObject,
    setGamesOfBook,
    writeScriptsOnPages,
} from "./gamePageSettings";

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

    test("are read from the list in the book's data div", () => {
        const book = document.createElement("div");
        book.innerHTML =
            '<div id="bloomDataDiv"><div data-book="games" lang="*">' +
            '[{"id":"a","name":"Counting","settings":{"scoring":"firstTry"}}]</div></div>';
        expect(readGamesOfBook(book)).toEqual({
            a: { name: "Counting", settings: { scoring: "firstTry" } },
        });
    });

    test("a page whose game the book does not have goes by what it says itself", () => {
        setGamesOfBook({ a: { settings: { scoring: "firstTry" } } });
        expect(readGamePageSettings(makePage("b")).offerShowAnswer).toBe(false);
    });
});

describe("the levels of a game", () => {
    const easy = { id: "easy", rounds: [{}] };
    const hard = { id: "hard", rounds: [{}], stopAfterRounds: 2 };
    let page: HTMLElement;
    beforeEach(() => {
        forgetChosenLevelsExceptOf(null);
        setGamesOfBook({ g: { script: "count.js", levels: [easy, hard] } });
        page = document.createElement("div");
        page.id = "p";
        page.setAttribute("data-game", "g");
        page.setAttribute("data-played-by-script", "true");
    });
    afterEach(() => setGamesOfBook({}));

    test("a page plays its own level, or else the first", () => {
        expect(getLevelOfPage(page)?.id).toBe("easy");
        page.setAttribute("data-game-level", "hard");
        expect(getLevelOfPage(page)?.id).toBe("hard");
        expect(readSettingsObject(page).stopAfterTasks).toBe(2);
        page.setAttribute("data-game-level", "deleted");
        expect(getLevelOfPage(page)?.id).toBe("easy");
    });

    test("the level of a button counts while its page shows", () => {
        chooseLevel("p", "hard");
        forgetChosenLevelsExceptOf("p");
        expect(getLevelOfPage(page)?.id).toBe("hard");
        forgetChosenLevelsExceptOf("score");
        expect(getLevelOfPage(page)?.id).toBe("easy");
    });

    test("a button without a level starts the page's own", () => {
        chooseLevel("p", "hard");
        chooseLevel("p", null);
        expect(getLevelOfPage(page)?.id).toBe("easy");
    });

    test("only a page for the script gets it, and has a level", () => {
        const quiz = page.cloneNode() as HTMLElement;
        quiz.removeAttribute("data-played-by-script");
        writeScriptsOnPages([quiz, page]);
        expect(page.getAttribute("data-game-script")).toBe("count.js");
        expect(quiz.hasAttribute("data-game-script")).toBe(false);
        expect(getLevelOfPage(quiz)).toBeUndefined();
    });
});

describe("goesOnToScorePage", () => {
    const page = (settings: object) => {
        const it = pageWithSettings(JSON.stringify(settings));
        it.id = "one";
        return it;
    };
    test.each([
        ["the next page", {}, ["one", "score"], true],
        ["the next page, no score", {}, ["one", "two", "score"], false],
        [
            "the named page",
            { goToPageWhenFinished: "score" },
            ["one", "two", "score"],
            true,
        ],
        [
            "another named page",
            { goToPageWhenFinished: "two" },
            ["one", "score", "two"],
            false,
        ],
        ["nothing at the end of the book", {}, ["one"], false],
    ])("%s", (_, settings, ids, expected) => {
        setPagesOfBook(ids.map((id) => ({ id, isScorePage: id === "score" })));
        expect(goesOnToScorePage(page(settings))).toBe(expected);
        setPagesOfBook([]);
    });
});

describe("numberLevelButtons", () => {
    test("gives each button the place of its level, and the first to one whose level is gone", () => {
        setGamesOfBook({
            game: {
                levels: ["b", "a"].map((id) => ({ id, rounds: [] })),
            },
        });
        const page = document.createElement("div");
        page.setAttribute("data-game", "game");
        page.innerHTML = ["a", "b", "gone"]
            .map(
                (id) => `<i data-game-level="${id}" data-level-number="7"></i>`,
            )
            .concat('<i id="words" data-game-level="a"></i>')
            .join("");
        numberLevelButtons(page);
        expect(
            Array.from(page.children, (one) =>
                one.getAttribute("data-level-number"),
            ),
        ).toEqual(["2", "1", "1", null]);
        setGamesOfBook({});
    });
});
