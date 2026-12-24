import { expect, Locator, Page, test } from "@playwright/test";

// Playwright's touchscreen can only tap, and the Chrome DevTools Protocol that
// sends a moving finger is Chromium's alone; WebKit's Touch constructor is not
// exposed to pages either. So a test that drags a finger skips itself in WebKit.
export function skipFingerDragInWebKit(page: Page): void {
    test.skip(
        page.context().browser()?.browserType().name() === "webkit",
        "Playwright cannot move a finger on a touch screen in WebKit: its touchscreen only taps, and the DevTools Protocol touch events are Chromium's",
    );
}

// Page object for driving bloom-player the way a user does, against the real
// built dist/bloomplayer.htm. Successor to src/stories/BloomPlayerTester.ts,
// with Playwright auto-waiting locators instead of fixed sleeps.
//
// Key rule: swiper keeps the neighboring slides' content in the DOM, so any
// assertion about what the user is "seeing" must be scoped to the active slide.
export class PlayerPage {
    constructor(public readonly page: Page) {}

    // Navigates to the player with the given book url (relative urls resolve
    // against the e2e server, e.g. "/testBooks/multibook-index/index.htm"),
    // and waits for the player's startup window to end.
    public async gotoBook(
        bookUrl: string,
        params: Record<string, string> = {},
    ): Promise<void> {
        await this.openBook(bookUrl, params);
        await this.waitForPlayerToSettle();
    }

    // Navigates to the player with the given book url, as gotoBook does, but
    // returns as soon as it shows a page, while its startup window may still
    // be running.
    public async openBook(
        bookUrl: string,
        params: Record<string, string> = {},
    ): Promise<void> {
        const query = new URLSearchParams({ url: bookUrl, ...params });
        // In Playwright's WebKit on Windows, the load event of some books
        // (Bloom 6.6 Games, test-widget-message-activity) never fires: the
        // document stays "interactive" with no request pending, after WebKit
        // cancels the requests for the host fonts that the e2e server does not
        // have. The player shows the book all the same, so in WebKit the test
        // waits for the page itself rather than for the load event.
        const isWebKit =
            this.page.context().browser()?.browserType().name() === "webkit";
        await this.page.goto(`/bloomplayer.htm?${query.toString()}`, {
            waitUntil: isWebKit ? "domcontentloaded" : "load",
        });
        await this.shouldShowAPage();
    }

    // Opens the book as openBook does, with the page's clock held still, so
    // that the player's startup window (see waitForPlayerToSettle) stays open
    // until endStartupWindow. A page turn made in between is certain to land
    // inside the window.
    public async openBookWithClockHeld(
        bookUrl: string,
        params: Record<string, string> = {},
    ): Promise<void> {
        await this.page.clock.install();
        await this.page.clock.pauseAt(new Date(Date.now() + 60_000));
        await this.openBook(bookUrl, params);
    }

    // Lets the held clock run past the end of the startup window.
    public async endStartupWindow(): Promise<void> {
        await this.page.clock.runFor(2000);
    }

    // After loading a book (initially or by following a cross-book link), the
    // player runs a fixed 500ms "startingUpSwiper" stabilization window
    // (finishUp in bloom-player-core) during which a page turn starts nothing
    // on the new page until the window ends, and swiper is held on the start
    // page when the url names one. There is currently no DOM signal for the
    // end of that window, so we wait it out.
    // (Candidate improvement during the modernization: expose a ready
    // attribute so this — and manual testers — can know the player is ready.)
    public async waitForPlayerToSettle(): Promise<void> {
        await this.page.waitForTimeout(800);
        // If the browser blocked audio autoplay, the player covers the page
        // with a big play button; a user's first act is to tap it.
        const bigPlayButton = this.page.locator(
            ".bigButtonOverlay .bigPlayButton",
        );
        if (await bigPlayButton.isVisible()) {
            await bigPlayButton.click();
            await bigPlayButton.waitFor({ state: "hidden" });
        }
    }

    public activePage(): Locator {
        return this.page.locator(".swiper-slide-active .bloom-page");
    }

    // Resolves when the player has finished loading a book and is showing a page.
    public async shouldShowAPage(): Promise<void> {
        await expect(this.activePage()).toBeVisible();
    }

    public async shouldSeePageText(text: string): Promise<void> {
        await expect(
            this.activePage().getByText(text, { exact: false }).first(),
        ).toBeVisible();
    }

    public nextButton(): Locator {
        return this.page.locator(".swiper-button-next");
    }

    public prevButton(): Locator {
        return this.page.locator(".swiper-button-prev");
    }

    // The action helpers settle first: the preceding step may have loaded a
    // new book (multi-book links, back button), putting the player back in its
    // input-suppressing startup window.
    public async goToNextPage(): Promise<void> {
        await this.waitForPlayerToSettle();
        await this.nextButton().click();
    }

    public async goToPreviousPage(): Promise<void> {
        await this.waitForPlayerToSettle();
        await this.prevButton().click();
    }

    public async clickLinkInPage(text: string): Promise<void> {
        await this.waitForPlayerToSettle();
        await this.activePage().locator("a", { hasText: text }).first().click();
    }

    public backButton(): Locator {
        return this.page.getByTestId("history-back-button");
    }

    public async clickBackButton(): Promise<void> {
        await this.waitForPlayerToSettle();
        await this.backButton().click();
    }

    public languageMenuButton(): Locator {
        return this.page.locator('[aria-label="Choose Language"]');
    }

    public playPauseButton(): Locator {
        return this.page.getByRole("button", { name: "PlayPause" });
    }

    // Flicks one finger 240 pixels to the left or right, starting at the
    // middle of the element. Playwright's touchscreen can only tap, so this
    // sends the touch events through the Chrome DevTools Protocol; the test
    // must run with hasTouch. The flick must take less than Swiper's
    // longSwipesMs (300ms): Swiper turns the page on a short swipe of any
    // length, but cancels a longer one that covers less than half the page.
    public async swipeFrom(
        element: Locator,
        direction: "left" | "right",
    ): Promise<void> {
        skipFingerDragInWebKit(this.page);
        const box = await element.boundingBox();
        if (!box) throw new Error("swipeFrom: the element is not showing");
        const stepX = direction === "left" ? -40 : 40;
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        const cdp = await this.page.context().newCDPSession(this.page);
        await cdp.send("Input.dispatchTouchEvent", {
            type: "touchStart",
            touchPoints: [{ x, y }],
        });
        for (let step = 1; step <= 6; step++) {
            await cdp.send("Input.dispatchTouchEvent", {
                type: "touchMove",
                touchPoints: [{ x: x + step * stepX, y }],
            });
        }
        await cdp.send("Input.dispatchTouchEvent", {
            type: "touchEnd",
            touchPoints: [],
        });
        await cdp.detach();
    }

    // The page chooser bar under the page (bloom-player-controls.tsx), and its
    // knob, whose aria-valuenow is the position of the page in the book. In a
    // right-to-left book the bar is inside a nested MUI ThemeProvider, which
    // gives its classes a numeric suffix ("MuiSlider-root-12").
    public pageSlider(): Locator {
        return this.page.locator(
            '#pageNumberControl [class*="MuiSlider-root"]',
        );
    }

    public pageSliderKnob(): Locator {
        return this.page.locator("#pageNumberControl [role=slider]");
    }

    // The label that the bar shows above its knob.
    public pageSliderLabel(): Locator {
        return this.page.locator("#pageNumberControl .MuiSlider-valueLabel");
    }
}
