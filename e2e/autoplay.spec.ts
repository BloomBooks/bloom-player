import { expect, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// Autoplay: the url settings that make the player turn its pages by itself
// (e2e/COVERAGE.md rows 7.2, 7.3 and 7.5). Bloom's Publish > Audio or Video
// opens the player with autoplay=yes to record a book, and with start-page
// and autoplay-count to record part of one; Bloom Reader leaves autoplay at
// its default, "motion", which turns the pages of a motion book only in a
// landscape window (motion.spec.ts).
//
// Each test notes, from the moment the page loads, when the active slide
// changes, when a narration recording ends, and which messages the player
// sends its host (here the page itself, since the player is not in an
// iframe), so that it can tell when a page turned and what came before it.

// two-language-talking-book is not a motion book. Page index 4 is its only
// content page, with one narrated sentence in each of its two languages; the
// back matter that follows has no narration.
const kTalkingBookUrl = "/testBooks/two-language-talking-book";
const kTalkingBookContentPage = 4;
// motion-talking-book is a motion book. Its page index 4 reads two sentences
// of 4.3 seconds each.
const kMotionBookUrl = "/testBooks/motion-talking-book/motion-talking-book.htm";
const kMotionPage = 4;
const kMotionPageText = "The dog is happy.";
// multibook-index has no narration anywhere, so on each of its pages autoplay
// waits defaultDuration seconds. Page index 4 is its first numbered page.
const kSilentBookUrl = "/testBooks/multibook-index/index.htm";
const kSilentBookFirstNumberedPage = 4;

interface Noted {
    // Each change of the active slide: its index, and the time (ms since the
    // page loaded) when Swiper made it active.
    turns: { index: number; t: number }[];
    // The time when each narration recording ended.
    narrationEnded: number[];
    // The messageType of every message the player sent its host.
    hostMessages: string[];
}

async function noteTurnsNarrationAndHostMessages(page: Page) {
    await page.addInitScript(() => {
        const w = window as any;
        const noted = { turns: [], narrationEnded: [], hostMessages: [] };
        w.__noted = noted;
        let lastIndex = -1;
        const activeIndex = () =>
            Array.from(document.querySelectorAll(".swiper-slide")).findIndex(
                (slide) => slide.classList.contains("swiper-slide-active"),
            );
        setInterval(() => {
            const index = activeIndex();
            if (index >= 0 && index !== lastIndex) {
                lastIndex = index;
                noted.turns.push({ index, t: performance.now() });
            }
        }, 20);
        // Media events do not bubble, but a capturing listener on the
        // document hears them.
        document.addEventListener(
            "ended",
            (e) => {
                const target = e.target as HTMLElement;
                if (target.id === "bloom-audio-player") {
                    noted.narrationEnded.push(performance.now());
                }
            },
            true,
        );
        window.addEventListener("message", (e) => {
            if (typeof e.data !== "string") return;
            try {
                const messageType = JSON.parse(e.data).messageType;
                if (messageType) noted.hostMessages.push(messageType);
            } catch {
                // not one of the player's messages
            }
        });
    });
}

const noted = (page: Page): Promise<Noted> =>
    page.evaluate(() => (window as any).__noted);

const activeIndex = async (page: Page) => {
    const turns = (await noted(page)).turns;
    return turns.length ? turns[turns.length - 1].index : -1;
};

// The time of the first change of the active slide to the given index.
const timeOfTurnTo = async (page: Page, index: number) =>
    (await noted(page)).turns.find((turn) => turn.index === index)?.t;

async function openWith(
    page: Page,
    bookUrl: string,
    params: Record<string, string>,
) {
    await noteTurnsNarrationAndHostMessages(page);
    const player = new PlayerPage(page);
    // gotoBook taps the big play button if the browser blocked autoplay.
    await player.gotoBook(bookUrl, params);
    return player;
}

test.describe("autoplay setting (row 7.2)", () => {
    test("autoplay=yes turns the page of a book that is not a motion book once its narration ends", async ({
        page,
    }) => {
        // A portrait window: with the default autoplay ("motion"), this book
        // would never turn its pages by itself.
        await page.setViewportSize({ width: 720, height: 1280 });
        await openWith(page, kTalkingBookUrl, {
            autoplay: "yes",
            "start-page": String(kTalkingBookContentPage),
            defaultDuration: "1",
        });
        expect(await activeIndex(page)).toBe(kTalkingBookContentPage);

        await expect
            .poll(() => activeIndex(page), {
                message: "the page turns by itself",
                timeout: 20_000,
            })
            .toBe(kTalkingBookContentPage + 1);
        // It turned after the narration of the page ended, and not before.
        const { narrationEnded } = await noted(page);
        const turnedAt = await timeOfTurnTo(page, kTalkingBookContentPage + 1);
        expect(narrationEnded.length).toBeGreaterThan(0);
        expect(turnedAt!).toBeGreaterThanOrEqual(narrationEnded[0]);

        // The back matter has no narration, so autoplay goes on to the end of
        // the book, and then tells the host that it has finished.
        await expect
            .poll(async () => (await noted(page)).hostMessages, {
                message: "the player reports the end of autoplay",
                timeout: 15_000,
            })
            .toContain("playbackComplete");
    });

    test("autoplay=no leaves a motion book in a landscape window on its page after the narration ends", async ({
        page,
    }) => {
        test.setTimeout(45_000);
        // In this window the default autoplay ("motion") turns the page when
        // the narration ends (motion.spec.ts).
        await page.setViewportSize({ width: 1280, height: 720 });
        const player = await openWith(page, kMotionBookUrl, {
            autoplay: "no",
            "start-page": String(kMotionPage),
        });
        await player.shouldSeePageText(kMotionPageText);

        // Both of the page's sentences are read.
        await expect
            .poll(async () => (await noted(page)).narrationEnded.length, {
                message: "the page's narration plays to its end",
                timeout: 20_000,
            })
            .toBeGreaterThanOrEqual(2);

        // Well past the point where the default setting turns the page
        // (pauseAfterNarration is 0, and the turn starts at once), the page
        // is still the same, and the player has not reported the end of
        // autoplay.
        await page.waitForTimeout(4000);
        expect(await activeIndex(page)).toBe(kMotionPage);
        await player.shouldSeePageText(kMotionPageText);
        expect((await noted(page)).hostMessages).not.toContain(
            "playbackComplete",
        );
    });
});

test.describe("a page without narration in autoplay (row 7.3)", () => {
    for (const seconds of [1, 3]) {
        test(`with defaultDuration=${seconds}, autoplay shows each page without narration for ${seconds} s before it turns it`, async ({
            page,
        }) => {
            await openWith(page, kSilentBookUrl, {
                autoplay: "yes",
                "start-page": String(kSilentBookFirstNumberedPage),
                defaultDuration: String(seconds),
            });
            const first = kSilentBookFirstNumberedPage + 1;
            const second = kSilentBookFirstNumberedPage + 2;
            await expect
                .poll(() => activeIndex(page), {
                    message: "autoplay turns two pages",
                    timeout: 4 * seconds * 1000 + 5000,
                })
                .toBeGreaterThanOrEqual(second);

            // The time between two turns is the time that the page between
            // them was shown: defaultDuration, and the length of the turn's
            // own transition, which is well under a second.
            const shown =
                ((await timeOfTurnTo(page, second))! -
                    (await timeOfTurnTo(page, first))!) /
                1000;
            expect(shown).toBeGreaterThanOrEqual(seconds - 0.1);
            expect(shown).toBeLessThan(seconds + 1);
        });
    }
});

test.describe("autoplay-count (row 7.5)", () => {
    test("autoplay-count with start-page plays that many pages, stops on the last of them, and tells the host", async ({
        page,
    }) => {
        await openWith(page, kSilentBookUrl, {
            autoplay: "yes",
            "start-page": String(kSilentBookFirstNumberedPage),
            "autoplay-count": "2",
            defaultDuration: "1",
        });
        const lastPage = kSilentBookFirstNumberedPage + 1;

        await expect
            .poll(async () => (await noted(page)).hostMessages, {
                message: "the player reports the end of autoplay",
                timeout: 10_000,
            })
            .toContain("playbackComplete");
        expect(await activeIndex(page)).toBe(lastPage);

        // The book has more pages, but autoplay turns no more of them: the
        // second page has been shown for three times defaultDuration.
        await page.waitForTimeout(3000);
        const { turns } = await noted(page);
        expect(turns.map((turn) => turn.index)).toEqual([
            kSilentBookFirstNumberedPage,
            lastPage,
        ]);
    });
});
