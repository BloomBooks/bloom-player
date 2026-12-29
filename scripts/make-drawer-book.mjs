// Makes public/testBooks/Game Drawers, the book that e2e/game-drawer.spec.ts plays: a Multiple Choice page whose
// answers are in a drawer, a page whose pieces are dragged out of one, and one with a drawer that stands up. It was run once to make the
// book, which is checked in; the tests never run it.
//
//   node scripts/make-drawer-book.mjs "<BloomDesktop checkout whose content has been built>"
//
// The checkout gives Games2027.css. The page around the game comes from the multiple-choice-games book.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const books = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "../public/testBooks",
);
const source = path.join(books, "multiple-choice-games");
const target = path.join(books, "Game Drawers");
const gamesCss = path.join(
    process.argv[2],
    "output/browser/templates/template books/Games/Games2027.css",
);

fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });
for (const file of [
    "appearance.css",
    "appearance.json",
    "basePage.css",
    "branding.css",
    "defaultLangStyles.css",
    "Device-XMatter.css",
    "origami.css",
    "previewMode.css",
    "background.svg",
    "meta.json",
    "Check Answer Symbol.svg",
    "Try Again Symbol.svg",
    "Show Answer Symbol.svg",
]) {
    fs.copyFileSync(path.join(source, file), path.join(target, file));
}
fs.writeFileSync(
    path.join(target, "Games2027.css"),
    fs.readFileSync(gamesCss, "utf8").replace(/\/\*# sourceMapping.*\*\//, ""),
);

// Plain drawings, made for this book.
const leaf = '<path d="M50 24 q14 -20 30 -14 q-8 18 -30 14z" fill="#4c9a2a"/>';
const pictures = {
    banana: '<path d="M18 22 q6 52 66 50 q8 -2 4 -10 q-42 -2 -56 -44 q-10 -8 -14 4z" fill="#f7cf2e" stroke="#a97f0b" stroke-width="3"/>',
    pineapple:
        '<path d="M50 34 l-18 -26 l16 12 l2 -16 l4 16 l16 -12z" fill="#4c9a2a"/><ellipse cx="50" cy="62" rx="24" ry="32" fill="#e8a21c" stroke="#9a6508" stroke-width="3"/><path d="M30 48 l40 30 M30 72 l40 -26 M34 86 l34 -22" stroke="#9a6508" stroke-width="2"/>',
    mango: `<ellipse cx="50" cy="58" rx="34" ry="28" fill="#f08a24" stroke="#a4520c" stroke-width="3" transform="rotate(-18 50 58)"/>${leaf}`,
    coconut:
        '<circle cx="50" cy="52" r="36" fill="#7a4b2a" stroke="#4d2c14" stroke-width="3"/><circle cx="42" cy="40" r="4" fill="#2e190a"/><circle cx="58" cy="40" r="4" fill="#2e190a"/><circle cx="50" cy="54" r="4" fill="#2e190a"/>',
    watermelon:
        '<path d="M8 36 a42 42 0 0 0 84 0z" fill="#3f8f3a"/><path d="M15 36 a35 35 0 0 0 70 0z" fill="#e8434f"/><g fill="#311"><circle cx="36" cy="48" r="3"/><circle cx="50" cy="56" r="3"/><circle cx="64" cy="48" r="3"/></g>',
    lemon: `<ellipse cx="50" cy="56" rx="36" ry="25" fill="#f6e748" stroke="#b1a313" stroke-width="3"/><circle cx="88" cy="56" r="6" fill="#f6e748" stroke="#b1a313" stroke-width="3"/>${leaf}`,
    tomato: '<circle cx="50" cy="56" r="34" fill="#d9342b" stroke="#8f1b14" stroke-width="3"/><path d="M50 26 l-16 8 l12 2 l4 10 l4 -10 l12 -2z" fill="#4c9a2a"/>',
    carrot: '<path d="M34 34 h32 l-16 60z" fill="#ee7f1b" stroke="#a4520c" stroke-width="3"/><path d="M50 34 l-14 -28 l12 16 l2 -20 l4 20 l12 -16z" fill="#4c9a2a"/>',
};
for (const [name, drawing] of Object.entries(pictures)) {
    fs.writeFileSync(
        path.join(target, `${name}.svg`),
        `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">${drawing}</svg>\n`,
    );
}

const dom = new JSDOM(
    fs.readFileSync(path.join(source, "multiple-choice-games.htm"), "utf8"),
);
const { document } = dom.window;
document.title = "Game Drawers";
document.querySelector('link[href="Games.css"]').href = "Games2027.css";
document
    .querySelectorAll('[data-book="bookTitle"], [data-book="originalTitle"]')
    .forEach((elt) => (elt.textContent = "Game Drawers"));

const pattern = document.getElementById("7c2e9b1d-0002-4d2a-8b7f-000000000002");
const bubble =
    "{`version`:`1.0`,`style`:`none`,`tails`:[],`level`:3,`backgroundColors`:[`transparent`],`shadowOffset`:0}";

function makePage(id, theme, header, attributes) {
    const page = pattern.cloneNode(true);
    page.id = id;
    page.classList.remove("game-theme-blue-on-white");
    page.classList.add(theme);
    page.removeAttribute("data-correct-sound");
    page.removeAttribute("data-wrong-sound");
    page.setAttribute("data-correct-sound", "none");
    page.setAttribute("data-wrong-sound", "none");
    for (const [name, value] of Object.entries(attributes)) {
        page.setAttribute(name, value);
    }
    page.querySelector(".pageLabel").textContent = header;
    page.querySelector(".bloom-passive-element p").textContent = header;
    page.querySelectorAll(
        ".game-choice, .drag-item-correct, .drag-item-wrong",
    ).forEach((elt) => elt.remove());
    const canvas = page.querySelector(".bloom-canvas");
    const walker = document.createTreeWalker(canvas, 128); // comments
    const comments = [];
    while (walker.nextNode()) comments.push(walker.currentNode);
    comments.forEach((comment) => comment.remove());
    canvas.removeAttribute("title");
    canvas.removeAttribute("data-title");
    const add = (attributes, [left, top, width, height], html) => {
        const elt = document.createElement("div");
        for (const [name, value] of Object.entries(attributes)) {
            elt.setAttribute(name, value);
        }
        elt.setAttribute(
            "style",
            `left: ${left}px; top: ${top}px; width: ${width}px; height: ${height}px;`,
        );
        elt.innerHTML = html;
        canvas.appendChild(elt);
        return elt;
    };
    return { page, add };
}

const picture = (name) =>
    `<div tabindex="0" class="bloom-imageContainer"><img src="${name}.svg" alt="" /></div>`;
const words = (text, style) =>
    '<div class="bloom-translationGroup" data-default-languages="V"><div class="bloom-editable ' +
    `${style} bloom-visibility-code-on bloom-content1" lang="en" contenteditable="true"><p>${text}</p></div></div>`;
const element = "bloom-canvas-element";
const addDrawer = (add, box) =>
    add(
        {
            class: `${element} game-drawer`,
            "data-drawer-id": "d1",
            "data-drawer-controls": "buttons",
            // Most of the tests are about a row that leaves the drawer at its ends. Without this it would stack there.
            "data-drawer-ends": "leave",
            "data-drawer-cards": "false",
            "data-bubble": bubble,
        },
        box,
        '<div tabindex="0" class="game-drawer-tray"></div>',
    );
const names = Object.keys(pictures);

// The things in the drawers have places that are wrong on purpose, as in HTML that nothing has laid out yet.
const anywhere = (width, height) => [0, 0, width, height];

const choices = makePage(
    "d2a3e0b1-0001-4d2a-8b7f-000000000001",
    "game-theme-white-and-orange-on-blue",
    "Which one is the carrot?",
    { "data-choice-mode": "single" },
);
addDrawer(choices.add, [16, 218, 640, 100]);
names.forEach((name, i) =>
    choices.add(
        {
            class: `${element} game-choice${name === "carrot" ? " game-choice-correct" : ""}`,
            "data-in-drawer": "d1",
            "data-drawer-order": `${i + 1}`,
            "data-bubble": bubble,
        },
        anywhere(104, 78),
        picture(name),
    ),
);

function addPieces(add, targets, pieceSize) {
    targets.forEach(([name, left, top]) =>
        add(
            { "data-target-of": name },
            [left, top, pieceSize[0], pieceSize[1]],
            "",
        ),
    );
    names.forEach((name, i) =>
        add(
            {
                class: element,
                "data-draggable-id": name,
                "data-in-drawer": "d1",
                "data-drawer-order": `${i + 1}`,
                "data-bubble": bubble,
            },
            anywhere(...pieceSize),
            picture(name),
        ),
    );
}

const pieces = makePage(
    "d2a3e0b1-0002-4d2a-8b7f-000000000002",
    "game-theme-garden-path",
    "Put three red or orange things on the table",
    {
        "data-activity": "drag-image-to-target",
        "data-show-targets-during-play": "true",
    },
);
addDrawer(pieces.add, [16, 218, 640, 100]);
addPieces(
    pieces.add,
    [
        // The home of a piece far along the row is not here, and one near the start is.
        ["mango", 60, 90],
        ["tomato", 260, 90],
        ["carrot", 460, 90],
    ],
    [96, 78],
);

const upright = makePage(
    "d2a3e0b1-0003-4d2a-8b7f-000000000003",
    "game-theme-blue-on-white",
    "Find the pineapple and the lemon",
    {
        "data-activity": "drag-image-to-target",
        "data-show-targets-during-play": "true",
    },
);
addDrawer(upright.add, [20, 48, 104, 316]);
addPieces(
    upright.add,
    [
        ["pineapple", 240, 120],
        ["lemon", 420, 120],
    ],
    [80, 70],
);

document
    .querySelectorAll(".bloom-page.bloom-interactive-page")
    .forEach((page) => {
        if (page !== pattern) page.remove();
    });
pattern.replaceWith(choices.page, pieces.page, upright.page);
fs.writeFileSync(path.join(target, "Game Drawers.htm"), dom.serialize());
