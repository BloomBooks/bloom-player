// What the scripts that make the game test books share (BL-17598, BL-17599). Each of those scripts
// says which Bloom it takes its templates from and what the author puts on each page; this module
// fills the pages in from that Bloom's templates as an author does in the Game tool, records the
// sounds, and has that Bloom bring the book up to date.
//
// Windows only: it runs Bloom, and it records the sounds with Windows' speech synthesizer and
// ffmpeg (which must be on the PATH).
//
// How it makes a book:
// 1. It takes each game page from the template books of that Bloom (Games.html, and Activity.html
//    for the older choice and quiz pages), as the Add Page dialog does, and fills it in as an author
//    does in the Game tool: pictures, words, sounds, which draggable item each target is for, and
//    the page's settings and marks.
// 2. It runs that Bloom's own "hydrate" command on the book, which brings it up to date as Bloom
//    does when it opens a book: front and back matter (Device), the page size (Device16x9Landscape),
//    the language of each text, and the stylesheets.
// Bloom's BloomPUB publishing (its createArtifacts command) is not run: it leaves out the game
// pages of a book whose collection has no Pro subscription.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
);

// The pictures the games use: plain shapes, so that a book needs no artwork from elsewhere. Each is
// named for what it shows, and the tests find pictures by these names.
const shapes = {
    circle: '<circle cx="50" cy="50" r="44" fill="#d32f2f"/>',
    square: '<rect x="8" y="8" width="84" height="84" fill="#1976d2"/>',
    triangle: '<polygon points="50,6 94,92 6,92" fill="#388e3c"/>',
    star: '<polygon points="50,4 61,38 96,38 68,59 79,94 50,73 21,94 32,59 4,38 39,38" fill="#f57c00"/>',
};
const background =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 672 378"><rect width="672" height="378" fill="#fdf6e3"/></svg>';

/**
 * Finds the Bloom program and its browser folder. `bloomFolder` is the folder of an installed Bloom
 * (with Bloom*.exe and browser\ in it), or the root of a BloomDesktop checkout that has been built
 * (output\Debug\AnyCPU\Bloom.exe and output\browser).
 */
function findBloom(bloomFolder) {
    const isExe = (name) =>
        /^Bloom[A-Za-z]*\.exe$/.test(name) &&
        !/PdfMaker|FreezeDoctor/.test(name);
    const installed = fs.existsSync(path.join(bloomFolder, "browser"))
        ? fs.readdirSync(bloomFolder).find(isExe)
        : undefined;
    if (installed) {
        return {
            exe: path.join(bloomFolder, installed),
            browser: path.join(bloomFolder, "browser"),
        };
    }
    const built = path.join(bloomFolder, "output", "Debug", "AnyCPU");
    const browser = path.join(bloomFolder, "output", "browser");
    if (
        fs.existsSync(path.join(built, "Bloom.exe")) &&
        fs.existsSync(browser)
    ) {
        return { exe: path.join(built, "Bloom.exe"), browser };
    }
    throw new Error(
        `No Bloom in ${bloomFolder}: give an installed Bloom's folder, or a built BloomDesktop checkout`,
    );
}

