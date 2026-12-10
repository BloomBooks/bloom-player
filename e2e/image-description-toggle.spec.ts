import { expect, Locator, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// Test Case 576, "Toggle Descriptions In BR": the "eye" button beside the
// play button turns the reading of image descriptions off (and on again).
// The button and what it does are Bloom Player's own (controlBar.tsx,
// bloom-player-core's shouldReadImageDescriptions, narration.ts
// setIncludeImageDescriptions), so Bloom Reader shows the same thing.
//
// The fixture is opus-talking-book. A route gives its "Just Text" page a
// picture whose image description is one recorded sentence, placed before
// the page's own recorded sentence, and serves that sentence's recording
// from the book's one real .opus file. The player shows the eye button only
// for a book whose image descriptions have recordings, and narration reads
// the page's sentences in document order, so with descriptions on it reads
// the description first.

const kBookUrl = "/testBooks/opus-talking-book";
// 0-based: cover, inside front cover, title page, credits, then "Just Text".
const kTextPageIndex = "4";
const kTextSentenceId = "i8cfdc51a-ef47-479e-b166-2b82c8b623de";
const kDescriptionSentenceId = "tc576-description-sentence";

const kImageWithDescription = `<div class="bloom-imageContainer"><img src="placeHolder.png" alt=""></img><div class="bloom-translationGroup bloom-imageDescription bloom-trailingElement" data-default-languages="auto"><div class="bloom-editable ImageDescriptionEdit-style bloom-content1 bloom-visibility-code-on" data-audiorecordingmode="Sentence" lang="en"><p><span id="${kDescriptionSentenceId}" class="audio-sentence" data-audio-src="${kDescriptionSentenceId}.opus" data-duration="4.350453">A lamp shines in the dark.</span></p></div></div></div>`;

async function giveTheTextPageARecordedImageDescription(page: Page) {
    await page.route(
        "**/opus-talking-book/opus-talking-book.htm",
        async (route) => {
            const response = await route.fetch();
            const original = await response.text();
            // The "Just Text" page's text box sits in the first
            // split-pane-component-inner after the page's id.
            const textPageStart =
                /(id="c377a798-4397-427d-8d8b-79ed96a3119b"[\s\S]*?<div class="split-pane-component-inner">)/;
            expect(original).toMatch(textPageStart);
            const html = original.replace(
                textPageStart,
                (start) => start + kImageWithDescription,
            );
            await route.fulfill({ response, body: html });
        },
    );
    await page.route(`**/audio/${kDescriptionSentenceId}.opus`, async (route) =>
        route.fulfill({
            response: await route.fetch({
                url: route
                    .request()
                    .url()
                    .replace(kDescriptionSentenceId, kTextSentenceId),
            }),
        }),
    );
}

// Runs in the page before the player starts. Keeps in window.__readSentences
// the id of each sentence on the shown page that gets the narration
// highlight, in order, each time it gets it.
function recordHighlightedSentences() {
    const read: string[] = [];
    (window as any).__readSentences = read;
    new MutationObserver((mutations) => {
        for (const mutation of mutations) {
            const element = mutation.target as Element;
            if (
                element.id &&
                element.classList.contains("audio-sentence") &&
                element.classList.contains("ui-audioCurrent") &&
                !(mutation.oldValue ?? "").includes("ui-audioCurrent") &&
                element.closest(".swiper-slide-active")
            ) {
                read.push(element.id);
            }
        }
    }).observe(document, {
        attributes: true,
        attributeFilter: ["class"],
        attributeOldValue: true,
        subtree: true,
    });
}

// The sentences read since the list was last emptied, each once, in the order
// that they were first highlighted. (A restarted page can highlight its first
// sentence more than once as narration starts again.)
const readSentences = (page: Page) =>
    page.evaluate(() => [
        ...new Set((window as any).__readSentences as string[]),
    ]);

const forgetReadSentences = (page: Page) =>
    page.evaluate(() => {
        ((window as any).__readSentences as string[]).length = 0;
    });

async function shouldReadTheTextSentence(page: Page) {
    await expect
        .poll(() => readSentences(page), { timeout: 20_000 })
        .toContain(kTextSentenceId);
}

// The eye button's icon. Its tooltip names what a click will do.
function eyeIcon(page: Page): Locator {
    return page.locator('svg[aria-label$="image descriptions"]');
}

async function openTheTextPage(page: Page) {
    await giveTheTextPageARecordedImageDescription(page);
    await page.addInitScript(recordHighlightedSentences);
    const player = new PlayerPage(page);
    await player.gotoBook(kBookUrl, {
        "start-page": kTextPageIndex,
        initiallyShowAppBar: "true",
    });
    await player.shouldSeePageText(
        "And finally, a talking page with no video.",
    );
    // The route gave the page its image description.
    await expect(
        player.activePage().locator(`#${kDescriptionSentenceId}`),
    ).toHaveCount(1);
}

test("[Test Case ID 576] with image descriptions on, the player reads a picture's description and then the page's text", async ({
    page,
}) => {
    await openTheTextPage(page);

    await expect(eyeIcon(page)).toBeVisible();
    await expect(eyeIcon(page).locator("title")).toHaveText(
        "Ignore Image Descriptions",
    );
    await expect(eyeIcon(page)).toHaveAttribute("opacity", "1");

    await shouldReadTheTextSentence(page);
    expect(await readSentences(page)).toEqual([
        kDescriptionSentenceId,
        kTextSentenceId,
    ]);
});

test("[Test Case ID 576] the eye button turns off reading image descriptions, and turns it on again", async ({
    page,
}) => {
    await openTheTextPage(page);
    await expect
        .poll(() => readSentences(page), { timeout: 20_000 })
        .toContain(kDescriptionSentenceId);

    // Turn image descriptions off: the player starts the page's narration
    // again, without the description.
    await forgetReadSentences(page);
    await eyeIcon(page).click();
    await expect(eyeIcon(page).locator("title")).toHaveText(
        "Read Image Descriptions",
    );
    await expect(eyeIcon(page)).toHaveAttribute("opacity", "0.38");
    await shouldReadTheTextSentence(page);
    expect(await readSentences(page)).toEqual([kTextSentenceId]);

    // Turn them on again: the description is read before the text once more.
    await forgetReadSentences(page);
    await eyeIcon(page).click();
    await expect(eyeIcon(page).locator("title")).toHaveText(
        "Ignore Image Descriptions",
    );
    await expect(eyeIcon(page)).toHaveAttribute("opacity", "1");
    await shouldReadTheTextSentence(page);
    expect(await readSentences(page)).toEqual([
        kDescriptionSentenceId,
        kTextSentenceId,
    ]);
});
