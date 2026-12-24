import { expect, Page, test } from "@playwright/test";
import { existsSync } from "node:fs";
import path from "node:path";
import { clearSounds, expectSoundPlayed, openGamePage } from "./games/games";
import { PlayerPage } from "./playerPage";

// A book's files may have any name that its author gave them, so pictures, fonts and sounds whose
// names hold spaces, "#", "%" or parentheses must load (BL-7779, BL-8652, BL-12989, BL-8207). A
// "#" put into a url as is starts a fragment, and a "%" starts an escape, so the browser would ask
// for the wrong file.
//
// No test book has files with such names, so each test gives one of a book's files an odd name
// as the book is served: it renames the file where the book names it, written as Bloom writes it,
// and answers the request for the odd name with the real file. The test then checks that the
// player asked for exactly that name and that the file loaded.

const kOdd = "#1 (100%)";

// Bloom URL-encodes a file name where the book uses it as a url (img src, background-image, the
// music's data-backgroundaudio), as encodeURIComponent does; it leaves parentheses as they are.
function encoded(fileName: string): string {
    return encodeURIComponent(fileName);
}

// The request's path, decoded once, as a server finds the file; or "" if it is not valid.
function decodedPath(url: URL): string {
    try {
        return decodeURIComponent(url.pathname);
    } catch {
        return "";
    }
}

// Answers each request whose decoded path ends with `oddPath` with the real file `realFile`
// (relative to the repository), and returns the list of the paths that it answered.
async function serveOddName(
    page: Page,
    oddPath: string,
    realFile: string,
): Promise<string[]> {
    const answered: string[] = [];
    await page.route(
        (url) => decodedPath(url).endsWith(oddPath),
        async (route) => {
            answered.push(decodedPath(new URL(route.request().url())));
            await route.fulfill({ path: path.resolve(realFile) });
        },
    );
    return answered;
}

// Rewrites the book's htm as it is served. `replacements` are [the book's text, its
// replacement] pairs; each text must be in the book.
async function rewriteBook(
    page: Page,
    htmFile: RegExp,
    replacements: [string, string][],
): Promise<void> {
    await page.route(htmFile, async (route) => {
        const response = await route.fetch();
        let html = await response.text();
        for (const [from, to] of replacements) {
            if (!html.includes(from)) {
                throw new Error(`test setup: the book no longer has ${from}`);
            }
            html = html.split(from).join(to);
        }
        await route.fulfill({ response, body: html });
    });
}

const kMotionBook = "/testBooks/motion-talking-book/motion-talking-book.htm";
const kMotionBookFolder = "public/testBooks/motion-talking-book";
// The book's htm, and not the player's page, whose query names the book with its "/" encoded.
const kMotionBookHtm = /\/motion-talking-book\/motion-talking-book\.htm/;

test("a book in a folder whose name holds spaces, #, % and parentheses opens with its pictures", async ({
    page,
}) => {
    // The host gives the player the book's url with its path encoded (BL-8652).
    const folder = `Odd ${kOdd} folder`;
    const answered: string[] = [];
    await page.route(
        (url) => decodedPath(url).startsWith(`/testBooks/${folder}/`),
        async (route) => {
            const requested = decodedPath(new URL(route.request().url()));
            answered.push(requested);
            const file = path.resolve(
                kMotionBookFolder,
                requested.substring(`/testBooks/${folder}/`.length),
            );
            // The player also asks for files that a book may lack, such as .distribution.
            if (existsSync(file)) await route.fulfill({ path: file });
            else await route.fulfill({ status: 404, body: "" });
        },
    );
    const player = new PlayerPage(page);
    // Page index 3 is the credits page, whose picture is the book's license.
    await player.gotoBook(
        `/testBooks/${encoded(folder)}/motion-talking-book.htm`,
        { "start-page": "3" },
    );
    await expectPictureLoaded(page, "img.licenseImage");
    expect(answered).toContain(`/testBooks/${folder}/motion-talking-book.htm`);
    expect(answered).toContain(`/testBooks/${folder}/license.png`);
});

test("a picture whose file name holds spaces, #, % and parentheses shows", async ({
    page,
}) => {
    const picture = `license ${kOdd}.png`;
    await rewriteBook(page, kMotionBookHtm, [
        ['src="license.png"', `src="${encoded(picture)}"`],
    ]);
    const answered = await serveOddName(
        page,
        `/motion-talking-book/${picture}`,
        `${kMotionBookFolder}/license.png`,
    );
    const player = new PlayerPage(page);
    await player.gotoBook(kMotionBook, { "start-page": "3" });
    await expectPictureLoaded(page, "img.licenseImage");
    expect(answered.length).toBeGreaterThan(0);
});

test("a background picture whose file name holds spaces, #, % and parentheses shows", async ({
    page,
}) => {
    // Testing Away Again's cover picture is a background-image in a style attribute, as Bloom
    // made pictures before canvas elements; a ")" in its name once ended the url early (BL-8207).
    const picture = `Gorge ${kOdd}.jpg`;
    await rewriteBook(page, /Testing%20Away%20Again\/index\.htm/, [
        [
            "background-image:url('SteveAndMaladGorge-1600x1200.jpg')",
            `background-image:url('${encoded(picture)}')`,
        ],
    ]);
    const answered = await serveOddName(
        page,
        `/Testing Away Again/${picture}`,
        "public/testBooks/Testing Away Again/SteveAndMaladGorge-1600x1200.jpg",
    );
    const player = new PlayerPage(page);
    await player.gotoBook("/testBooks/Testing Away Again/index.htm");
    const coverPicture = player
        .activePage()
        .locator(".bloom-imageContainer[data-book='coverImage']");
    // The player loads the picture lazily, and only then puts it in the element's style.
    await expect
        .poll(() =>
            coverPicture.evaluate((e) => getComputedStyle(e).backgroundImage),
        )
        .toContain(encoded(picture));
    await expect(coverPicture).toHaveClass(/swiper-lazy-loaded/);
    expect(answered.length).toBeGreaterThan(0);
});

