import { expect, Locator, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// [Test Case ID 721] Pages Don't Slide While Scrolling: on a talking-book
// page whose text is too long for its box, bloom-player gives the box a
// NiceScroll scrollbar. Dragging that scrollbar's thumb with the mouse
// scrolls the text, and must not also swipe the page, although Swiper takes
// mouse drags as swipes (simulateTouch). bloom-player-core.tsx
// handlePointerMoveEvent and scrolling.ts listenForPointerDown keep Swiper
// from seeing a drag that starts on the thumb (BL-14079).
//
// The fixture is two-language-talking-book, whose "Just Text" content page
// has one narrated English sentence. The test serves that page with many
// more paragraphs after the narrated sentence, so that the English box overflows and gets the scrollbar.

const kBookUrl =
    "/testBooks/two-language-talking-book/two-language-talking-book.htm";
const kFirstSentence = "This is the English sentence.";
const kLastParagraph = "This is the last paragraph of the long page.";

async function serveLongPage(page: Page): Promise<void> {
    await page.route("**/two-language-talking-book.htm", async (route) => {
        const response = await route.fetch();
        let html = await response.text();
        const extraParagraphs: string[] = [];
        for (let i = 1; i <= 40; i++) {
            extraParagraphs.push(
                `<p>Paragraph ${i} of extra text that makes this page much too long for its text box.</p>`,
            );
        }
        extraParagraphs.push(`<p>${kLastParagraph}</p>`);
        const narrated = `<p><span id="en-sentence-1" class="audio-sentence">${kFirstSentence}</span></p>`;
        if (!html.includes(narrated)) {
            throw new Error(
                "test setup: the fixture's narrated English paragraph has changed",
            );
        }
        html = html.replace(narrated, narrated + extraParagraphs.join(""));
        await route.fulfill({ response, body: html });
    });
}

function contentPage(page: Page): Locator {
    return page.locator(".swiper-slide-active .bloom-page.numberedPage");
}

// The box that overflows: NiceScroll is attached to the English bloom-editable.
function englishBox(page: Page): Locator {
    return contentPage(page).locator(".bloom-editable[lang=en]");
}

function swiperWrapperTransform(page: Page): Promise<string> {
    return page.evaluate(
        () =>
            (document.querySelector(".swiper-wrapper") as HTMLElement).style
                .transform,
    );
}

async function anyAudioPlaying(page: Page): Promise<boolean> {
    return page.evaluate(() =>
        Array.from(document.querySelectorAll("audio")).some(
            (audio) => !audio.paused && audio.currentTime > 0,
        ),
    );
}

async function openLongTalkingPage(page: Page): Promise<PlayerPage> {
    // The narrated sentence is short; slow its audio down so that it is
    // still playing when the test pauses it.
    await page.addInitScript(() => {
        document.addEventListener(
            "play",
            (e) => {
                (e.target as HTMLMediaElement).playbackRate = 0.25;
            },
            true,
        );
    });
    await serveLongPage(page);
    const player = new PlayerPage(page);
    await player.gotoBook(kBookUrl, { initiallyShowAppBar: "true" });
    // Turn pages with Next until the content page shows, as a reader does.
    for (let i = 0; i < 4; i++) {
        if ((await contentPage(page).count()) > 0) break;
        await player.goToNextPage();
        await page.waitForTimeout(600);
    }
    await expect(contentPage(page)).toBeVisible();
    return player;
}

test("[Test Case ID 721] dragging a long page's scrollbar scrolls its text and does not slide the page", { tag: "@webkit" }, async ({
    page,
}) => {
    const player = await openLongTalkingPage(page);

    // The page shows and its narration starts.
    await expect(
        contentPage(page).getByText(kFirstSentence, { exact: true }),
    ).toBeVisible();
    await expect
        .poll(() => anyAudioPlaying(page), { timeout: 10_000 })
        .toBe(true);

    // Pause stops the narration.
    await expect(
        player.playPauseButton().getByRole("img", { name: "Pause" }),
    ).toBeVisible();
    await player.playPauseButton().click();
    await expect(
        player.playPauseButton().getByRole("img", { name: "Read Aloud" }),
    ).toBeVisible();
    await expect.poll(() => anyAudioPlaying(page)).toBe(false);
    await page.waitForTimeout(500);
    expect(
        await anyAudioPlaying(page),
        "the narration should stay stopped after Pause",
    ).toBe(false);

    // The scrollbar shows, wholly inside the page, at the right side of the
    // English box.
    const box = englishBox(page);
    await expect
        .poll(() => box.evaluate((e) => e.scrollHeight - e.clientHeight))
        .toBeGreaterThan(100);
    const thumb = page.locator(".nicescroll-cursors").filter({ visible: true });
    await expect(thumb).toHaveCount(1);
    const thumbBox = await thumb.boundingBox();
    const pageBox = await contentPage(page).boundingBox();
    const textBox = await box.boundingBox();
    if (!thumbBox || !pageBox || !textBox)
        throw new Error("the scrollbar, page or text box has no box");
    expect(thumbBox.width).toBeGreaterThan(2);
    expect(thumbBox.height).toBeGreaterThan(5);
    expect(thumbBox.x).toBeGreaterThanOrEqual(pageBox.x);
    expect(thumbBox.x + thumbBox.width).toBeLessThanOrEqual(
        pageBox.x + pageBox.width,
    );
    expect(thumbBox.y).toBeGreaterThanOrEqual(pageBox.y);
    expect(thumbBox.y + thumbBox.height).toBeLessThanOrEqual(
        pageBox.y + pageBox.height,
    );
    expect(
        thumbBox.x + thumbBox.width / 2,
        "the scrollbar should be at the right side of the text",
    ).toBeGreaterThan(textBox.x + textBox.width / 2);

    // Drag the thumb down, wandering left and right the way a hand does on a
    // mouse: Swiper would take the sideways part as a swipe.
    const restingTransform = await swiperWrapperTransform(page);
    const pageId = await contentPage(page).getAttribute("id");
    const startX = thumbBox.x + thumbBox.width / 2;
    const startY = thumbBox.y + thumbBox.height / 2;
    const travel = Math.min(textBox.height * 0.6, 200);
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    const transformsDuringDrag: string[] = [];
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
        const sideways = (i % 2 === 0 ? -1 : 1) * 60 - i * 8;
        await page.mouse.move(
            startX + sideways,
            startY + (travel * i) / steps,
            {
                steps: 3,
            },
        );
        transformsDuringDrag.push(await swiperWrapperTransform(page));
    }
    await page.mouse.up();

    expect(
        await box.evaluate((e) => e.scrollTop),
        "dragging the scrollbar should scroll the text",
    ).toBeGreaterThan(50);
    for (const transform of transformsDuringDrag) {
        expect(
            transform,
            "the page should not slide while the scrollbar is dragged",
        ).toBe(restingTransform);
    }
    // And no page turn follows when the mouse is let go.
    await page.waitForTimeout(800);
    expect(await swiperWrapperTransform(page)).toBe(restingTransform);
    await expect(contentPage(page)).toHaveAttribute("id", pageId!);

    // Scrolling to the end shows the rest of the text.
    await box.evaluate((e) => (e.scrollTop = e.scrollHeight));
    await expect(contentPage(page).getByText(kLastParagraph)).toBeInViewport();
});
