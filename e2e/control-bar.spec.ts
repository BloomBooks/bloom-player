import { expect, Locator, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// The control bar above the page and the URL settings that shape it
// (e2e/COVERAGE.md rows 4.6, 4.7, 4.8 and 4.9).

// multibook-target1 has no narration and opens on its cover, where a click
// on the page's corner lands on no link.
const kSilentBookUrl = "/testBooks/multibook-target1/index.htm";
// Bloom5.4-activities' page index 3 is a comprehension quiz.
const kActivitiesBook =
    "/testBooks/Bloom5.4-activities/Bloom5.4-activities.htm";
const kQuizPageIndex = "3";
// two-language-talking-book has narration, so its bar has a Play/Pause
// button, and two languages, so its bar has a language button. Page index 4
// is its content page.
const kTalkingBookUrl = "/testBooks/two-language-talking-book";
const kTalkingBookContentPage = "4";

// Every message that the player sends to its host, by messageType, in the
// order sent. The stub is Bloom Reader's injected ParentProxy, which the
// player prefers to postMessage when it is there (externalContext.ts).
async function recordHostMessages(page: Page): Promise<void> {
    await page.addInitScript(() => {
        const sent: string[] = [];
        (window as any).__sentToHost = sent;
        (window as any).ParentProxy = {
            receiveMessage: (message: string) =>
                sent.push(JSON.parse(message).messageType),
        };
    });
}

const hostMessages = (page: Page): Promise<string[]> =>
    page.evaluate(() => [...(window as any).__sentToHost]);

const clearHostMessages = (page: Page): Promise<void> =>
    page.evaluate(() => {
        (window as any).__sentToHost.length = 0;
    });

const controlBar = (page: Page): Locator => page.locator("#control-bar");

// The bar slides up out of the window when hidden (a negative top margin
// as tall as the bar, bloom-player-ui.less), so it is hidden when its bottom
// edge is at or above the top of the window.
async function controlBarBottom(page: Page): Promise<number> {
    const box = await controlBar(page).boundingBox();
    if (!box) throw new Error("the control bar is not in the page");
    return box.y + box.height;
}

async function shouldShowControlBar(player: PlayerPage): Promise<void> {
    await expect(controlBar(player.page)).toHaveClass(/\bvisible\b/);
    await expect.poll(() => controlBarBottom(player.page)).toBeGreaterThan(40);
    await expect(player.page.locator("#pageNumberControl")).toBeVisible();
}

async function shouldHideControlBar(player: PlayerPage): Promise<void> {
    await expect(controlBar(player.page)).not.toHaveClass(/\bvisible\b/);
    await expect.poll(() => controlBarBottom(player.page)).toBeLessThan(1);
    await expect(player.page.locator("#pageNumberControl")).toHaveCount(0);
}

async function pageHeight(player: PlayerPage): Promise<number> {
    const box = await player.activePage().boundingBox();
    if (!box) throw new Error("no page is showing");
    return box.height;
}

// Clicks the page near its top left corner, away from its text and links.
const clickThePage = (player: PlayerPage) =>
    player.activePage().click({ position: { x: 15, y: 15 } });

test.describe("allowToggleAppBar", () => {
    test("a click on the page hides the control bar, enlarges the page and tells the host; another brings them back", async ({
        page,
    }) => {
        await recordHostMessages(page);
        const player = new PlayerPage(page);
        await player.gotoBook(kSilentBookUrl, { allowToggleAppBar: "true" });
        await shouldShowControlBar(player);
        expect(await hostMessages(page)).toContain("showNavBar");
        expect(await hostMessages(page)).not.toContain("hideNavBar");
        const heightWithBar = await pageHeight(player);
        await clearHostMessages(page);

        await clickThePage(player);
        await shouldHideControlBar(player);
        // The player rescales the page once the bar has slid away, to fill
        // the room that the bar and the page chooser left.
        await expect
            .poll(() => pageHeight(player))
            .toBeGreaterThan(heightWithBar + 40);
        expect(await hostMessages(page)).toEqual(["hideNavBar"]);
        await clearHostMessages(page);

        await clickThePage(player);
        await shouldShowControlBar(player);
        await expect
            .poll(async () =>
                Math.abs((await pageHeight(player)) - heightWithBar),
            )
            .toBeLessThan(2);
        expect(await hostMessages(page)).toEqual(["showNavBar"]);
    });

    test("without it, a click on the page leaves the control bar alone", async ({
        page,
    }) => {
        await recordHostMessages(page);
        const player = new PlayerPage(page);
        await player.gotoBook(kSilentBookUrl);
        await shouldShowControlBar(player);
        const heightWithBar = await pageHeight(player);
        await clearHostMessages(page);

        await clickThePage(player);
        // The bar would start to slide at once, and the page would rescale
        // 350 ms later; give both time to happen if they were going to.
        await page.waitForTimeout(800);
        await shouldShowControlBar(player);
        expect(await pageHeight(player)).toBeCloseTo(heightWithBar, 0);
        expect(await hostMessages(page)).toEqual([]);
    });

    test("initiallyShowAppBar=false opens the book without the control bar, and a click shows it", async ({
        page,
    }) => {
        await recordHostMessages(page);
        const player = new PlayerPage(page);
        await player.gotoBook(kSilentBookUrl, {
            allowToggleAppBar: "true",
            initiallyShowAppBar: "false",
        });
        await shouldHideControlBar(player);
        expect(await hostMessages(page)).toContain("hideNavBar");
        expect(await hostMessages(page)).not.toContain("showNavBar");
        const heightWithoutBar = await pageHeight(player);
        await clearHostMessages(page);

        await clickThePage(player);
        await shouldShowControlBar(player);
        await expect
            .poll(() => pageHeight(player))
            .toBeLessThan(heightWithoutBar - 40);
        expect(await hostMessages(page)).toEqual(["showNavBar"]);
    });

    test("a click on a quiz answer chooses the answer and leaves the control bar alone (BL-7533)", async ({
        page,
    }) => {
        await recordHostMessages(page);
        const player = new PlayerPage(page);
        await player.gotoBook(kActivitiesBook, {
            allowToggleAppBar: "true",
            "start-page": kQuizPageIndex,
        });
        const answer = player
            .activePage()
            .locator(".checkbox-and-textbox-choice:not(.empty)")
            .first();
        await expect(answer).toBeVisible();
        await shouldShowControlBar(player);
        await clearHostMessages(page);

        await answer.click();
        // The click reached the quiz: the answer is now chosen.
        await expect(answer.locator("input[type=checkbox]")).toBeChecked();
        await page.waitForTimeout(800);
        await shouldShowControlBar(player);
        expect(await hostMessages(page)).not.toContain("hideNavBar");
    });
});

test.describe("the full-screen button", { tag: "@webkit" }, () => {
    const enterButton = (page: Page) =>
        controlBar(page).getByRole("button", {
            name: "Full Screen",
            exact: true,
        });
    const exitButton = (page: Page) =>
        controlBar(page).getByRole("button", { name: "Exit Full Screen" });
    // The one button, whichever icon it shows. The bar chooses the icon from
    // document.fullscreenElement when it renders (controlBar.tsx), and in a
    // real browser the window's resize on entering full screen re-renders it.
    // Playwright's Chromium, headless or not, enters full screen without
    // resizing the window, so the icon stays "Full Screen" there and this
    // test does not check it.
    const fullScreenButton = (page: Page) =>
        controlBar(page)
            .locator("button")
            .filter({
                has: page.locator(
                    'svg[aria-label="Full Screen"], svg[aria-label="Exit Full Screen"]',
                ),
            });
    const fullScreenElement = (page: Page) =>
        page.evaluate(() => document.fullscreenElement?.tagName ?? null);

    test("enters full screen, and leaves it again", async ({ page }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kSilentBookUrl);
        await expect(enterButton(page)).toBeVisible();
        expect(await fullScreenElement(page)).toBeNull();

        await fullScreenButton(page).click();
        await expect.poll(() => fullScreenElement(page)).toBe("HTML");

        await fullScreenButton(page).click();
        await expect.poll(() => fullScreenElement(page)).toBeNull();
    });

    test("hideFullScreenButton=true removes it (BL-8834)", async ({ page }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kSilentBookUrl, { hideFullScreenButton: "true" });
        await shouldShowControlBar(player);
        await expect(enterButton(page)).toHaveCount(0);
        await expect(exitButton(page)).toHaveCount(0);
    });
});

