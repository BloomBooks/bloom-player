import { expect, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// Narration after a language change, driven the way Bloom's Publish > Audio or Video
// preview drives the player: a paused video preview of one page, with Play, Pause and
// Reset sent as control messages (BL-17227). A language change re-lays out the pages from
// new html, so the player must then read the sentences of the page as it is now shown,
// even when Play comes at once: finishUp(false) re-shows the page only 200 ms after the
// change, so each Play here is sent in the same browser task as the language choice.
// The last test checks the same for a reader outside a video preview, who chooses the
// language from the menu while the book plays on its own.

// Page index 4 is the book's only content page: one narrated English sentence and one
// narrated French sentence.
const kBookUrl = "/testBooks/two-language-talking-book";
const kContentPageIndex = "4";

// Notes the narration file of every play() and every message the player sends its host
// (here the page itself, since the player is not in an iframe).
async function noteNarrationAndHostMessages(page: Page) {
    await page.addInitScript(() => {
        const w = window as any;
        w.__narrationPlayed = [];
        w.__hostMessages = [];
        const realPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
            const file = this.src.split("/").pop()?.split("?")[0] ?? "";
            if (file.endsWith(".mp3")) w.__narrationPlayed.push(file);
            return realPlay.call(this);
        };
        window.addEventListener("message", (e) => {
            if (typeof e.data !== "string") return;
            try {
                const messageType = JSON.parse(e.data).messageType;
                if (messageType) w.__hostMessages.push(messageType);
            } catch {
                // not one of the player's messages
            }
        });
    });
}

async function expectNarrationOf(
    page: Page,
    played: string,
    notPlayed: string,
) {
    const files: string[] = await page.evaluate(
        () => (window as any).__narrationPlayed,
    );
    expect(files).toContain(played);
    expect(files).not.toContain(notPlayed);
}

const hostMessages = (page: Page): Promise<string[]> =>
    page.evaluate(() => (window as any).__hostMessages);

const forgetWhatWasNoted = (page: Page) =>
    page.evaluate(() => {
        (window as any).__narrationPlayed = [];
        (window as any).__hostMessages = [];
    });

// Sends a control message as Bloom's preview does (PublishAudioVideo.tsx).
const sendControl = (page: Page, message: object) =>
    page.evaluate(
        (m) =>
            window.postMessage(
                JSON.stringify({ ...m, messageType: "control" }),
                "*",
            ),
        message,
    );

// Chooses the language in the player's language menu and, in the same browser task,
// sends Play, then waits until the player reports that the preview has played to its end.
async function chooseLanguageAndPlayAtOnce(player: PlayerPage, name: string) {
    await player.languageMenuButton().click();
    const dialog = player.page.getByRole("dialog");
    await expect(dialog.locator("label", { hasText: name })).toBeVisible();
    await player.page.evaluate((languageName) => {
        const label = Array.from(
            document.querySelectorAll<HTMLElement>("[role=dialog] label"),
        ).find((l) => l.textContent?.includes(languageName));
        if (!label) throw new Error(`No language named ${languageName}`);
        label.click();
        // As sendControl does, but in this same task.
        window.postMessage(
            JSON.stringify({ play: true, messageType: "control" }),
            "*",
        );
    }, name);
    await expect(dialog).not.toBeVisible();
    await expect
        .poll(() => hostMessages(player.page), { timeout: 20_000 })
        .toContain("playbackComplete");
}

test("a video preview plays the narration of the language chosen last", async ({
    page,
}) => {
    await noteNarrationAndHostMessages(page);
    const player = new PlayerPage(page);
    await player.gotoBook(kBookUrl, {
        videoPreviewMode: "true",
        autoplay: "yes",
        paused: "true",
        skipActivities: "true",
        hideNavButtons: "true",
        "start-page": kContentPageIndex,
        "autoplay-count": "1",
    });
    await player.shouldSeePageText("This is the English sentence.");

    await chooseLanguageAndPlayAtOnce(player, "French");
    await player.shouldSeePageText("Voici la phrase en français.");
    await expectNarrationOf(page, "fr-sentence-1.mp3", "en-sentence-1.mp3");

    await sendControl(page, { pause: true });
    await sendControl(page, { reset: true });
    await forgetWhatWasNoted(page);
    await chooseLanguageAndPlayAtOnce(player, "English");
    await player.shouldSeePageText("This is the English sentence.");
    await expectNarrationOf(page, "en-sentence-1.mp3", "fr-sentence-1.mp3");
});

// Outside a video preview, the player reads the page aloud on its own when the book opens,
// and reads it again in the language that the reader chooses from the language menu.
async function chooseLanguage(player: PlayerPage, name: string) {
    await player.languageMenuButton().click();
    const dialog = player.page.getByRole("dialog");
    await dialog.locator("label", { hasText: name }).click();
    await expect(dialog).not.toBeVisible();
}

test("a reader who chooses another language hears that language's narration", async ({
    page,
}) => {
    await noteNarrationAndHostMessages(page);
    const player = new PlayerPage(page);
    await player.gotoBook(kBookUrl, { "start-page": kContentPageIndex });
    await player.shouldSeePageText("This is the English sentence.");
    await expect
        .poll(() => page.evaluate(() => (window as any).__narrationPlayed))
        .toContain("en-sentence-1.mp3");

    await forgetWhatWasNoted(page);
    await chooseLanguage(player, "French");
    await player.shouldSeePageText("Voici la phrase en français.");
    await expect
        .poll(() => page.evaluate(() => (window as any).__narrationPlayed), {
            timeout: 10_000,
        })
        .toContain("fr-sentence-1.mp3");
    await expect(
        player.activePage().locator("#fr-sentence-1.ui-audioCurrent"),
    ).toBeVisible();
    await expectNarrationOf(page, "fr-sentence-1.mp3", "en-sentence-1.mp3");

    await forgetWhatWasNoted(page);
    await chooseLanguage(player, "English");
    await player.shouldSeePageText("This is the English sentence.");
    await expect
        .poll(() => page.evaluate(() => (window as any).__narrationPlayed), {
            timeout: 10_000,
        })
        .toContain("en-sentence-1.mp3");
    await expectNarrationOf(page, "en-sentence-1.mp3", "fr-sentence-1.mp3");
});
