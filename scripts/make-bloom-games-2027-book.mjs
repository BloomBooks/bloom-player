// Makes public/testBooks/Bloom games-2027 Games, the book that
// e2e/games/bloom-games-2027-games.spec.ts plays: a page of each kind of game that Bloom's
// games-2027 branch can make beyond what Bloom 6.6 makes, filled in the way an author would fill it
// in with the Game tool. It was run once to make the book; the tests never run it, and the book it
// made is checked in. Run it again only to remake the book (BL-17599).
//
//   node scripts/make-bloom-games-2027-book.mjs "<BloomDesktop checkout on games-2027>"
//
// The checkout must have been built (output\Debug\AnyCPU\Bloom.exe and output\browser, as
// "dotnet build" and BloomBrowserUI's build make them); the templates and the "hydrate" command
// come from that build. scripts/game-books/makeGamesBook.mjs does the work and says how.
//
// What games-2027 adds to the Game tool, and so to this book:
// - Multiple Choice pages (Multiple Choice with Text, Multiple Choice with Pictures, and new
//   Choose Word from Image and Choose Image from Word pages made from them; the older pages of
//   those two names are now "(legacy)" in the Activity template);
// - page settings, which the Game tool's Advanced controls write (data-game-settings);
// - marks on targets and pieces, which its mark controls write;
// - pages whose play comes from a script (data-game-script), made with the make-bloom-game skill.
// It still makes no "Drag Letters to Targets" page: that template is commented out of Games.html,
// as in Bloom 6.6 (BL-14696).
import path from "node:path";
import { makeGamesBook } from "./game-books/makeGamesBook.mjs";

const bloomCheckout = process.argv[2];
if (!bloomCheckout) {
    throw new Error(
        "Give the folder of a built BloomDesktop checkout on its games-2027 branch",
    );
}

// Fixed ids, by which e2e/games/bloom-games-2027-games.spec.ts finds the pages.
const ids = {
    multipleChoiceWithText: "7c2e9b1d-0001-4d2a-8b7f-000000000001",
    multipleChoiceWithPictures: "7c2e9b1d-0002-4d2a-8b7f-000000000002",
    chooseWordFromImage: "7c2e9b1d-0003-4d2a-8b7f-000000000003",
    chooseImageFromWord: "7c2e9b1d-0004-4d2a-8b7f-000000000004",
    twoTriesThenNext: "7c2e9b1d-0005-4d2a-8b7f-000000000005",
    tryAgainKeepsWork: "7c2e9b1d-0006-4d2a-8b7f-000000000006",
    keepPlayerOnPage: "7c2e9b1d-0007-4d2a-8b7f-000000000007",
    targetThatCounts: "7c2e9b1d-0008-4d2a-8b7f-000000000008",
    scriptedGame: "7c2e9b1d-0009-4d2a-8b7f-000000000009",
};

// What the author puts on each page. buildPage in makeGamesBook.mjs says how it goes in.
const pages = [
    {
        id: ids.multipleChoiceWithText,
        template: "Games",
        label: "Multiple Choice with Text",
        fill: "Multiple Choice",
        header: "Which shape has three sides?",
        choices: ["circle", "triangle", "square", "star"],
        correct: ["triangle"],
    },
    {
        id: ids.multipleChoiceWithPictures,
        template: "Games",
        label: "Multiple Choice with Pictures",
        fill: "Multiple Choice",
        header: "Choose every shape that has corners.",
        choices: ["circle", "square", "triangle", "star"],
        correct: ["square", "triangle", "star"],
        // The reader may choose several.
        choiceMode: "multiple",
    },
    {
        id: ids.chooseWordFromImage,
        template: "Games",
        label: "Choose Word from Image",
        fill: "Multiple Choice",
        header: "Choose the word for the picture.",
        picture: "circle",
        choices: ["square", "circle", "triangle"],
        correct: ["circle"],
    },
    {
        id: ids.chooseImageFromWord,
        template: "Games",
        label: "Choose Image from Word",
        fill: "Multiple Choice",
        header: "Choose the picture for the word.",
        word: "square",
        choices: ["circle", "triangle", "square"],
        correct: ["square"],
    },
    {
        id: ids.twoTriesThenNext,
        template: "Games",
        label: "Drag Images to Targets",
        header: "Drag each shape to its place. You have two tries.",
        pictures: ["circle", "square", "triangle"],
        targetOrder: [2, 0, 1],
        // Two tries, no Show Answer, and Next goes to the page with the target that counts, not to
        // the next page.
        settings: {
            allowTriesPerTask: 2,
            offerShowAnswer: false,
            goToPageWhenFinished: ids.targetThatCounts,
        },
    },
    {
        id: ids.tryAgainKeepsWork,
        template: "Games",
        label: "Drag Images to Targets",
        header: "Drag each shape to its place.",
        pictures: ["circle", "square", "triangle"],
        targetOrder: [1, 2, 0],
        settings: { tryAgainKeepsPlayersWork: true },
    },
    {
        id: ids.keepPlayerOnPage,
        template: "Games",
        label: "Drag Images to Targets",
        header: "Finish this page to go on.",
        pictures: ["circle", "square", "triangle"],
        targetOrder: [0, 2, 1],
        settings: { keepPlayerOnPageUntilFinished: true },
    },
    {
        id: ids.targetThatCounts,
        template: "Games",
        label: "Custom Game",
        fill: "Target that counts",
        header: "Put two circles in the box.",
        // Three circles that all belong in the box, at these lefts; the box counts two.
        piece: "circle",
        pieces: [60, 140, 220],
        count: 2,
        // A square that belongs nowhere, and a star that stays where it is dropped.
        distractor: "square",
        staysWhereDropped: "star",
    },
    {
        id: ids.scriptedGame,
        template: "Games",
        label: "Custom Game",
        fill: "Scripted game",
        header: "Put two beans in the bowl.",
        // The make-bloom-game skill's example script: the player drags beans from the heap into
        // the bowl, and Check counts them.
        script: "fillTheBowl.js",
        theme: "game-theme-blue-on-white",
        tasks: [{ values: { count: 2 } }],
        settings: { tryAgainKeepsPlayersWork: true },
        roles: [
            {
                role: "bowl",
                picture: "bowl",
                left: 360,
                top: 100,
                width: 220,
                height: 200,
            },
            ...[60, 130, 200, 270].map((left) => ({
                role: "bean",
                picture: "bean",
                left,
                top: 260,
                width: 56,
                height: 40,
            })),
        ],
    },
];

await makeGamesBook({
    bookName: "Bloom games-2027 Games",
    bloomFolder: bloomCheckout,
    pages,
    extraShapes: {
        bean: '<ellipse cx="50" cy="50" rx="44" ry="30" fill="#795548"/>',
        bowl: '<path d="M4,30 Q50,118 96,30 Z" fill="#5d4037"/><ellipse cx="50" cy="30" rx="46" ry="12" fill="#8d6e63"/>',
    },
    extraFiles: {
        "fillTheBowl.js": path.join(
            bloomCheckout,
            ".claude",
            "skills",
            "make-bloom-game",
            "example-fillTheBowl.js",
        ),
    },
});
