import { expect, test } from "vitest";
import { takeOutHiddenPages } from "./gamesInBook";
import { chooseImages } from "./shared/gameMedia";

test("the pages that readers never see are taken out, also of a kind that this player does not know", () => {
    const book = document.createElement("div");
    book.innerHTML = `<div class="bloom-page" id="cover"></div>
        <div class="bloom-page bloom-hide-in-player bloom-game-media-page" id="animals"><div data-game-media-id="cow"><img src="cow.png"></div></div>
        <div class="bloom-page bloom-hide-in-player some-later-kind" id="later"></div>
        <div class="bloom-page" id="story"></div>`;

    takeOutHiddenPages(book, "http://localhost/book");

    const ids = Array.from(book.querySelectorAll(".bloom-page")).map(
        (page) => page.id,
    );
    expect(ids).toEqual(["cover", "story"]);
    // The games still have what the Game Media page held.
    expect(chooseImages("animals", [{}], Math.random)).toEqual([
        "http://localhost/book/cow.png",
    ]);
});