test.describe("extraButtons", () => {
    const kButtons = [
        {
            id: "goToLibrary",
            iconUrl: "/testBooks/multibook-index/happy-pirate.png",
            description: "Go to the library",
        },
        {
            id: "shareBook",
            iconUrl: "/testBooks/multibook-index/license.png",
            description: "Share this book",
        },
    ];

    test("each shows with its icon and title, and a click sends its id to the host", async ({
        page,
    }) => {
        await recordHostMessages(page);
        const player = new PlayerPage(page);
        // The player decodes the parameter once more after reading it from
        // the url (getExtraButtons), as Bloom Library encodes it.
        await player.gotoBook(kSilentBookUrl, {
            extraButtons: encodeURIComponent(JSON.stringify(kButtons)),
        });

        for (const button of kButtons) {
            const shown = controlBar(page).locator(
                `button[title="${button.description}"]`,
            );
            await expect(shown).toBeVisible();
            const icon = shown.locator("img");
            await expect(icon).toHaveAttribute("src", button.iconUrl);
            // The icon loaded: a broken image has no natural width.
            await expect
                .poll(() =>
                    icon.evaluate((img: HTMLImageElement) => img.naturalWidth),
                )
                .toBeGreaterThan(0);
        }

        for (const button of kButtons) {
            await clearHostMessages(page);
            await controlBar(page)
                .locator(`button[title="${button.description}"]`)
                .click();
            await expect.poll(() => hostMessages(page)).toEqual([button.id]);
        }
    });
});

