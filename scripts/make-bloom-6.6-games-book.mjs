// Makes public/testBooks/Bloom 6.6 Games, the book that e2e/games/bloom-6.6-games.spec.ts plays:
// one page of every kind of game that Bloom 6.6 can make, filled in the way an author would fill
// it in with the Game tool. It was run once to make the book; the tests never run it, and the book
// it made is checked in. Run it again only to remake the book (BL-17598).
//
//   node scripts/make-bloom-6.6-games-book.mjs "<folder of an installed Bloom 6.6>"
//
// e.g. "%LOCALAPPDATA%\BloomAlpha\current". scripts/game-books/makeGamesBook.mjs does the work and
// says how. Bloom 6.6 makes no "Drag Letters to Targets" page: its template is commented out of
// Games.html (BL-14696).
import { makeGamesBook } from "./game-books/makeGamesBook.mjs";

const bloomFolder = process.argv[2];
if (!bloomFolder) {
    throw new Error(
        "Give the folder of an installed Bloom 6.6, e.g. %LOCALAPPDATA%\\BloomAlpha\\current",
    );
}

// What the author puts on each page. buildPage in makeGamesBook.mjs says how it goes in. Each page
// has a fixed id, by which e2e/games/bloom-6.6-games.spec.ts finds it.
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

await makeGamesBook({ bookName: "Bloom 6.6 Games", bloomFolder, pages });
