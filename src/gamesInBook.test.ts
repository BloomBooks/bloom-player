import { expect, test } from "vitest";
import { findGamesWithMenu } from "./gamesInBook";

test("a game with a menu goes on for as long as the pages say that they are in it", () => {
    const pages = ["", "counting", "counting", "counting", "", ""].map(
        (game) => {
            const page = document.createElement("div");
            if (game) page.setAttribute("data-game", game);
            return page;
        },
    );
    pages[2].setAttribute("data-activity", "drag-image-to-target");
    expect(findGamesWithMenu(pages)).toEqual([{ menu: 1, last: 3 }]);
});

test("a page of links before game pages that name no game is no menu", () => {
    const menu = document.createElement("div");
    menu.innerHTML = '<div data-href="#level"></div>';
    const level = document.createElement("div");
    level.id = "level";
    level.setAttribute("data-activity", "drag-image-to-target");
    expect(findGamesWithMenu([menu, level])).toEqual([]);
});
