import { expect, Page, test } from "@playwright/test";
import {
    giveThePageManySentences,
    kManySentencesBookUrl,
    kManySentencesPageIndex,
    manySentenceId,
    manySentenceText,
    narrationEnds,
    narrationStarts,
    recordNarrationStartsAndHighlights,
} from "./manySentences";
import { PlayerPage } from "./playerPage";

// How a talking book reads its text aloud (e2e/COVERAGE.md rows 6.1, 6.5,
// 6.7 and 6.8): it reads the sentences in turn and highlights the one being
// read, highlights each segment of a box recorded as a whole at its recorded
// time, plays a page's first recording from its very start when the book
// opens, and scrolls the sentence being read into view in a box too small for
// its text. The narration plays in the player's one #bloom-audio-player
// (src/shared/narration.ts).

test("a talking book reads each sentence of a box in turn, highlighting only the one being read", async ({
    page,
}) => {
    await giveThePageManySentences(page, 4, 0.6);
    await page.addInitScript(recordNarrationStartsAndHighlights);
    const player = new PlayerPage(page);
    await player.gotoBook(kManySentencesBookUrl, {
        "start-page": kManySentencesPageIndex,
    });
    await player.shouldSeePageText(manySentenceText(4));

    const files = [1, 2, 3, 4].map((n) => `${manySentenceId(n)}.mp3`);
    await expect
        .poll(() => narrationEnds(page), { timeout: 15_000 })
        .toEqual(files);
    // Each recording started once, in order, and while it played, its own
    // sentence, and no other, had the highlight.
    expect(await narrationStarts(page)).toEqual(
        [1, 2, 3, 4].map((n) => ({
            file: `${manySentenceId(n)}.mp3`,
            highlighted: [manySentenceId(n)],
        })),
    );
    // When the page is done, no sentence keeps the highlight.
    await expect(player.activePage().locator(".ui-audioCurrent")).toHaveCount(
        0,
    );
});

// segmented-title-talking-book's cover title is one recording of the whole
// box, audio/title-box.mp3 (4.3 seconds), split into two segments,
// #title-seg-1 and #title-seg-2, whose recorded end times
// (data-audiorecordingendtimes) are 1 and 2 seconds.
test("a box recorded as a whole highlights each of its segments at its recorded time", async ({
    page,
}) => {
    await page.addInitScript(() => {
        const w = window as any;
        w.__segmentHighlights = [];
        new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                const element = mutation.target as Element;
                if (
                    element.id?.startsWith("title-seg-") &&
                    element.classList.contains("ui-audioCurrent") &&
                    !(mutation.oldValue ?? "").includes("ui-audioCurrent") &&
                    element.closest(".swiper-slide-active")
                ) {
                    const narration = document.getElementById(
                        "bloom-audio-player",
                    ) as HTMLAudioElement;
                    w.__segmentHighlights.push({
                        id: element.id,
                        // src, since currentSrc follows it only a task later.
                        file: narration.src.split("/").pop()!.split("?")[0],
                        time: narration.currentTime,
                        highlighted: Array.from(
                            document.querySelectorAll(
                                ".swiper-slide-active .ui-audioCurrent",
                            ),
                        ).map((e) => e.id),
                    });
                }
            }
        }).observe(document, {
            attributes: true,
            attributeFilter: ["class"],
            attributeOldValue: true,
            subtree: true,
        });
    });
    const player = new PlayerPage(page);
    await player.gotoBook("/testBooks/segmented-title-talking-book");

    // The first segment can take the highlight more than once before its
    // recording plays, as the player starts the page (and again after the
    // big Play button, where the browser blocks sound). Keep only the last
    // time that each segment took it before the other one did.
    const segmentHighlights = async () => {
        const all: { id: string }[] = await page.evaluate(
            () => (window as any).__segmentHighlights,
        );
        return all.filter((h, i) => all[i + 1]?.id !== h.id);
    };
    await expect
        .poll(async () => (await segmentHighlights()).map((h) => h.id), {
            timeout: 15_000,
        })
        .toEqual(["title-seg-1", "title-seg-2"]);
    const [first, second] = (await segmentHighlights()) as any[];
    expect(first.file).toBe("title-box.mp3");
    expect(first.time).toBeLessThan(0.5);
    expect(first.highlighted).toEqual(["title-seg-1"]);
    // The second segment takes the highlight when the recording reaches the
    // first one's end time, 1 second, and not long after.
    expect(second.file).toBe("title-box.mp3");
    expect(second.time).toBeGreaterThanOrEqual(0.95);
    expect(second.time).toBeLessThan(1.5);
    expect(second.highlighted).toEqual(["title-seg-2"]);
});

