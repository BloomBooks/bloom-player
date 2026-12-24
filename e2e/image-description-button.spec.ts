import { expect, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// The control bar's "eye" button, which turns the reading of image
// descriptions off and on (image-description-toggle.spec.ts), shows only in a
// book whose image descriptions have recordings (e2e/COVERAGE.md row 6.12,
// bloom-player-core's doesBookHaveImageDescriptions). A book with no image
// descriptions, or whose descriptions were never recorded, has nothing for it
// to turn off.

// The eye button's icon. Its tooltip names what a click will do.
const eyeIcon = (page: Page) =>
    page.locator('svg[aria-label$="image descriptions"]');

async function openTalkingPage(page: Page, bookUrl: string, text: string) {
    const player = new PlayerPage(page);
    await player.gotoBook(bookUrl, {
        "start-page": "4",
        initiallyShowAppBar: "true",
    });
    await player.shouldSeePageText(text);
    // The control bar is showing, with the Play/Pause button beside where the
    // eye button would be.
    await expect(player.playPauseButton()).toBeVisible();
}

test("a book with recorded image descriptions shows the image-description button", async ({
    page,
}) => {
    await openTalkingPage(
        page,
        "/testBooks/image-description-talking-book",
        "The dog is happy.",
    );
    await expect(eyeIcon(page)).toBeVisible();
});

test("a talking book without image descriptions shows no image-description button", async ({
    page,
}) => {
    await openTalkingPage(
        page,
        "/testBooks/two-language-talking-book",
        "This is the English sentence.",
    );
    await expect(eyeIcon(page)).toHaveCount(0);
});

// A route gives opus-talking-book's "Just Text" page a picture whose image
// description has text but no recording.
test("a talking book whose image descriptions are not recorded shows no image-description button", async ({
    page,
}) => {
    await page.route(
        "**/opus-talking-book/opus-talking-book.htm",
        async (route) => {
            const response = await route.fetch();
            const original = await response.text();
            const textPageStart =
                /(id="c377a798-4397-427d-8d8b-79ed96a3119b"[\s\S]*?<div class="split-pane-component-inner">)/;
            expect(original).toMatch(textPageStart);
            const html = original.replace(
                textPageStart,
                (start) =>
                    start +
                    '<div class="bloom-imageContainer"><img src="placeHolder.png" alt=""></img><div class="bloom-translationGroup bloom-imageDescription bloom-trailingElement" data-default-languages="auto"><div class="bloom-editable ImageDescriptionEdit-style bloom-content1 bloom-visibility-code-on" lang="en"><p>A lamp shines in the dark.</p></div></div></div>',
            );
            await route.fulfill({ response, body: html });
        },
    );
    await openTalkingPage(
        page,
        "/testBooks/opus-talking-book",
        "And finally, a talking page with no video.",
    );
    // The route gave the page its unrecorded image description.
    await expect(
        page.locator(".swiper-slide-active .bloom-imageDescription"),
    ).toHaveCount(1);
    await expect(eyeIcon(page)).toHaveCount(0);
});
