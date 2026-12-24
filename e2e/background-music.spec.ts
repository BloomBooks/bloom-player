import { expect, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// Background music (e2e/COVERAGE.md rows 10.1, 10.2 and 10.3).
//
// In motion-talking-book, page index 4 has no music. Page index 5, "The ball
// is red.", starts the book's music (data-backgroundaudio="music.mp3", a
// 20-second tone) and has one narrated sentence, ball-text.mp3. Page index 6,
// the inside back cover, has no data-backgroundaudio, so the music goes on
// there; it has no narration. Page index 7, the outside back cover, is set to
// no music (data-backgroundaudio="none"). src/music.ts works out which pages
// play which music once, as the book loads (processAllMusicForBook), so a page
// plays its music however the reader reached it.
//
// The book turns its pages by itself when a page's narration ends, but only
// in a landscape window (shouldAutoPlay in bloom-player-core.tsx). The tests
// that turn the pages by hand use a portrait window, so that the page that
// they look at stays put.

const kBookUrl = "/testBooks/motion-talking-book/motion-talking-book.htm";
const kPortrait = { width: 720, height: 1280 };

interface MusicState {
    // The file that the music player holds, without the player's ?nocache
    // query, and how far into it the player is.
    file: string;
    time: number;
    playing: boolean;
}

// What the player's #music-player (src/music.ts) is doing now. Before any
// page has had music, there is no such element.
function readMusic(page: Page): Promise<MusicState> {
    return page.evaluate(() => {
        const music = document.getElementById(
            "music-player",
        ) as HTMLAudioElement | null;
        return {
            file: (music?.getAttribute("src") ?? "")
                .split("/")
                .pop()!
                .split("?")[0],
            time: music?.currentTime ?? 0,
            playing: !!music && !music.paused && music.currentTime > 0,
        };
    });
}

async function musicShouldPlay(page: Page, message: string) {
    await expect
        .poll(async () => (await readMusic(page)).playing, {
            message,
            intervals: [100],
            timeout: 10_000,
        })
        .toBe(true);
}

// The music is silent, and stays silent for a while: a page that has no music
// must not start any a moment later.
async function musicShouldStaySilent(page: Page, message: string) {
    await expect
        .poll(async () => (await readMusic(page)).playing, {
            message,
            timeout: 2000,
        })
        .toBe(false);
    const stoppedAt = (await readMusic(page)).time;
    await page.waitForTimeout(1000);
    const later = await readMusic(page);
    expect(later.playing, message).toBe(false);
    expect(later.time, message).toBeCloseTo(stoppedAt, 2);
}

// Lets the music play on until it is past the given time, so that a later
// check can tell music that went on from music that started over.
async function musicShouldPassTime(page: Page, seconds: number) {
    await expect
        .poll(async () => (await readMusic(page)).time, {
            message: `the music plays on past ${seconds} s`,
            intervals: [100],
            timeout: 10_000,
        })
        .toBeGreaterThan(seconds);
}

async function shouldBeOnPage(player: PlayerPage, xmatterClass: string) {
    await expect(player.activePage()).toHaveClass(
        new RegExp(`\\b${xmatterClass}\\b`),
    );
}

interface AudioEvent {
    id: string;
    type: string;
    file: string;
    time: number;
    duration: number;
}

// Records every load, play, pause and end of the player's audio elements, in
// order. Media events do not bubble, but a capturing listener on the document
// hears them. A "loadstart" on #music-player means that the player gave it a
// file again, which starts the music over.
async function recordAudioEvents(page: Page) {
    await page.addInitScript(() => {
        const events: AudioEvent[] = [];
        (window as unknown as { audioEvents: AudioEvent[] }).audioEvents =
            events;
        for (const type of ["loadstart", "playing", "pause", "ended"]) {
            document.addEventListener(
                type,
                (e) => {
                    const media = e.target as HTMLAudioElement;
                    if (media.tagName !== "AUDIO") return;
                    events.push({
                        id: media.id,
                        type,
                        file: (media.currentSrc ?? "")
                            .split("/")
                            .pop()!
                            .split("?")[0],
                        time: media.currentTime,
                        duration: media.duration,
                    });
                },
                true,
            );
        }
    });
}

function readAudioEvents(page: Page, id: string): Promise<AudioEvent[]> {
    return page.evaluate(
        (id) =>
            (
                window as unknown as { audioEvents: AudioEvent[] }
            ).audioEvents.filter((e) => e.id === id),
        id,
    );
}

// The music went on from where it was: since it started, the player has
// given #music-player its file only once. Swiper marks the new page active
// as its slide begins, and the player handles the page when the slide ends,
// so this waits for the slide to be over before it looks.
async function musicShouldNotHaveStartedOver(page: Page) {
    await page.waitForTimeout(1000);
    const loads = (await readAudioEvents(page, "music-player")).filter(
        (e) => e.type === "loadstart",
    );
    expect(
        loads.map((e) => e.file),
        "the music was loaded only once",
    ).toEqual(["music.mp3"]);
}

test.describe("background music across pages", () => {
    test.use({ viewport: kPortrait });
    test.beforeEach(async ({ page }) => {
        await recordAudioEvents(page);
    });

    test("turning forward, the music starts on the page that sets it, goes on across the next page, and stops at a page set to no music", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kBookUrl, { "start-page": "4" });
        await musicShouldStaySilent(
            page,
            "the page before the music is silent",
        );

        await player.goToNextPage();
        await player.shouldSeePageText("The ball is red.");
        await musicShouldPlay(page, "the page that sets the music plays it");
        expect((await readMusic(page)).file).toBe("music.mp3");
        await musicShouldPassTime(page, 1.5);
        const onStartPage = await readMusic(page);

        // The inside back cover goes on with the same music, from where it
        // was, rather than starting it over.
        await player.goToNextPage();
        await shouldBeOnPage(player, "insideBackCover");
        await musicShouldNotHaveStartedOver(page);
        await musicShouldPlay(page, "the music goes on on the next page");
        const onNextPage = await readMusic(page);
        expect(onNextPage.file).toBe("music.mp3");
        expect(onNextPage.time).toBeGreaterThan(onStartPage.time);

        await player.goToNextPage();
        await shouldBeOnPage(player, "outsideBackCover");
        await musicShouldStaySilent(
            page,
            "the page set to no music stops the music",
        );
    });

    test("turning backward, the music plays on the pages that have it and stops before the page that sets it", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kBookUrl, { "start-page": "7" });
        await shouldBeOnPage(player, "outsideBackCover");
        await musicShouldStaySilent(page, "the page set to no music is silent");

        // The inside back cover has the music of the page before it, even
        // when the reader comes to it from the end of the book.
        await player.goToPreviousPage();
        await shouldBeOnPage(player, "insideBackCover");
        await musicShouldPlay(
            page,
            "the page that goes on with the music plays it",
        );
        expect((await readMusic(page)).file).toBe("music.mp3");
        await musicShouldPassTime(page, 1.5);
        const onLaterPage = await readMusic(page);

        await player.goToPreviousPage();
        await player.shouldSeePageText("The ball is red.");
        await musicShouldNotHaveStartedOver(page);
        await musicShouldPlay(page, "the page that sets the music plays it");
        const onStartPage = await readMusic(page);
        expect(onStartPage.file).toBe("music.mp3");
        expect(onStartPage.time).toBeGreaterThan(onLaterPage.time);

        await player.goToPreviousPage();
        await musicShouldStaySilent(
            page,
            "the page before the music is silent",
        );
    });

    test("a page that goes on with the music plays it when the book opens there", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kBookUrl, { "start-page": "6" });
        await shouldBeOnPage(player, "insideBackCover");
        await musicShouldPlay(
            page,
            "the page plays the music of the page that set it, which the reader never saw",
        );
        expect((await readMusic(page)).file).toBe("music.mp3");
    });

    // BL-10006: in a book whose page had music and no narration, Pause did not
    // stop the music. BL-9967: Pause stops the music, and Play resumes it
    // where it stopped.
    test("on a page with music and no narration, Pause stops the music and Play resumes it, also after a page turn while paused", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kBookUrl, { "start-page": "6" });
        await shouldBeOnPage(player, "insideBackCover");
        await musicShouldPlay(page, "the music is playing");
        await musicShouldPassTime(page, 1);

        const pauseIcon = player
            .playPauseButton()
            .getByRole("img", { name: "Pause" });
        await expect(pauseIcon).toBeVisible();
        await player.playPauseButton().click();
        await expect(pauseIcon).not.toBeVisible();
        await musicShouldStaySilent(page, "Pause stops the music");
        const atPause = await readMusic(page);

        await player.playPauseButton().click();
        await expect(pauseIcon).toBeVisible();
        await musicShouldPlay(page, "Play resumes the music");
        expect((await readMusic(page)).time).toBeGreaterThanOrEqual(
            atPause.time - 0.05,
        );
        await musicShouldPassTime(page, atPause.time + 0.5);

        // Paused again, the reader turns back to the page that set the music:
        // neither the music nor that page's narration plays until Play, and
        // then the music goes on from where it stopped.
        await player.playPauseButton().click();
        await expect(pauseIcon).not.toBeVisible();
        await musicShouldStaySilent(page, "Pause stops the music again");
        const atSecondPause = await readMusic(page);
        await player.goToPreviousPage();
        await player.shouldSeePageText("The ball is red.");
        await musicShouldStaySilent(
            page,
            "turning the page while paused does not start the music",
        );
        expect(
            await page.evaluate(() => {
                const narration = document.getElementById(
                    "bloom-audio-player",
                ) as HTMLAudioElement | null;
                return !!narration && !narration.paused;
            }),
        ).toBe(false);

        await player.playPauseButton().click();
        await expect(pauseIcon).toBeVisible();
        await musicShouldPlay(page, "Play resumes the music on the new page");
        await musicShouldNotHaveStartedOver(page);
        const resumed = await readMusic(page);
        expect(resumed.file).toBe("music.mp3");
        expect(resumed.time).toBeGreaterThanOrEqual(atSecondPause.time - 0.05);
    });
});

