import { expect, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// What changes when the reader chooses a language, or a host chooses it for
// them: the language that the book opens in, the cover's first-language
// text, comic bubbles' layout, Simple Choice buttons, how the menu names the
// languages, and the language of the control bar itself.

const kTestingAwayAgain = "/testBooks/Testing Away Again/index.htm";
const kDragAndDropGames = "/testBooks/drag and drop games/index.htm";
const kBloom66Games = "/testBooks/Bloom 6.6 Games/Bloom 6.6 Games.htm";

// Replaces `from` with `to` in the htm whose url matches `htmUrl` as it is
// served, so that a test book shows something that it has no example of.
// The regex must name the book's folder with a real "/": a bare file name
// would also match the player's own url, whose query holds the book's url.
async function rewriteBook(
    page: Page,
    htmUrl: RegExp,
    replacements: { from: string | RegExp; to: string }[],
) {
    await page.route(htmUrl, async (route) => {
        const response = await route.fetch();
        let html = await response.text();
        for (const { from, to } of replacements) {
            const changed = html.replace(from, to);
            if (changed === html) {
                throw new Error(
                    `test setup: the book no longer has ${from.toString()}`,
                );
            }
            html = changed;
        }
        await route.fulfill({ response, body: html });
    });
}

async function chooseLanguage(player: PlayerPage, name: string) {
    await player.languageMenuButton().click();
    const dialog = player.page.getByRole("dialog");
    await dialog.locator("label", { hasText: name }).click();
    await expect(dialog).not.toBeVisible();
}

// Opens the language menu, checks which language is chosen, and closes it.
async function expectChosenLanguage(player: PlayerPage, name: string) {
    await player.languageMenuButton().click();
    const dialog = player.page.getByRole("dialog");
    await expect(
        dialog.locator("label", { hasText: name }).getByRole("radio"),
    ).toBeChecked();
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).not.toBeVisible();
}

test.describe("the language that the book opens in", () => {
    // Page 1 of Testing Away Again is in English and French. In English, the
    // book's first language, it shows both; in French it shows only French.
    const kEnglishText = "This is a test.";
    const kFrenchText = "C'est un essai.";

    test("the lang url setting opens the book in that language", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kTestingAwayAgain, {
            lang: "fr",
            "start-page": "1",
            initiallyShowAppBar: "true",
        });
        await player.shouldSeePageText(kFrenchText);
        await expect(player.activePage().getByText(kEnglishText)).toBeHidden();
        await expectChosenLanguage(player, "French");
    });

    test("videoSettings chooses the language as lang does", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kTestingAwayAgain, {
            videoSettings: JSON.stringify({ lang: "fr" }),
            "start-page": "1",
            initiallyShowAppBar: "true",
        });
        await player.shouldSeePageText(kFrenchText);
        await expect(player.activePage().getByText(kEnglishText)).toBeHidden();
        await expectChosenLanguage(player, "French");
    });

    test("lang wins over the language of videoSettings", async ({ page }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kTestingAwayAgain, {
            lang: "en",
            videoSettings: JSON.stringify({ lang: "fr" }),
            initiallyShowAppBar: "true",
        });
        await expectChosenLanguage(player, "English");
    });

    test("a lang that the book lacks opens it in its first language", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kTestingAwayAgain, {
            lang: "de",
            "start-page": "1",
            initiallyShowAppBar: "true",
        });
        await player.shouldSeePageText(kEnglishText);
        await expectChosenLanguage(player, "English");
    });
});

