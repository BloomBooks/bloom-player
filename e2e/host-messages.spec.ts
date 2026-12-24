import { expect, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// Messages between the player and the page or app that hosts it
// (e2e/COVERAGE.md rows 7.7, 7.8, 14.2 and 14.3).
//
// The host sends the player "control" messages as JSON text: Bloom's
// Publish > Audio or Video preview posts `pause`, `play` and `reset`
// (PublishAudioVideo.tsx), Bloom Reader sends `pause` and `resume` when the
// app goes to the background and comes back (ReaderActivity.java), and a
// book's activities post `navigate-to-next-page` and
// `navigate-to-previous-page` (src/activities/ActivityContext.ts).
//
// The player sends its own messages to a native host's injected object when
// there is one: Bloom Reader's `ParentProxy`, or an iOS app's
// `webkit.messageHandlers.receiveMessage`. Otherwise it posts them to
// window.parent, which is the page itself here, since the player is not in
// an iframe.

// two-language-talking-book: page index 2 is the title page, and page index 4
// is the book's only content page, with one narrated sentence in each of its
// two languages.
const kTalkingBookUrl = "/testBooks/two-language-talking-book";
const kContentPageIndex = "4";
// multibook-index has no narration, so nothing turns its pages but the reader
// and the host.
const kSilentBookUrl = "/testBooks/multibook-index/index.htm";

// Posts a control message as JSON text, the way every host does.
const sendControl = (page: Page, message: object) =>
    page.evaluate(
        (m) =>
            window.postMessage(
                JSON.stringify({ ...m, messageType: "control" }),
                "*",
            ),
        message,
    );

// The icon that the Play/Pause button shows: "Pause" while the book plays,
// and "Read Aloud" while it is paused, in a book with narration
// (bloom-player-controls.tsx).
const pauseIcon = (player: PlayerPage) =>
    player.playPauseButton().getByRole("img", { name: "Pause" });
const playIcon = (player: PlayerPage) =>
    player.playPauseButton().getByRole("img", { name: "Read Aloud" });

// Whether the player's narration element is playing now.
const narrationIsPlaying = (page: Page) =>
    page.evaluate(() => {
        const audio = document.getElementById(
            "bloom-audio-player",
        ) as HTMLAudioElement | null;
        return !!audio && !audio.paused;
    });

const shouldShowPage = (player: PlayerPage, pageClass: string) =>
    expect(player.activePage()).toHaveClass(new RegExp(`\\b${pageClass}\\b`));

test.describe("control messages from the host", () => {
    test("pause stops the book, and resume plays it again", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kTalkingBookUrl, {
            "start-page": kContentPageIndex,
        });
        await expect(pauseIcon(player)).toBeVisible();

        await sendControl(page, { pause: true });
        await expect(playIcon(player)).toBeVisible();
        await expect.poll(() => narrationIsPlaying(page)).toBe(false);

        await sendControl(page, { resume: true });
        await expect(pauseIcon(player)).toBeVisible();
    });

    test("resume leaves a book paused that the reader paused, and play plays it", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kTalkingBookUrl, {
            "start-page": kContentPageIndex,
        });
        await expect(pauseIcon(player)).toBeVisible();

        // The reader pauses the book; then the host pauses it as well (Bloom
        // Reader going to the background) and resumes (coming back).
        await player.playPauseButton().click();
        await expect(playIcon(player)).toBeVisible();
        await sendControl(page, { pause: true });
        await sendControl(page, { resume: true });
        // Messages are handled in the order sent, so once a later play has
        // taken effect, the resume before it has been handled too. Check
        // first that the resume left the book paused.
        await page.waitForTimeout(500);
        await expect(playIcon(player)).toBeVisible();
        await expect.poll(() => narrationIsPlaying(page)).toBe(false);

        // Play, unlike resume, plays the book whoever paused it.
        await sendControl(page, { play: true });
        await expect(pauseIcon(player)).toBeVisible();
    });

    for (const { startPage, startPageClass } of [
        { startPage: undefined, startPageClass: "outsideFrontCover" },
        { startPage: "2", startPageClass: "titlePage" },
    ]) {
        test(`reset goes back to the start page (start-page=${startPage ?? "none"})`, async ({
            page,
        }) => {
            const player = new PlayerPage(page);
            await player.gotoBook(
                kSilentBookUrl,
                startPage ? { "start-page": startPage } : {},
            );
            await shouldShowPage(player, startPageClass);
            await player.goToNextPage();
            await player.goToNextPage();
            await expect(player.activePage()).not.toHaveClass(
                new RegExp(`\\b${startPageClass}\\b`),
            );

            await sendControl(page, { reset: true });
            await shouldShowPage(player, startPageClass);
        });
    }

    test("navigate-to-next-page and navigate-to-previous-page turn the page", async ({
        page,
    }) => {
        const player = new PlayerPage(page);
        await player.gotoBook(kSilentBookUrl);
        await shouldShowPage(player, "outsideFrontCover");

        await sendControl(page, { controlAction: "navigate-to-next-page" });
        await shouldShowPage(player, "insideFrontCover");
        await sendControl(page, { controlAction: "navigate-to-next-page" });
        await shouldShowPage(player, "titlePage");

        await sendControl(page, {
            controlAction: "navigate-to-previous-page",
        });
        await shouldShowPage(player, "insideFrontCover");
    });

    // Bloom Reader hands its messages in by running this script in its
    // WebView (ReaderActivity.postMessageToPlayer), with the JSON text of the
    // message. The Vite build stopped defining window.BloomPlayer, so the
    // script throws and the player never pauses (BL-17635).
    test("a native host's window.BloomPlayer.receiveMessage reaches the player", async ({
        page,
    }) => {
        test.fail(true, "BL-17635: window.BloomPlayer is undefined");
        const player = new PlayerPage(page);
        await player.gotoBook(kTalkingBookUrl, {
            "start-page": kContentPageIndex,
        });
        await expect(pauseIcon(player)).toBeVisible();

        await page.evaluate(
            'window.BloomPlayer.receiveMessage("{\\"messageType\\":\\"control\\", \\"pause\\":true}")',
        );
        await expect(playIcon(player)).toBeVisible();
    });
});