// BL-17319 (in Bloom's Motion tool) cut off the end of a page's last recording
// when music played with the narration. In the player, the page's narration
// must play once from its start to its end alongside the music, and the music
// goes on when the book turns to the next page by itself.
test("music plays alongside a page's narration, which plays to its end before the book turns the page", async ({
    page,
}) => {
    // A landscape window, so that the book turns the page by itself when the
    // narration ends.
    await page.setViewportSize({ width: 1280, height: 720 });
    await recordAudioEvents(page);

    const player = new PlayerPage(page);
    await player.gotoBook(kBookUrl, { "start-page": "5" });
    await player.shouldSeePageText("The ball is red.");
    await musicShouldPlay(page, "the music is playing");

    await shouldBeOnPage(player, "insideBackCover");
    await musicShouldNotHaveStartedOver(page);
    await musicShouldPlay(page, "the music goes on on the next page");

    // The narration started once, from its start, and ended at its end
    // without a pause before it.
    const narration = await readAudioEvents(page, "bloom-audio-player");
    const starts = narration.filter((e) => e.type === "playing");
    expect(starts.map((e) => e.file)).toEqual(["ball-text.mp3"]);
    expect(starts[0].time).toBeLessThan(0.3);
    const ends = narration.filter((e) => e.type === "ended");
    expect(ends.map((e) => e.file)).toEqual(["ball-text.mp3"]);
    expect(ends[0].time).toBeCloseTo(ends[0].duration, 1);
    expect(
        narration.filter(
            (e) => e.type === "pause" && e.time < e.duration - 0.05,
        ),
    ).toEqual([]);

    // The music played the whole time: it never paused, and it did not end
    // and start over, since its 20 seconds outlast the narration.
    const music = await readAudioEvents(page, "music-player");
    expect(music.filter((e) => e.type === "playing").length).toBe(1);
    expect(
        music.filter((e) => e.type === "pause" || e.type === "ended"),
    ).toEqual([]);
});
