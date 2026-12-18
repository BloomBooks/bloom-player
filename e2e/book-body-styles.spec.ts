import { expect, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// A book's rules on its <body> (e.g. basePage.css's `body { font-size: 10pt; line-height: 1.5 }`)
// must reach its pages, although the player scopes the book's CSS inside each slide and the
// book's own <body> is not in the document. The expected sizes are what bloom-player 2.22.0
// showed, where the rules reached the player's own <body> and so, by inheritance, the pages.
const books = [
    {
        name: "a Bloom 5.0 book, whose body rules name only body",
        url: "/testBooks/two-language-talking-book/two-language-talking-book.htm",
    },
    {
        name: "a Bloom 6.5 book, whose body rules also name div.bloomPlayer-page",
        url: "/testBooks/Bloom6.5-immunisations/index.htm",
    },
];

for (const book of books) {
    test(`${book.name} shows its cover title at the size Bloom gives it`, async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(book.url);

        const title = player
            .activePage()
            .locator('[data-book="bookTitle"]:visible')
            .first();
        await expect(title).toHaveCSS("font-size", "33.3333px");
        await expect(title).toHaveCSS("line-height", "36.6667px");
    });
}