// Records, for each narration recording that plays, where it was when it
// started playing, whether it could be heard then, whether anything moved its
// position, and which stretches of it played (its `played` ranges) when it
// ended.
async function recordNarrationPlayback(page: Page) {
    await page.addInitScript(() => {
        const w = window as any;
        w.__playbacks = [];
        const current = () => w.__playbacks[w.__playbacks.length - 1];
        const isNarration = (e: Event) =>
            (e.target as HTMLElement).id === "bloom-audio-player";
        document.addEventListener(
            "playing",
            (e) => {
                if (!isNarration(e)) return;
                const media = e.target as HTMLMediaElement;
                const file = media.currentSrc.split("/").pop()!.split("?")[0];
                if (current()?.file === file && !current().ended) return;
                w.__playbacks.push({
                    file,
                    startedAt: media.currentTime,
                    audible: !media.muted && media.volume > 0,
                    seeked: false,
                    ended: false,
                    played: [],
                    duration: 0,
                });
            },
            true,
        );
        document.addEventListener(
            "seeking",
            (e) => {
                if (isNarration(e) && current()) current().seeked = true;
            },
            true,
        );
        document.addEventListener(
            "ended",
            (e) => {
                if (!isNarration(e) || !current()) return;
                const media = e.target as HTMLMediaElement;
                current().ended = true;
                current().duration = media.duration;
                for (let i = 0; i < media.played.length; i++) {
                    current().played.push([
                        media.played.start(i),
                        media.played.end(i),
                    ]);
                }
            },
            true,
        );
    });
}

const kOpeningPages: {
    where: string;
    bookUrl: string;
    params: Record<string, string>;
    file: string;
}[] = [
    {
        where: "on its cover",
        bookUrl: "/testBooks/segmented-title-talking-book",
        params: {},
        file: "title-box.mp3",
    },
    {
        where: "on an inner page",
        bookUrl: "/testBooks/two-language-talking-book",
        params: { "start-page": "4" },
        file: "en-sentence-1.mp3",
    },
];

// BL-15220 reported the first second of the first recording missing when a
// book opened. It turned out to come from the reporter's own computer, which
// clipped the start of sound in other programs too. What the player can get
// wrong is its own part: starting the recording late, moving it on, or
// playing it muted.
for (const opening of kOpeningPages) {
    test(`a talking book opened ${opening.where} plays its first recording from its very start`, async ({
        page,
    }) => {
        await recordNarrationPlayback(page);
        const player = new PlayerPage(page);
        // Where the browser blocks sound until the reader acts, gotoBook taps
        // the big Play button, as a reader would.
        await player.gotoBook(opening.bookUrl, opening.params);

        const firstPlayback = () =>
            page.evaluate(() => (window as any).__playbacks[0]);
        await expect
            .poll(async () => (await firstPlayback())?.ended, {
                timeout: 15_000,
            })
            .toBe(true);
        const playback = await firstPlayback();
        expect(playback.file).toBe(opening.file);
        expect(playback.startedAt).toBeLessThan(0.05);
        expect(playback.audible).toBe(true);
        expect(playback.seeked).toBe(false);
        // It played as one stretch from its start to its end.
        expect(playback.played).toHaveLength(1);
        expect(playback.played[0][0]).toBeLessThan(0.05);
        expect(playback.played[0][1]).toBeGreaterThan(playback.duration - 0.1);
    });
}

// Twelve sentences in letters 40 pixels high do not fit in the page's text
// box, which shows a part of its text and scrolls to show the rest.
test("the sentence being read scrolls into view in a text box too small for its text", async ({
    page,
}) => {
    const count = 12;
    await giveThePageManySentences(
        page,
        count,
        0.4,
        "font-size: 40px; line-height: 1.2;",
    );
    await page.addInitScript(recordNarrationStartsAndHighlights);
    const player = new PlayerPage(page);
    await player.gotoBook(kManySentencesBookUrl, {
        "start-page": kManySentencesPageIndex,
    });
    const box = player.activePage().locator(".bloom-editable[lang=en]");
    const lastSentence = box.locator(`#${manySentenceId(count)}`);

    // How much of an element shows inside the box, from 0 (none) to 1 (all of
    // it).
    const shownInBox = (sentenceId: string) =>
        box.evaluate((boxElement, id) => {
            const boxRect = boxElement.getBoundingClientRect();
            const rect = boxElement
                .querySelector(`#${id}`)!
                .getBoundingClientRect();
            const top = Math.max(rect.top, boxRect.top);
            const bottom = Math.min(rect.bottom, boxRect.bottom);
            return Math.max(0, bottom - top) / rect.height;
        }, sentenceId);

    // At first the box shows its start, and the last sentence is out of
    // sight below it.
    expect(await box.evaluate((b) => b.scrollHeight > b.clientHeight * 2)).toBe(
        true,
    );
    expect(await shownInBox(manySentenceId(1))).toBeGreaterThan(0.9);
    expect(await shownInBox(manySentenceId(count))).toBe(0);

    // When the narration reaches the last sentence, the box scrolls it into
    // view.
    await expect(lastSentence).toHaveClass(/ui-audioCurrent/, {
        timeout: 20_000,
    });
    await expect
        .poll(() => shownInBox(manySentenceId(count)), {
            message: "the last sentence shows in the box",
        })
        .toBeGreaterThan(0.9);
    expect(await box.evaluate((b) => b.scrollTop)).toBeGreaterThan(0);
    // Every sentence was read and highlighted on the way.
    expect((await narrationStarts(page)).map((s) => s.highlighted)).toEqual(
        Array.from({ length: count }, (_, i) => [manySentenceId(i + 1)]),
    );
});
