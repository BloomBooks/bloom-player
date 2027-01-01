import { expect, test } from "@playwright/test";
import { kDragImagesPageId, openDragImagesPage, pressButton } from "./gameBook";

// A level whose rounds take their images from a Game Media page (src/shared/gameMedia.ts). The reader never sees that page.

const kScript = `
export const declareWhatGameNeeds = () => ({
    expectTaskValues: { howMany: "number" },
    canPlayWithCheckButton: true,
    canPlayWithoutCheckButton: false,
});
export const startGame = (page, host) => {
    host.enableCheckButton(true);
    return { isPlayersAnswerRight: () => true };
};`;

const kPageLabel = "Drag Images to Targets";

const games = [
    {
        id: "g",
        name: "Counting",
        settings: {},
        script: "count.js",
        levels: [
            {
                id: "l",
                mediaPage: "animals",
                rounds: [
                    { values: { howMany: 2 }, media: "dog" },
                    { values: { howMany: 3 } },
                ],
            },
        ],
    },
];
const row = (id: string, image: string) =>
    `<div data-game-media-id="${id}"><img src="${image}"></div><div></div><div></div>`;

test("each round shows its image of the Game Media page, which is not a page for the reader", async ({
    page,
}) => {
    await page.route(
        (url) => url.pathname.endsWith("/count.js"),
        (route) =>
            route.fulfill({ contentType: "text/javascript", body: kScript }),
    );
    const player = await openDragImagesPage(page, [
        [
            `id="bloomDataDiv">`,
            `id="bloomDataDiv"><div data-book="games" lang="*">${JSON.stringify(games)}</div>`,
        ],
        [
            `id="${kDragImagesPageId}"`,
            `id="${kDragImagesPageId}" data-game="g" data-played-by-script="true"`,
        ],
        // After the label of the page, which is its first child: an image that the page repeats.
        [
            kPageLabel,
            `${kPageLabel}</div><div data-repeat="howMany" style="position:absolute;width:300px;height:100px"><div class="bloom-imageContainer"><img src="own.png"></div></div><div hidden>`,
        ],
        [
            `</body>`,
            `<div class="bloom-page bloom-hide-in-player bloom-game-media-page" id="animals" data-game="g">${row("cow", "cow.png")}${row("dog", "dog.png")}</div></body>`,
        ],
    ]);
    await expect(page.locator("#animals")).toHaveCount(0);
    const shown = player.activePage().locator(".repeated-pictures > div > div");
    await expect(shown).toHaveCount(2);
    await expect(shown.first()).toHaveAttribute("style", /dog\.png/);
    await pressButton(player.activePage().locator(".check-button"));
    await pressButton(player.activePage().locator(".game-next-button"));
    await expect(shown).toHaveCount(3);
    await expect(shown.first()).toHaveAttribute("style", /cow\.png/);
});