// Runs in the browser, on a template book's document: finds the template page, fills it in, and
// returns its html. Everything it does to the page is something the Game tool or the author does.
// It is passed to the browser as source, so it uses nothing from outside itself.
function buildPage(spec) {
    // The Games template has a landscape and a portrait version of most pages; the book is landscape.
    const templatePage = (label) => {
        const candidates = Array.from(
            document.querySelectorAll(".bloom-page"),
        ).filter(
            (p) =>
                p.querySelector(":scope > .pageLabel")?.textContent.trim() ===
                label,
        );
        const found =
            candidates.find(
                (p) =>
                    p.getAttribute("data-initial-page-orientation") ===
                    "landscape",
            ) ?? candidates[0];
        if (!found) throw new Error(`No template page "${label}"`);
        return found;
    };
    const page = templatePage(spec.label).cloneNode(true);
    page.id = spec.id;

    // Puts English text into a translation group, as typing in it does: Bloom keeps the "z"
    // prototype and adds a box for each language that has text.
    const setText = (group, text) => {
        const prototype = group.querySelector(
            ':scope > .bloom-editable[lang="z"]',
        );
        let box = group.querySelector(':scope > .bloom-editable[lang="en"]');
        if (!box) {
            box = prototype.cloneNode(false);
            box.setAttribute("lang", "en");
            group.appendChild(box);
        }
        box.innerHTML = "";
        const paragraph = document.createElement("p");
        paragraph.textContent = text;
        box.appendChild(paragraph);
    };
    const groupIn = (element) =>
        element.classList.contains("bloom-translationGroup")
            ? element
            : element.querySelector(".bloom-translationGroup");
    const setPicture = (container, shape) => {
        const img = container.querySelector("img");
        img.setAttribute("src", `${shape}.svg`);
        img.setAttribute("alt", shape);
        img.removeAttribute("style");
    };
    const canvas = page.querySelector(".bloom-canvas");
    // The older choice and quiz pages have no canvas.
    const elements = () =>
        canvas
            ? Array.from(
                  canvas.querySelectorAll(":scope > .bloom-canvas-element"),
              )
            : [];
    const draggables = () =>
        Array.from(page.querySelectorAll("[data-draggable-id]"));
    const targets = () => Array.from(page.querySelectorAll("[data-target-of]"));
    const backgroundElement = elements().find((e) =>
        e.classList.contains("bloom-backgroundImage"),
    );
    // The feedback pictures and boxes that show only in the Correct or Wrong state.
    const isFeedback = (e) =>
        e.classList.contains("drag-item-correct") ||
        e.classList.contains("drag-item-wrong");
    // The choices of a Multiple Choice page.
    const choices = () =>
        elements().filter((e) => e.classList.contains("game-choice"));
    // Canvas elements that are neither draggable, nor a choice, nor the background, nor feedback,
    // in page order.
    const plainElements = () =>
        elements().filter(
            (e) =>
                e !== backgroundElement &&
                !isFeedback(e) &&
                !e.classList.contains("game-choice") &&
                !e.hasAttribute("data-draggable-id") &&
                !e.classList.contains("bloom-passive-element"),
        );
    const header = elements().find((e) =>
        e.classList.contains("bloom-passive-element"),
    );
    const textElements = () =>
        plainElements().filter((e) =>
            e.querySelector(".bloom-translationGroup"),
        );
    if (backgroundElement) setPicture(backgroundElement, "background");
    if (header && spec.header) setText(groupIn(header), spec.header);

    // Bloom shuffles which draggable each target is for when an author first edits a page with
    // draggables-need-shuffling (randomlyAssignTargetsIfNeeded in GameTool.tsx). The book fixes
    // the result, so that the tests know the answers.
    page.classList.remove("draggables-need-shuffling");

    // Some template pages have no theme. The Game tool's ThemeChooser gives such a page the theme of
    // the last game page the author was on, and shows Blue On White, Bloom's default, until then.
    // Without a theme, the colors of the page's buttons and targets are undefined.
    const hasTheme = Array.from(page.classList).some((c) =>
        c.startsWith("game-theme-"),
    );
    if (!hasTheme) page.classList.add("game-theme-blue-on-white");

    const linkTargets = (order) => {
        const ds = draggables();
        const ts = targets();
        order.forEach((targetIndex, draggableIndex) =>
            ts[targetIndex].setAttribute(
                "data-target-of",
                ds[draggableIndex].getAttribute("data-draggable-id"),
            ),
        );
    };

    // The elements that an author adds to the empty Custom Game page with the Game tool's palette,
    // copied from the Drag Images to Targets page, which has one of each kind.
    // Each adds the element to the end of the canvas and returns it.
    const palette = () => {
        const source = templatePage("Drag Images to Targets");
        const add = (selector, left, top, width, height) => {
            const element = source.querySelector(selector).cloneNode(true);
            if (left !== undefined) {
                element.style.left = `${left}px`;
                element.style.top = `${top}px`;
            }
            if (width !== undefined) element.style.width = `${width}px`;
            if (height !== undefined) element.style.height = `${height}px`;
            canvas.appendChild(element);
            return element;
        };
        return {
            header: (text) => {
                const header = add(".bloom-passive-element");
                setText(groupIn(header), text);
                return header;
            },
            // A picture made draggable as the piece `id`, or not draggable when `id` is undefined.
            picture: (id, shape, left, top, width, height) => {
                const picture = add(
                    "[data-draggable-id]",
                    left,
                    top,
                    width,
                    height,
                );
                if (id) picture.setAttribute("data-draggable-id", id);
                else picture.removeAttribute("data-draggable-id");
                setPicture(picture, shape);
                return picture;
            },
            target: (pieceId, left, top, width, height) => {
                const target = add(
                    "[data-target-of]",
                    left,
                    top,
                    width,
                    height,
                );
                target.setAttribute("data-target-of", pieceId);
                return target;
            },
        };
    };

    switch (spec.fill ?? spec.label) {
        case "Drag Images to Targets":
        case "Drag Images to Shadows": {
            draggables().forEach((d, i) => setPicture(d, spec.pictures[i]));
            linkTargets(spec.targetOrder);
            break;
        }
        case "Match Word with Image": {
            setPicture(
                plainElements().find((e) => e.querySelector("img")),
                spec.answer,
            );
            draggables().forEach((d, i) => setText(groupIn(d), spec.words[i]));
            const answer = draggables()[spec.words.indexOf(spec.answer)];
            targets()[0].setAttribute(
                "data-target-of",
                answer.getAttribute("data-draggable-id"),
            );
            break;
        }
        case "Drag Images to Words": {
            textElements().forEach((e, i) =>
                setText(groupIn(e), spec.words[i]),
            );
            draggables().forEach((d, i) => setPicture(d, spec.pictures[i]));
            // The target above each word is for the picture of that word; the target shows that
            // picture as its shadow (the bloom-targetWrapper the template already has).
            targets().forEach((t, i) => {
                const d = draggables()[spec.pictures.indexOf(spec.words[i])];
                t.setAttribute(
                    "data-target-of",
                    d.getAttribute("data-draggable-id"),
                );
                const wrapped = t.querySelector(".bloom-targetWrapper");
                if (wrapped) setPicture(wrapped, spec.words[i]);
            });
            break;
        }
        case "Drag Sound to Word":
        case "Drag Sounds to Words": {
            const words = spec.words;
            textElements().forEach((e, i) => setText(groupIn(e), words[i]));
            draggables().forEach((d, i) =>
                d.setAttribute("data-sound", `${spec.sounds[i]}.mp3`),
            );
            targets().forEach((t, i) => {
                const d = draggables()[spec.sounds.indexOf(words[i])];
                t.setAttribute(
                    "data-target-of",
                    d.getAttribute("data-draggable-id"),
                );
            });
            break;
        }
        case "Order Words": {
            setText(
                groupIn(page.querySelector(".drag-item-order-sentence")),
                spec.sentence,
            );
            break;
        }
        case "Custom Game": {
            // What an author does with the Game tool's palette on the empty Custom Game page: adds
            // a header and two pictures, and makes one picture draggable with a target ("Draggable"
            // in its menu) and the other draggable with no target, so that it is a distractor.
            const add = palette();
            add.header(spec.header);
            add.picture("cstm1ans", spec.answer, 140, 110);
            add.picture("cstm2dis", spec.distractor, 260, 110);
            add.target("cstm1ans", 450, 200);
            break;
        }
        case "Target that counts": {
            // On the empty Custom Game page, with the Game tool's palette and its mark controls: a
            // picture made draggable with a target, then "Add another piece for this target" until
            // there are enough of them (makeAnotherPieceForSameTarget in GameTool.tsx: copies with
            // the same draggable id), the target made to hold any number, to count its pieces, and
            // to take only its own; then a distractor, and a picture that stays where it is dropped.
            // The marks are those that gameMarks.ts writes.
            const add = palette();
            add.header(spec.header);
            spec.pieces.forEach((left) =>
                add.picture("cntball", spec.piece, left, 90),
            );
            const target = add.target("cntball", 360, 170, 230, 120);
            target.setAttribute("data-target-holds", "any");
            target.setAttribute("data-target-count", String(spec.count));
            target.setAttribute("data-target-accepts", "cntball");
            add.picture("cntdist", spec.distractor, 60, 200);
            add.picture(
                "cntfree",
                spec.staysWhereDropped,
                180,
                200,
            ).setAttribute("data-drop-anywhere", "");
            break;
        }
        case "Scripted game": {
            // A page whose play comes from a script, made as the make-bloom-game skill of Bloom's
            // games-2027 branch makes one: the Custom Game page with the script's name
            // (data-game-script), its table of tasks (data-game-tasks), and pictures that say what
            // they are for with data-game-role. The script drags its own pieces, so nothing on the
            // page is draggable.
            page.setAttribute("data-game-script", spec.script);
            page.setAttribute("data-game-tasks", JSON.stringify(spec.tasks));
            const add = palette();
            add.header(spec.header).setAttribute(
                "data-game-role",
                "instruction",
            );
            spec.roles.forEach(({ role, picture, left, top, width, height }) =>
                add
                    .picture(undefined, picture, left, top, width, height)
                    .setAttribute("data-game-role", role),
            );
            break;
        }
        case "Multiple Choice": {
            // The Multiple Choice pages of the Game tool, and the Choose Word from Image and Choose
            // Image from Word pages made from them: the author fills the question and each choice,
            // marks the right ones (game-choice-correct, which multipleChoiceAuthoring.ts sets), and
            // may let the reader choose several (data-choice-mode).
            if (spec.picture) {
                setPicture(
                    plainElements().find((e) => e.querySelector("img")),
                    spec.picture,
                );
            }
            if (spec.word) {
                setText(groupIn(textElements()[0]), spec.word);
            }
            choices().forEach((choice, i) => {
                const answer = spec.choices[i];
                if (choice.querySelector("img")) setPicture(choice, answer);
                else setText(groupIn(choice), answer);
                choice.classList.toggle(
                    "game-choice-correct",
                    spec.correct.includes(answer),
                );
            });
            if (spec.choiceMode) {
                page.setAttribute("data-choice-mode", spec.choiceMode);
            }
            break;
        }
        case "Choose Word from Image": {
            setPicture(page.querySelector(".imageThenChoices"), spec.correct);
            const buttons = Array.from(page.querySelectorAll(".player-button"));
            [spec.correct, ...spec.wrong].forEach((word, i) =>
                setText(groupIn(buttons[i]), word),
            );
            break;
        }
        case "Choose Image from Word": {
            setText(page.querySelector(".word-to-match"), spec.correct);
            const buttons = Array.from(page.querySelectorAll(".player-button"));
            [spec.correct, ...spec.wrong].forEach((shape, i) =>
                setPicture(buttons[i], shape),
            );
            break;
        }
        case "Comprehension Quiz": {
            setText(page.querySelector(".QuizQuestion-style"), spec.question);
            const choices = Array.from(
                page.querySelectorAll(".checkbox-and-textbox-choice"),
            );
            spec.answers.forEach((answer, i) => {
                setText(groupIn(choices[i]), answer);
                // Checking an answer's box in the editor marks it correct.
                if (answer === spec.correct)
                    choices[i].classList.add("correct-answer");
            });
            break;
        }
        default:
            throw new Error(`No builder for "${spec.fill ?? spec.label}"`);
    }

    // The settings that the Game tool's Advanced controls write: a JSON object of those that differ
    // from their defaults (setGamePageSetting in gamePageSettingsWriter.ts).
    if (spec.settings) {
        page.setAttribute("data-game-settings", JSON.stringify(spec.settings));
    }
    return page.outerHTML;
}