test.describe("the cover's first-language name and topic", () => {
    // The cover of drag and drop games names its first language, Tetun. Its
    // topic is empty, so the test gives it one as the book is served.
    const kTopic = "Animal Stories";

    async function openWithTopic(page: Page, params: Record<string, string>) {
        await rewriteBook(page, /\/drag%20and%20drop%20games\/index\.htm/, [
            {
                from: /(<div class="coverBottomBookTopic[^>]*>)(<\/div>)/,
                to: `$1${kTopic}$2`,
            },
        ]);
        const player = new PlayerPage(page);
        await player.gotoBook(kDragAndDropGames, {
            initiallyShowAppBar: "true",
            ...params,
        });
        const langName = player.activePage().locator(".coverBottomLangName");
        const topic = player.activePage().locator(".coverBottomBookTopic");
        return { player, langName, topic };
    }

    test("go away when the reader changes language, and come back with the first language", async ({
        page,
    }) => {
        const { player, langName, topic } = await openWithTopic(page, {});
        await expect(langName).toHaveText("Tetun");
        await expect(langName).toBeVisible();
        await expect(topic).toHaveText(kTopic);
        await expect(topic).toBeVisible();

        await chooseLanguage(player, "English");
        await expect(langName).toBeHidden();
        await expect(topic).toBeHidden();

        await chooseLanguage(player, "Tetun");
        await expect(langName).toBeVisible();
        await expect(topic).toBeVisible();
    });

    test("do not show in a book that opens in another language", async ({
        page,
    }) => {
        const { langName, topic } = await openWithTopic(page, { lang: "en" });
        await expect(langName).toBeHidden();
        await expect(topic).toBeHidden();
    });
});

test("comic bubbles take the layout saved for the chosen language", async ({
    page,
}) => {
    // Page 1 of drag and drop games has an instructions bubble whose Tetun
    // text keeps its layout in data-bubble-alternate, as Bloom saves it. The
    // test gives the bubble's English text a layout of its own, and the page
    // a comic SVG for each language, as Bloom makes them for a book whose
    // bubbles differ between languages.
    const kEnglishStyle =
        "left: 200px; top: 150px; width: 300px; height: 40px; position: absolute;";
    await rewriteBook(page, /\/drag%20and%20drop%20games\/index\.htm/, [
        {
            // (The book's data div has an earlier "spell-words-instructions".)
            from: /(<div class="bloom-textOverPicture" style="left: 5px; top: 5px; width: 364px; height: 33px;[\s\S]*?data-book="spell-words-instructions" lang="en")/,
            to: `$1 data-bubble-alternate="{\`lang\`:\`en\`,\`style\`:\`${kEnglishStyle}\`,\`tails\`:[]}"`,
        },
        {
            from: '<div class="bloom-textOverPicture" style="left: 5px; top: 5px; width: 364px; height: 33px;',
            to:
                '<svg class="comical-generated" data-lang="tet" data-testid="bubbles-tet" width="20" height="20"></svg>' +
                '<svg class="comical-alternate" data-lang="en" data-testid="bubbles-en" width="20" height="20" style="display: none"></svg>' +
                '<div class="bloom-textOverPicture" style="left: 5px; top: 5px; width: 364px; height: 33px;',
        },
    ]);
    const player = new PlayerPage(page);
    await player.gotoBook(kDragAndDropGames, {
        "start-page": "1",
        initiallyShowAppBar: "true",
    });
    const bubble = player
        .activePage()
        .locator(".bloom-textOverPicture")
        .filter({
            has: page.locator('[data-book="spell-words-instructions"]'),
        });
    const tetunSvg = player.activePage().getByTestId("bubbles-tet");
    const englishSvg = player.activePage().getByTestId("bubbles-en");
    await expect(bubble).toHaveAttribute("style", /left: 5px; top: 5px;/);
    await expect(tetunSvg).toBeVisible();
    await expect(englishSvg).toBeHidden();

    await chooseLanguage(player, "English");
    await expect(bubble).toHaveAttribute("style", kEnglishStyle);
    await expect(englishSvg).toBeVisible();
    await expect(tetunSvg).toBeHidden();

    await chooseLanguage(player, "Tetun");
    await expect(bubble).toHaveAttribute("style", /left: 5px; top: 5px;/);
    await expect(tetunSvg).toBeVisible();
    await expect(englishSvg).toBeHidden();
});

test.describe("a Simple Choice activity", () => {
    // Page 9 of Bloom 6.6 Games asks the reader to choose the word for a
    // circle, with choices in English only. The test gives each choice a
    // French text as the book is served.
    const french = {
        circle: "cercle",
        square: "carré",
        triangle: "triangle (fr)",
    };

    async function openChoicePage(page: Page) {
        await rewriteBook(
            page,
            /\/Bloom%206\.6%20Games\/Bloom%206\.6%20Games\.htm/,
            Object.entries(french).map(([english, frenchText]) => ({
                from: new RegExp(
                    `(<div class="bloom-editable ButtonText-style [^"]*" lang="en" contenteditable="true"><p>${english}</p></div>)`,
                ),
                to: `$1<div class="bloom-editable ButtonText-style" lang="fr" contenteditable="true"><p>${frenchText}</p></div>`,
            })),
        );
        const player = new PlayerPage(page);
        await player.gotoBook(kBloom66Games, {
            "start-page": "9",
            initiallyShowAppBar: "true",
        });
        const choices = player.activePage().locator("button.player-button");
        await expect(choices).toHaveCount(3);
        return { player, choices };
    }

    test("shows its choices in the chosen language", async ({ page }) => {
        const { player, choices } = await openChoicePage(page);
        for (const english of Object.keys(french)) {
            await expect(
                choices.getByText(english, { exact: true }),
            ).toBeVisible();
        }

        await chooseLanguage(player, "français");
        for (const [english, frenchText] of Object.entries(french)) {
            await expect(
                choices.getByText(frenchText, { exact: true }),
            ).toBeVisible();
            await expect(
                choices.getByText(english, { exact: true }),
            ).toBeHidden();
        }
    });

    // BL-17637: a change of language reloads the pages from the stored html,
    // and nothing gives the new buttons of the page in view their listeners,
    // until the reader turns away from the page and back.
    test.fail(
        "still marks the right choice after a change of language",
        async ({ page }) => {
            const { player, choices } = await openChoicePage(page);
            await chooseLanguage(player, "français");
            const correct = choices.filter({ hasText: french.circle });
            await correct.click();
            await expect(correct).toHaveClass(/chosen-correct/, {
                timeout: 5000,
            });
        },
    );
});

test.describe("the language menu's names", () => {
    test("name a language by its autonym, with its English name, also for a code with a region", async ({
        page,
    }) => {
        // Page 11 of Bloom 6.6 Games has a heading in a dozen languages, in
        // a group that Bloom keeps out of the book's list of languages. The
        // test lets them in, as the book is served. Its meta.json names
        // only English, so the player names the others from its own table
        // of autonyms.
        await rewriteBook(
            page,
            /\/Bloom%206\.6%20Games\/Bloom%206\.6%20Games\.htm/,
            [
                {
                    from: "bloom-translationGroup bloom-ignoreChildrenForBookLanguageList",
                    to: "bloom-translationGroup",
                },
            ],
        );
        const player = new PlayerPage(page);
        await player.gotoBook(kBloom66Games, { initiallyShowAppBar: "true" });
        await player.languageMenuButton().click();
        const names = page.getByRole("dialog").locator("label");
        for (const name of [
            "English",
            "中文 (Chinese)", // zh-CN
            "français (French)",
            "español (Spanish)",
            "বাংলা (Bangla)",
        ]) {
            await expect(names.filter({ hasText: name })).toHaveCount(1);
        }
    });

    test("keep the book's own name for a language, with its English name", async ({
        page,
    }) => {
        // drag and drop games' meta.json names its first language "Tetun",
        // which the table calls "Tetum" in English, and its second
        // "English".
        const player = new PlayerPage(page);
        await player.gotoBook(kDragAndDropGames, {
            initiallyShowAppBar: "true",
        });
        await player.languageMenuButton().click();
        const names = page.getByRole("dialog").locator("label");
        await expect(names).toHaveText(["Tetun (Tetum)", "English"]);
    });
});

test.describe("the control bar's labels", () => {
    // The language button's tooltip, which Bloom Player has in French,
    // Spanish and some other languages, but not in German.
    function languageButtonTooltip(player: PlayerPage) {
        return player.languageMenuButton().locator("title");
    }

    // Testing Away Again, made to say that its first language is French.
    async function openFrenchBook(page: Page) {
        await rewriteBook(page, /\/Testing%20Away%20Again\/index\.htm/, [
            {
                from: /(data-book="contentLanguage1" lang="\*">\s*)en(\s*<)/,
                to: "$1fr$2",
            },
        ]);
        const player = new PlayerPage(page);
        await player.gotoBook(kTestingAwayAgain, {
            initiallyShowAppBar: "true",
        });
        return player;
    }

    test.describe("in a French browser", () => {
        test.use({ locale: "fr-FR" });
        test("are in French in an English book", async ({ page }) => {
            const player = new PlayerPage(page);
            await player.gotoBook(kTestingAwayAgain, {
                initiallyShowAppBar: "true",
            });
            await expect(languageButtonTooltip(player)).toHaveText(
                "Choisir Langue",
            );
        });
    });

    test.describe("in an English browser", () => {
        test.use({ locale: "en-US" });
        // BL-17616: the player's dictionary has no English strings (English
        // is each label's default), so it passes over "en" and takes the
        // book's French.
        test.fail("are in English in a French book", async ({ page }) => {
            const player = await openFrenchBook(page);
            await expect(languageButtonTooltip(player)).toHaveText(
                "Choose Language",
            );
        });
    });

    test.describe("in a Spanish browser", () => {
        test.use({ locale: "es-ES" });
        test("are in Spanish in a French book", async ({ page }) => {
            const player = await openFrenchBook(page);
            await expect(languageButtonTooltip(player)).toHaveText(
                "Elija el idioma",
            );
        });
    });

    test.describe("in a browser whose language the player lacks", () => {
        test.use({ locale: "de-DE" });
        test("are in the book's first language", async ({ page }) => {
            const player = await openFrenchBook(page);
            await expect(languageButtonTooltip(player)).toHaveText(
                "Choisir Langue",
            );
        });
    });
});
