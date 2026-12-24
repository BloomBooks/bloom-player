import { expect, Page } from "@playwright/test";

// A route fixture for tests that need a text box with several recorded
// sentences, which no book in public/testBooks has. It rewrites the English
// box on two-language-talking-book's one content page (page index 4) to hold
// the given number of sentences, one per paragraph, ids "many-1", "many-2"
// and so on, and answers each sentence's recording, audio/many-<n>.mp3, with
// a WAV file of silence of the given length that it makes on the spot.
// Chromium plays a recording by what is in it, not by its file name.

export const kManySentencesBookUrl = "/testBooks/two-language-talking-book";
export const kManySentencesPageIndex = "4";

export function manySentenceId(n: number): string {
    return `many-${n}`;
}

export function manySentenceText(n: number): string {
    return `Sentence number ${n} of this page is here.`;
}

// A 16-bit mono WAV file of `seconds` of silence.
export function silentWav(seconds: number): Buffer {
    const sampleRate = 8000;
    const dataBytes = Math.round(seconds * sampleRate) * 2;
    const wav = Buffer.alloc(44 + dataBytes);
    wav.write("RIFF", 0, "ascii");
    wav.writeUInt32LE(36 + dataBytes, 4);
    wav.write("WAVE", 8, "ascii");
    wav.write("fmt ", 12, "ascii");
    wav.writeUInt32LE(16, 16); // size of the fmt chunk
    wav.writeUInt16LE(1, 20); // PCM
    wav.writeUInt16LE(1, 22); // mono
    wav.writeUInt32LE(sampleRate, 24);
    wav.writeUInt32LE(sampleRate * 2, 28); // bytes per second
    wav.writeUInt16LE(2, 32); // bytes per sample
    wav.writeUInt16LE(16, 34); // bits per sample
    wav.write("data", 36, "ascii");
    wav.writeUInt32LE(dataBytes, 40);
    return wav;
}

// Gives the content page's English box `count` recorded sentences, each
// `seconds` long. `boxStyle` replaces the box's style attribute, so that a
// test can make the text big enough to overflow the box.
export async function giveThePageManySentences(
    page: Page,
    count: number,
    seconds: number,
    boxStyle = "min-height: 24px;",
): Promise<void> {
    await page.route(
        "**/two-language-talking-book/two-language-talking-book.htm",
        async (route) => {
            const response = await route.fetch();
            const original = await response.text();
            const englishBox =
                /(<div class="bloom-editable normal-style bloom-content1[^>]*?)style="min-height: 24px;"([^>]*>)\s*<p><span id="en-sentence-1" class="audio-sentence">This is the English sentence.<\/span><\/p>/;
            expect(original).toMatch(englishBox);
            const paragraphs = Array.from(
                { length: count },
                (_, i) =>
                    `<p><span id="${manySentenceId(i + 1)}" class="audio-sentence">${manySentenceText(i + 1)}</span></p>`,
            ).join("");
            const html = original.replace(
                englishBox,
                (_, start, end) =>
                    `${start}style="${boxStyle}"${end}${paragraphs}`,
            );
            await route.fulfill({ response, body: html });
        },
    );
    const recording = silentWav(seconds);
    // The player adds a query string to each recording's url.
    await page.route(/\/audio\/many-\d+\.mp3(\?|$)/, (route) =>
        route.fulfill({ body: recording, contentType: "audio/wav" }),
    );
}

// Runs in the page before the player starts. Each time the narration player
// starts playing (its "playing" event), keeps in window.__narrationStarts the
// file that it plays and the ids of the sentences on the shown page that have
// the narration highlight, and when it ends, the file in
// window.__narrationEnds.
export function recordNarrationStartsAndHighlights() {
    const w = window as any;
    w.__narrationStarts = [];
    w.__narrationEnds = [];
    const fileOf = (media: HTMLMediaElement) =>
        media.currentSrc.split("/").pop()!.split("?")[0];
    document.addEventListener(
        "playing",
        (e) => {
            const media = e.target as HTMLMediaElement;
            if (media.id !== "bloom-audio-player") return;
            w.__narrationStarts.push({
                file: fileOf(media),
                highlighted: Array.from(
                    document.querySelectorAll(
                        ".swiper-slide-active .ui-audioCurrent",
                    ),
                ).map((element) => element.id),
            });
        },
        true,
    );
    document.addEventListener(
        "ended",
        (e) => {
            const media = e.target as HTMLMediaElement;
            if (media.id !== "bloom-audio-player") return;
            w.__narrationEnds.push(fileOf(media));
        },
        true,
    );
}

export interface NarrationStart {
    file: string;
    highlighted: string[];
}

export const narrationStarts = (page: Page): Promise<NarrationStart[]> =>
    page.evaluate(() => (window as any).__narrationStarts);

export const narrationEnds = (page: Page): Promise<string[]> =>
    page.evaluate(() => (window as any).__narrationEnds);
