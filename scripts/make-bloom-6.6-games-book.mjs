// Makes public/testBooks/Bloom 6.6 Games, the book that e2e/games/bloom-6.6-games.spec.ts plays:
// one page of every kind of game that Bloom 6.6 can make, filled in the way an author would fill
// it in with the Game tool. It was run once to make the book; the tests never run it, and the book
// it made is checked in. Run it again only to remake the book (BL-17598).
//
//   node scripts/make-bloom-6.6-games-book.mjs "<folder of an installed Bloom 6.6>"
//
// e.g. "%LOCALAPPDATA%\BloomAlpha\current". Windows only: it runs that Bloom, and it records the
// sounds with Windows' speech synthesizer and ffmpeg (which must be on the PATH).
//
// How it makes the book:
// 1. It takes each game page from the template books of that Bloom (Games.html, and Activity.html
//    for the choice and quiz pages), as the Add Page dialog does, and fills it in as an author
//    does in the Game tool: pictures, words, sounds, and which draggable item each target is for.
//    Bloom 6.6 makes no "Drag Letters to Targets" page: its template is commented out of Games.html.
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

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const bookName = "Bloom 6.6 Games";
const outputFolder = path.join(repoRoot, "public", "testBooks", bookName);

const bloomFolder = process.argv[2];
if (!bloomFolder) {
    throw new Error(
        "Give the folder of an installed Bloom 6.6, e.g. %LOCALAPPDATA%\\BloomAlpha\\current",
    );
}
const bloomExe = fs
    .readdirSync(bloomFolder)
    .find(
        (name) =>
            /^Bloom[A-Za-z]*\.exe$/.test(name) &&
            !/PdfMaker|FreezeDoctor/.test(name),
    );
if (!bloomExe) throw new Error(`No Bloom program in ${bloomFolder}`);
const templates = path.join(
    bloomFolder,
    "browser",
    "templates",
    "template books",
);
const gamesFolder = path.join(templates, "Games");
const activityFolder = path.join(templates, "Activity");

// The pictures the games use: plain shapes, so that the book needs no artwork from elsewhere.
const shapes = {
    circle: '<circle cx="50" cy="50" r="44" fill="#d32f2f"/>',
    square: '<rect x="8" y="8" width="84" height="84" fill="#1976d2"/>',
    triangle: '<polygon points="50,6 94,92 6,92" fill="#388e3c"/>',
    star: '<polygon points="50,4 61,38 96,38 68,59 79,94 50,73 21,94 32,59 4,38 39,38" fill="#f57c00"/>',
};
const background =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 672 378"><rect width="672" height="378" fill="#fdf6e3"/></svg>';

// What the author puts on each page. The page builders below say how it goes in. Each page has a
// fixed id, by which e2e/games/bloom-6.6-games.spec.ts finds it.
const pages = [
    {
        id: "6b1e8f0a-0001-4c1e-9a6e-000000000001",
        template: "Games",
        label: "Drag Images to Targets",
        header: "Drag each shape to its place.",
        // Each draggable picture, in the template's order, and the target (by the template's
        // order of targets) that the author made it the answer of.
        pictures: ["circle", "square", "triangle"],
        targetOrder: [2, 0, 1],
    },
    {
        id: "6b1e8f0a-0002-4c1e-9a6e-000000000002",
        template: "Games",
        label: "Drag Images to Shadows",
        header: "Drag each shape to its shadow.",
        pictures: ["circle", "square", "triangle"],
        targetOrder: [1, 2, 0],
    },
    {
        id: "6b1e8f0a-0003-4c1e-9a6e-000000000003",
        template: "Games",
        label: "Match Word with Image",
        header: "Drag the word that names the picture.",
        // The picture is of the answer.
        answer: "circle",
        words: ["square", "circle", "triangle"],
    },
    {
        id: "6b1e8f0a-0004-4c1e-9a6e-000000000004",
        template: "Games",
        label: "Drag Images to Words",
        header: "Drag each picture to its word.",
        words: ["square", "triangle", "circle"],
        pictures: ["circle", "square", "triangle"],
    },
    {
        id: "6b1e8f0a-0005-4c1e-9a6e-000000000005",
        template: "Games",
        label: "Drag Sound to Word",
        header: "Drag the sound that says the word.",
        words: ["triangle"],
        sounds: ["circle", "triangle", "square"],
    },
    {
        id: "6b1e8f0a-0006-4c1e-9a6e-000000000006",
        template: "Games",
        label: "Drag Sounds to Words",
        header: "Drag each sound to its word.",
        words: ["circle", "square", "triangle", "star"],
        sounds: ["star", "circle", "triangle", "square"],
    },
    {
        id: "6b1e8f0a-0008-4c1e-9a6e-000000000008",
        template: "Games",
        label: "Order Words",
        header: "Put the words in order.",
        sentence: "I see a red circle",
    },
    {
        id: "6b1e8f0a-0009-4c1e-9a6e-000000000009",
        template: "Games",
        label: "Custom Game",
        header: "Put the star in the box.",
        answer: "star",
        distractor: "circle",
    },
    {
        id: "6b1e8f0a-0010-4c1e-9a6e-000000000010",
        template: "Activity",
        label: "Choose Word from Image",
        // The picture is of the correct word.
        correct: "circle",
        wrong: ["square", "triangle"],
    },
    {
        id: "6b1e8f0a-0011-4c1e-9a6e-000000000011",
        template: "Activity",
        label: "Choose Image from Word",
        // The word names the correct picture.
        correct: "square",
        wrong: ["circle", "triangle"],
    },
    {
        id: "6b1e8f0a-0012-4c1e-9a6e-000000000012",
        template: "Activity",
        label: "Comprehension Quiz",
        question: "Which shape has three sides?",
        answers: ["circle", "triangle", "square"],
        correct: "triangle",
    },
];

