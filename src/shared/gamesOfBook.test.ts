import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { readSettingsObject } from "./gamePageSettings";
import {
    chooseLevel,
    forgetChosenLevelUnlessOf,
    getLevelOfPage,
    numberLevelButtons,
    readGamesOfBook,
    setGamesOfBook,
    writeScriptsOnPages,
} from "./gamesOfBook";

test("the games are read from the list in the book's data div", () => {
    const book = document.createElement("div");
    book.innerHTML =
        '<div id="bloomDataDiv"><div data-book="games" lang="*">' +
        '[{"id":"a","name":"Counting","settings":{"scoring":"firstTry"}}]</div></div>';
    expect(readGamesOfBook(book)).toEqual({
        a: { name: "Counting", settings: { scoring: "firstTry" } },
    });
});

describe("the levels of a game", () => {
    const easy = { id: "easy", rounds: [{}] };
    const hard = { id: "hard", rounds: [{}], stopAfterRounds: 2 };
    let page: HTMLElement;
    beforeEach(() => {
        forgetChosenLevelUnlessOf(null);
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
        forgetChosenLevelUnlessOf("p");
        expect(getLevelOfPage(page)?.id).toBe("hard");
        forgetChosenLevelUnlessOf("score");
        expect(getLevelOfPage(page)?.id).toBe("easy");
    });

    test("a button whose level is gone starts the first, which is the number that it shows", () => {
        page.setAttribute("data-game-level", "hard");
        chooseLevel("p", "gone");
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

describe("numberLevelButtons", () => {
    test("leaves the numbers alone on a menu that is in no game", () => {
        const page = document.createElement("div");
        page.innerHTML = '<i data-game-level="b" data-level-number="2"></i>';
        numberLevelButtons(page);
        expect(page.firstElementChild!.getAttribute("data-level-number")).toBe(
            "2",
        );
    });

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