// Records a spoken word as an mp3, as an author records or chooses one for a sound draggable.
function recordWord(word, mp3Path) {
    const wav = path.join(os.tmpdir(), `bloom-games-${word}.wav`);
    execFileSync("powershell", [
        "-NoProfile",
        "-Command",
        `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${wav}'); $s.Speak('${word}'); $s.Dispose()`,
    ]);
    execFileSync("ffmpeg", [
        "-y",
        "-loglevel",
        "error",
        "-i",
        wav,
        "-ac",
        "1",
        "-b:a",
        "48k",
        mp3Path,
    ]);
    fs.rmSync(wav);
}

/**
 * Makes public/testBooks/<bookName> from the pages, with the Bloom in `bloomFolder` (see findBloom).
 * Each page names the template book it comes from ("Games" or "Activity"), the label of its
 * template page, and what the author puts on it (see buildPage). `extraShapes` adds pictures to
 * `shapes`, and `extraFiles` copies files into the book folder: { "<name in the book>": "<path>" }.
 */
export async function makeGamesBook({
    bookName,
    bloomFolder,
    pages,
    extraShapes = {},
    extraFiles = {},
}) {
    const bloom = findBloom(bloomFolder);
    const templates = path.join(bloom.browser, "templates", "template books");
    const outputFolder = path.join(repoRoot, "public", "testBooks", bookName);
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-games-book-"));
    const bookFolder = path.join(work, bookName);
    fs.mkdirSync(path.join(bookFolder, "audio"), { recursive: true });

    const templateNames = [...new Set(pages.map((p) => p.template))];
    const browser = await chromium.launch();
    const builtPages = new Map();
    for (const templateName of templateNames) {
        const page = await browser.newPage();
        await page.setContent(
            fs.readFileSync(
                path.join(templates, templateName, `${templateName}.html`),
                "utf8",
            ),
            { waitUntil: "domcontentloaded" },
        );
        for (const spec of pages.filter((p) => p.template === templateName)) {
            builtPages.set(spec, await page.evaluate(buildPage, spec));
        }
        await page.close();
    }
    await browser.close();

    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<title>${bookName}</title>
${templateNames.map((name) => `<link rel="stylesheet" href="${name}.css" type="text/css" />`).join("\n")}
</head>
<body>
<div id="bloomDataDiv">
<div data-book="bookTitle" lang="en"><p>${bookName}</p></div>
<div data-book="contentLanguage1" lang="*">en</div>
</div>
${pages.map((spec) => builtPages.get(spec)).join("\n")}
</body>
</html>
`;
    fs.writeFileSync(path.join(bookFolder, `${bookName}.htm`), html);

    // The files the template pages use, which Bloom copies into a book with the page.
    for (const templateName of templateNames) {
        const folder = path.join(templates, templateName);
        for (const name of fs.readdirSync(folder)) {
            if (/\.(css|svg|gif)$/.test(name)) {
                fs.copyFileSync(
                    path.join(folder, name),
                    path.join(bookFolder, name),
                );
            }
        }
    }
    const allShapes = { ...shapes, ...extraShapes };
    for (const [name, shape] of Object.entries(allShapes)) {
        fs.writeFileSync(
            path.join(bookFolder, `${name}.svg`),
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${shape}</svg>`,
        );
    }
    fs.writeFileSync(path.join(bookFolder, "background.svg"), background);
    for (const [name, source] of Object.entries(extraFiles)) {
        fs.copyFileSync(source, path.join(bookFolder, name));
    }
    for (const word of Object.keys(shapes)) {
        recordWord(word, path.join(bookFolder, "audio", `${word}.mp3`));
    }
    // The Game tool's default right and wrong sounds, which every game page names.
    for (const name of [
        "correct_tada-fanfare-a_pixabay.webm",
        "wrong_twoDownElectronic2_pixabay.webm",
    ]) {
        fs.copyFileSync(
            path.join(bloom.browser, "sounds", name),
            path.join(bookFolder, "audio", name),
        );
    }

    execFileSync(
        bloom.exe,
        [
            "hydrate",
            "--bookpath",
            bookFolder,
            "--vernacularisocode",
            "en",
            "--xmatter",
            "Device",
            "--sizeandorientation",
            "Device16x9Landscape",
        ],
        { stdio: ["ignore", "ignore", "inherit"] },
    );

    fs.rmSync(outputFolder, { recursive: true, force: true });
    fs.cpSync(bookFolder, outputFolder, {
        recursive: true,
        filter: (src) => !/\.bak$/.test(src),
    });
    fs.rmSync(work, { recursive: true, force: true });
    console.log(`Made ${outputFolder}`);
}