// Runs in the browser, on a template book's document: finds the template page, fills it in, and
// returns its html. Everything it does to the page is something the Game tool or the author does.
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
    // The choice and quiz pages have no canvas.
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
    // Canvas elements that are neither draggable, nor the background, nor feedback, in page order.
    const plainElements = () =>
        elements().filter(
            (e) =>
                e !== backgroundElement &&
                !isFeedback(e) &&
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

    switch (spec.label) {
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
            const source = templatePage("Drag Images to Targets");
            const sourceHeader = source
                .querySelector(".bloom-passive-element")
                .cloneNode(true);
            canvas.appendChild(sourceHeader);
            setText(groupIn(sourceHeader), spec.header);
            const sourceDraggable = source.querySelector("[data-draggable-id]");
            const answer = sourceDraggable.cloneNode(true);
            answer.setAttribute("data-draggable-id", "cstm1ans");
            setPicture(answer, spec.answer);
            Object.assign(answer.style, { left: "140px", top: "110px" });
            const distractor = sourceDraggable.cloneNode(true);
            distractor.setAttribute("data-draggable-id", "cstm2dis");
            setPicture(distractor, spec.distractor);
            Object.assign(distractor.style, { left: "260px", top: "110px" });
            const target = source
                .querySelector("[data-target-of]")
                .cloneNode(true);
            target.setAttribute("data-target-of", "cstm1ans");
            Object.assign(target.style, { left: "450px", top: "200px" });
            canvas.append(answer, distractor, target);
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
            throw new Error(`No builder for "${spec.label}"`);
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

async function main() {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-games-book-"));
    const bookFolder = path.join(work, bookName);
    fs.mkdirSync(path.join(bookFolder, "audio"), { recursive: true });

    const browser = await chromium.launch();
    const builtPages = [];
    for (const [templateName, folder] of [
        ["Games", gamesFolder],
        ["Activity", activityFolder],
    ]) {
        const page = await browser.newPage();
        await page.setContent(
            fs.readFileSync(path.join(folder, `${templateName}.html`), "utf8"),
            { waitUntil: "domcontentloaded" },
        );
        for (const spec of pages.filter((p) => p.template === templateName)) {
            builtPages.push(await page.evaluate(buildPage, spec));
        }
        await page.close();
    }
    await browser.close();

    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<title>${bookName}</title>
<link rel="stylesheet" href="Games.css" type="text/css" />
<link rel="stylesheet" href="Activity.css" type="text/css" />
</head>
<body>
<div id="bloomDataDiv">
<div data-book="bookTitle" lang="en"><p>${bookName}</p></div>
<div data-book="contentLanguage1" lang="*">en</div>
</div>
${builtPages.join("\n")}
</body>
</html>
`;
    fs.writeFileSync(path.join(bookFolder, `${bookName}.htm`), html);

    // The files the template pages use, which Bloom copies into a book with the page.
    for (const folder of [gamesFolder, activityFolder]) {
        for (const name of fs.readdirSync(folder)) {
            if (/\.(css|svg|gif)$/.test(name)) {
                fs.copyFileSync(
                    path.join(folder, name),
                    path.join(bookFolder, name),
                );
            }
        }
    }
    for (const [name, shape] of Object.entries(shapes)) {
        fs.writeFileSync(
            path.join(bookFolder, `${name}.svg`),
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${shape}</svg>`,
        );
    }
    fs.writeFileSync(path.join(bookFolder, "background.svg"), background);
    for (const word of Object.keys(shapes)) {
        recordWord(word, path.join(bookFolder, "audio", `${word}.mp3`));
    }
    // The Game tool's default right and wrong sounds, which every game page names.
    for (const name of [
        "correct_tada-fanfare-a_pixabay.webm",
        "wrong_twoDownElectronic2_pixabay.webm",
    ]) {
        fs.copyFileSync(
            path.join(bloomFolder, "browser", "sounds", name),
            path.join(bookFolder, "audio", name),
        );
    }

    execFileSync(
        path.join(bloomFolder, bloomExe),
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

await main();
