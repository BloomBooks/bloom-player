import { expect, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// Widget pages: a Bloom "Widget" page holds an HTML5 widget (a BookWidgets
// crossword, an ActivePresenter game, ...) that Bloom copied into the book's
// activities folder. The page is data-activity="iframe": the player does not
// talk to the widget, it only shows the widget's own index.html in an iframe.
// So what the player must get right is that the iframe finds the widget in the
// book's folder, the widget runs there, and the reader's clicks reach it.

// "Testing Away Again" has two widget pages: page 3, an ActivePresenter word
// game in a folder whose name has a space ("Words Game"), and page 4, a
// BookWidgets crossword.
const kWidgetBook = "/testBooks/Testing Away Again/index.htm";
const kWidgetBookFolder = "/testBooks/Testing%20Away%20Again/";

function collectPageErrors(page: Page): Error[] {
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));
    return errors;
}

test("[Test Case ID 539] each widget page shows its widget from the book's folder, running", async ({
    page,
}) => {
    const pageErrors = collectPageErrors(page);
    const wordGameLoaded = page.waitForResponse((response) =>
        response
            .url()
            .endsWith(`${kWidgetBookFolder}activities/Words%20Game/index.html`),
    );
    const crosswordLoaded = page.waitForResponse((response) =>
        response
            .url()
            .endsWith(`${kWidgetBookFolder}activities/MyCrossword/index.html`),
    );

    const player = new PlayerPage(page);
    await player.gotoBook(kWidgetBook, { "start-page": "2" });
    expect((await wordGameLoaded).status()).toBe(200);
    expect((await crosswordLoaded).status()).toBe(200);

    await expect(player.activePage()).toHaveAttribute("data-page-number", "3");
    const wordGame = player.activePage().frameLocator("iframe");
    // The game's own script draws its toolbar, with the project's name.
    await expect(wordGame.locator(".ap-tool-projectname")).toHaveText(
        "Word game",
    );

    await player.goToNextPage();
    await expect(player.activePage()).toHaveAttribute("data-page-number", "4");
    const crossword = player.activePage().frameLocator("iframe");
    // The crossword's own script builds the grid's squares from its config.
    await expect(crossword.locator("#crossword .box").first()).toBeVisible();
    expect(await crossword.locator("#crossword .box").count()).toBeGreaterThan(
        20,
    );

    expect(pageErrors).toEqual([]);
});

test("[Test Case ID 539] a widget answers the reader's clicks without the player turning the page", async ({
    page,
}) => {
    const pageErrors = collectPageErrors(page);
    const player = new PlayerPage(page);
    await player.gotoBook(kWidgetBook, { "start-page": "3" });
    await expect(player.activePage()).toHaveAttribute("data-page-number", "4");
    const crossword = player.activePage().frameLocator("iframe");

    // The squares' ids are B_<column>_<row>. B_3_6 is where word 1 down
    // (column 3) crosses word 9 across (row 6). A click there makes the
    // crossword mark both words and ask which one is meant.
    const crossing = crossword.locator("#B_3_6");
    const inWord1Down = crossword.locator("#B_3_15");
    const inWord9Across = crossword.locator("#B_5_6");
    await expect(
        inWord1Down,
        "test setup: nothing should be marked before the click",
    ).not.toHaveClass(/\bunclear\b/);
    await crossing.click();
    await expect(crossing).toHaveClass(/\bunclear\b/);
    await expect(inWord1Down).toHaveClass(/\bunclear\b/);
    await expect(inWord9Across).toHaveClass(/\bunclear\b/);

    await expect(
        player.activePage(),
        "A click in the widget should not turn the page",
    ).toHaveAttribute("data-page-number", "4");
    expect(pageErrors).toEqual([]);
});

// test-widget-iframe-messages' widget page (page index 2) carries
// data-player-options="{'hideNavigation':true}", which Bloom's Widget page
// sets so that the widget's own controls are the only ones the reader sees.
test("[Test Case ID 539] a widget page that asks for no navigation hides the player's page-turn buttons", async ({
    page,
}) => {
    const player = new PlayerPage(page);
    await player.gotoBook("/testBooks/test-widget-iframe-messages/index.htm", {
        "start-page": "1",
    });
    await expect(
        player.nextButton(),
        "test setup: the page before the widget should show the page-turn buttons",
    ).toBeVisible();

    await player.goToNextPage();
    await expect(player.activePage()).toHaveClass(/\bcustom-widget-page\b/);
    await expect(player.nextButton()).toBeHidden();
    await expect(player.prevButton()).toBeHidden();
});

// test-widget-message-activity's two pages (page numbers 1 and 2) run a book-folder activity
// (bl-9871-test-activity.js) and carry data-player-options="{'hideNavigation':true}". The
// activity draws its own Forward and Back buttons, which ask the player to turn the page by
// message (ActivityContext.navigateToNextPage and navigateToPreviousPage).
test("an activity page that asks for no navigation hides the page-turn buttons, and its own buttons turn the page by message", async ({
    page,
}) => {
    const pageErrors = collectPageErrors(page);
    const player = new PlayerPage(page);
    await player.gotoBook("/testBooks/test-widget-message-activity/index.htm");
    await expect(
        player.nextButton(),
        "test setup: the cover should show the page-turn buttons",
    ).toBeVisible();

    await player.goToNextPage();
    await expect(player.activePage()).toHaveAttribute("data-page-number", "1");
    await expect(player.nextButton()).toBeHidden();
    await expect(player.prevButton()).toBeHidden();

    await player.activePage().getByRole("button", { name: "Forward" }).click();
    await expect(player.activePage()).toHaveAttribute("data-page-number", "2");
    await expect(player.nextButton()).toBeHidden();

    await player.activePage().getByRole("button", { name: "Back" }).click();
    await expect(player.activePage()).toHaveAttribute("data-page-number", "1");

    await player.activePage().getByRole("button", { name: "Back" }).click();
    await expect(player.activePage()).toHaveClass(/\boutsideFrontCover\b/);
    await expect(
        player.nextButton(),
        "the page-turn buttons should show again on a page that does not hide them",
    ).toBeVisible();
    expect(pageErrors).toEqual([]);
});

// The ActivePresenter widget of test-widget-iframe-messages (page index 2) "owns" the page
// navigation: the "Back out of AP" button on its first slide posts
// {"messageType":"control","controlAction":"navigate-to-previous-page"} to the player from inside
// its iframe (activities/ORCoast/rlprez.js).
test("[Test Case ID 539] a widget turns the player's page by a message from its iframe", async ({
    page,
}) => {
    const player = new PlayerPage(page);
    await player.gotoBook("/testBooks/test-widget-iframe-messages/index.htm", {
        "start-page": "2",
    });
    await expect(player.activePage()).toHaveClass(/\bcustom-widget-page\b/);
    const widget = player.activePage().frameLocator("iframe");

    await widget.getByText("Back out of AP").click();

    await expect(player.activePage()).not.toHaveClass(/\bcustom-widget-page\b/);
    await expect(
        player.nextButton(),
        "the page before the widget should show the page-turn buttons",
    ).toBeVisible();
});