// What the player sent, by way of each channel: the native host's object,
// and postMessage (heard by the page itself, since the player is not in an
// iframe).
interface SentMessages {
    toNativeHost: string[];
    posted: string[];
}

const sentMessages = (page: Page): Promise<SentMessages> =>
    page.evaluate(() => (window as any).__sent);

const messageTypes = (messages: string[]) =>
    messages.map((m) => JSON.parse(m).messageType as string);

// Installs the native host's object before the player loads, as the host's
// WebView does, and notes every message that the player posts.
const nativeHosts = {
    // Bloom Reader and Reading App Builder's Android apps.
    android: () => {
        const sent = { toNativeHost: [] as string[], posted: [] as string[] };
        (window as any).__sent = sent;
        (window as any).ParentProxy = {
            receiveMessage: (message: string) =>
                sent.toNativeHost.push(message),
        };
        window.addEventListener("message", (e) => {
            if (typeof e.data === "string" && e.data.includes("messageType"))
                sent.posted.push(e.data);
        });
    },
    // Reading App Builder's iOS apps. The player calls postMessage without
    // `this`, so the stub must not need it.
    ios: () => {
        const sent = { toNativeHost: [] as string[], posted: [] as string[] };
        (window as any).__sent = sent;
        (window as any).webkit = {
            messageHandlers: {
                receiveMessage: {
                    postMessage: (message: string) =>
                        sent.toNativeHost.push(message),
                },
            },
        };
        window.addEventListener("message", (e) => {
            if (typeof e.data === "string" && e.data.includes("messageType"))
                sent.posted.push(e.data);
        });
    },
};

test.describe("messages to a native host", { tag: "@webkit" }, () => {
    for (const [host, install] of Object.entries(nativeHosts)) {
        test(`inside an ${host} app, the player's messages go to the app and are not posted`, async ({
            page,
        }) => {
            await page.addInitScript(install);
            const player = new PlayerPage(page);
            await player.gotoBook(kSilentBookUrl, { showBackButton: "true" });

            // On load the player asks the app to show its navigation bar and
            // reports the book's properties.
            await expect
                .poll(async () =>
                    messageTypes((await sentMessages(page)).toNativeHost),
                )
                .toEqual(
                    expect.arrayContaining([
                        "showNavBar",
                        "reportBookProperties",
                    ]),
                );
            // With no history in the player, its back button hands the back
            // action to the host.
            await player.backButton().click();
            await expect
                .poll(async () =>
                    messageTypes((await sentMessages(page)).toNativeHost),
                )
                .toContain("backButtonClicked");

            expect((await sentMessages(page)).posted).toEqual([]);
        });
    }

    // An iOS app may inject webkit.messageHandlers without a receiveMessage
    // handler (BL-10216); then the player posts its messages instead.
    test("inside an iOS app with no receiveMessage handler, the player posts its messages", async ({
        page,
    }) => {
        await page.addInitScript(() => {
            const sent = {
                toNativeHost: [] as string[],
                posted: [] as string[],
            };
            (window as any).__sent = sent;
            (window as any).webkit = { messageHandlers: {} };
            window.addEventListener("message", (e) => {
                if (
                    typeof e.data === "string" &&
                    e.data.includes("messageType")
                )
                    sent.posted.push(e.data);
            });
        });
        const player = new PlayerPage(page);
        await player.gotoBook(kSilentBookUrl);

        await expect
            .poll(async () => messageTypes((await sentMessages(page)).posted))
            .toEqual(expect.arrayContaining(["reportBookProperties"]));
    });
});