test("a font whose file name holds spaces and parentheses loads", async ({
    page,
}) => {
    // Bloom writes fonts.css with the font files' names as they are, one @font-face to a line,
    // and the player rewrites each url to point into the book's folder (BL-7779). Font files
    // are named by their makers, so a "#" or "%" in one is not expected.
    const regular = "Odd Font (Regular) 1.ttf";
    const bold = "Odd Font (Bold) 1.ttf";
    const fontsCss =
        `@font-face {font-family:'Odd Font'; font-weight:normal; font-style:normal; src:url('${regular}') format('truetype');}\n` +
        `@font-face {font-family:'Odd Font'; font-weight:bold; font-style:normal; src:url('${bold}') format('truetype');}\n`;
    await rewriteBook(page, kMotionBookHtm, [
        [
            "<head>",
            '<head><link rel="stylesheet" href="fonts.css" type="text/css" />' +
                '<style type="text/css">.bloom-page .bloom-editable { font-family: "Odd Font"; }</style>',
        ],
    ]);
    await page.route(/motion-talking-book\/fonts\.css/, (route) =>
        route.fulfill({ contentType: "text/css", body: fontsCss }),
    );
    // Any real font file will do: the test checks that it loads, not how it looks.
    const answeredRegular = await serveOddName(
        page,
        `/motion-talking-book/${regular}`,
        "src/fonts/slick.ttf",
    );
    const answeredBold = await serveOddName(
        page,
        `/motion-talking-book/${bold}`,
        "src/fonts/slick.ttf",
    );
    const player = new PlayerPage(page);
    await player.gotoBook(kMotionBook, { "start-page": "4" });

    const faceStatus = (weight: string) =>
        page.evaluate(async (weight) => {
            await document.fonts.load(`${weight} 16px "Odd Font"`);
            const face = Array.from(document.fonts).find(
                (f) =>
                    f.family.replace(/["']/g, "") === "Odd Font" &&
                    f.weight === weight,
            );
            return face?.status ?? "no such face";
        }, weight);
    await expect.poll(() => faceStatus("normal")).toBe("loaded");
    await expect.poll(() => faceStatus("bold")).toBe("loaded");
    expect(answeredRegular.length).toBeGreaterThan(0);
    expect(answeredBold.length).toBeGreaterThan(0);
});

test("background music whose file name holds spaces, #, % and parentheses plays", async ({
    page,
}) => {
    // motion-talking-book's page index 5 starts the book's music, audio/music.mp3.
    const music = `music ${kOdd}.mp3`;
    await rewriteBook(page, kMotionBookHtm, [
        [
            'data-backgroundaudio="music.mp3"',
            `data-backgroundaudio="${encoded(music)}"`,
        ],
    ]);
    const answered = await serveOddName(
        page,
        `/motion-talking-book/audio/${music}`,
        `${kMotionBookFolder}/audio/music.mp3`,
    );
    const player = new PlayerPage(page);
    await player.gotoBook(kMotionBook, { "start-page": "5" });
    await player.shouldSeePageText("The ball is red.");
    await expect
        .poll(
            () =>
                page.evaluate(() => {
                    const music = document.getElementById(
                        "music-player",
                    ) as HTMLAudioElement | null;
                    return !!music && !music.paused && music.currentTime > 0;
                }),
            { message: "the music is playing" },
        )
        .toBe(true);
    expect(answered.length).toBeGreaterThan(0);
});

test("a game's sound whose file name holds spaces, #, % and parentheses plays", async ({
    page,
}) => {
    // Bloom stores a game item's sound as the plain file name (BL-16669). On the Drag Sound to
    // Word page of Bloom 6.6 Games, the circle item's sound is audio/circle.mp3.
    const sound = `circle ${kOdd}.mp3`;
    const gamesFolder = "public/testBooks/Bloom 6.6 Games";
    await rewriteBook(page, /Bloom%206\.6%20Games\.htm/, [
        ['data-sound="circle.mp3"', `data-sound="${sound}"`],
    ]);
    const answered = await serveOddName(
        page,
        `/Bloom 6.6 Games/audio/${sound}`,
        `${gamesFolder}/audio/circle.mp3`,
    );
    await openGamePage(
        page,
        "/testBooks/Bloom 6.6 Games/Bloom 6.6 Games.htm",
        "6b1e8f0a-0005-4c1e-9a6e-000000000005",
    );
    await clearSounds(page);
    await page
        .locator(`.swiper-slide-active [data-sound="${sound}"]`)
        .first()
        .click();
    await expectSoundPlayed(page, /^circle #1 \(100%\)\.mp3$/);
    await expect.poll(() => answered.length).toBeGreaterThan(0);
});

async function expectPictureLoaded(page: Page, selector: string) {
    const picture = page
        .locator(`.swiper-slide-active .bloom-page ${selector}`)
        .first();
    await expect(picture).toBeVisible();
    await expect
        .poll(() =>
            picture.evaluate(
                (img: HTMLImageElement) => img.complete && img.naturalWidth,
            ),
        )
        .toBeGreaterThan(0);
}