test.describe("videoPreviewMode", () => {
    // What the bar has in the ordinary player, and leaves out in Bloom's
    // Publish > Audio or Video preview.
    const backButton = (page: Page) => page.getByTestId("history-back-button");
    const playPauseButton = (page: Page) =>
        page.getByRole("button", { name: "PlayPause" });
    const fullScreenButton = (page: Page) =>
        controlBar(page).getByRole("button", {
            name: "Full Screen",
            exact: true,
        });
    const pageChooser = (page: Page) => page.locator("#pageNumberControl");
    const languageButton = (page: Page) =>
        page.locator('[aria-label="Choose Language"]');

    test("the ordinary player shows the bar's buttons and the page chooser", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kTalkingBookUrl, {
            "start-page": kTalkingBookContentPage,
            showBackButton: "true",
        });
        await player.shouldSeePageText("This is the English sentence.");
        await expect(backButton(page)).toBeVisible();
        await expect(playPauseButton(page)).toBeVisible();
        await expect(fullScreenButton(page)).toBeVisible();
        await expect(pageChooser(page)).toBeVisible();
        await expect(languageButton(page)).toBeVisible();
    });

    test("shows the page with the control bar but without its back, Play/Pause and full-screen buttons or the page chooser", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kTalkingBookUrl, {
            "start-page": kTalkingBookContentPage,
            showBackButton: "true",
            videoPreviewMode: "true",
            // The preview shows the bar even when the url asks for none.
            initiallyShowAppBar: "false",
        });
        await player.shouldSeePageText("This is the English sentence.");
        await expect(controlBar(page)).toHaveClass(/\bvisible\b/);
        // The language button stays, so that the person can choose the
        // video's language.
        await expect(languageButton(page)).toBeVisible();
        await expect(backButton(page)).toHaveCount(0);
        await expect(playPauseButton(page)).toHaveCount(0);
        await expect(fullScreenButton(page)).toHaveCount(0);
        await expect(pageChooser(page)).toHaveCount(0);
    });
});
