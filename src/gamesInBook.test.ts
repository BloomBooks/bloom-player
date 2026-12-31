import { expect, test } from "vitest";
import { findGamesWithMenu } from "./gamesInBook";

// Makes pages with the ids a, b, c... from what each links to, and, for a game page, its settings.
function makePages(
    ...pages: { links?: string; game?: Record<string, unknown> }[]
): HTMLElement[] {
    return pages.map(({ links = "", game }, i) => {
        const page = document.createElement("div");
        page.id = "abcdefgh"[i];
        page.innerHTML = Array.from(links)
            .map((id) => `<div data-href="#${id}"></div>`)
            .join("");
        if (game) {
            page.setAttribute("data-activity", "drag-image-to-target");
            page.setAttribute("data-game-settings", JSON.stringify(game));
        }
        return page;
    });
}
const keeps = { keepPlayerOnPageUntilFinished: true };

test("a game is the levels of its menu and the page that they go on to", () => {
    const toScore = { ...keeps, goToPageWhenFinished: "e" };
    const pages = makePages(
        {},
        { links: "cd" },
        { game: toScore },
        { game: toScore },
        { links: "b" },
        {},
    );
    expect(findGamesWithMenu(pages)).toEqual([{ menu: 1, last: 4 }]);
});

test("pages that say which game they are in decide where it ends", () => {
    const pages = makePages(
        { links: "c" },
        { links: "c" },
        { game: {} },
        {},
        {},
    );
    [1, 2, 3].forEach((i) => pages[i].setAttribute("data-game", "counting"));
    expect(findGamesWithMenu(pages)).toEqual([{ menu: 1, last: 3 }]);
});

test("a level of several pages belongs to the game, and the story after it does not", () => {
    const pages = makePages(
        { links: "b" },
        { game: keeps },
        { game: keeps },
        {},
    );
    expect(findGamesWithMenu(pages)).toEqual([{ menu: 0, last: 2 }]);
});

test("a page after a level that only leads back to a level belongs to the game", () => {
    const pages = makePages(
        { links: "b" },
        { game: { ...keeps, goToPageWhenFinished: "c" } },
        { links: "b" },
        {},
    );
    expect(findGamesWithMenu(pages)).toEqual([{ menu: 0, last: 2 }]);
});

test("a page after a level that leads to a story page, as the menu does too, does not belong to the game", () => {
    const pages = makePages(
        { links: "bd" },
        { game: keeps },
        { links: "d" },
        {},
    );
    expect(findGamesWithMenu(pages)).toEqual([{ menu: 0, last: 1 }]);
});

test("a story page that a game goes on to does not belong to the game", () => {
    const pages = makePages(
        { links: "b" },
        { game: { ...keeps, goToPageWhenFinished: "c" } },
        {},
        {},
    );
    expect(findGamesWithMenu(pages)).toEqual([{ menu: 0, last: 1 }]);
});

test.each([
    ["story pages, then a game", [{ links: "bc" }, {}, { game: keeps }]],
    ["a game that lets the reader go on", [{ links: "b" }, { game: {} }]],
])("a page of links before %s is no menu of a game", (_, pages) => {
    expect(findGamesWithMenu(makePages(...pages))).toEqual([]);
});
