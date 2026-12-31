import { expect, test } from "vitest";
import { GameNavigation } from "./gameNavigation";

// Makes a page from its id and what it is. A page of the game "g" is its menu, a level, an older game that has no Next
// button, or a page that is only looked at, such as its score. `links` are the ids of the pages to which it has buttons.
function makePage(id: string, kind: string, links = ""): HTMLElement {
    const page = document.createElement("div");
    page.id = id;
    if (["menu", "level", "older level", "unplayed"].includes(kind)) {
        page.setAttribute("data-game", "g");
    }
    if (kind.endsWith("level") || kind === "unnamed game") {
        page.setAttribute("data-activity", "drag");
    }
    if (kind === "level") {
        page.setAttribute("data-game-settings", '{"offerShowAnswer":true}');
    }
    for (const link of links.split(" ").filter((one) => one)) {
        const button = document.createElement("div");
        button.setAttribute("data-href", "#" + link);
        if (kind === "menu") button.setAttribute("data-level-number", "1");
        page.appendChild(button);
    }
    return page;
}

const withMenu = [
    ["cover", "story"],
    ["menu", "menu", "one two"],
    ["one", "level"],
    ["two", "level"],
    ["score", "unplayed", "one"],
    ["after", "story"],
];

// The names of the pages take the place of their indexes here.
function openBook(kinds: string[][] = withMenu) {
    const pages = kinds.map(([id, kind, links]) => makePage(id, kind, links));
    const navigation = new GameNavigation(pages);
    const indexOf = (id: string) => pages.findIndex((page) => page.id === id);
    return {
        navigation,
        getPage: (id: string) => pages[indexOf(id)],
        show: (id: string) => navigation.notePageShown(pages[indexOf(id)]),
        turn: (from: string, to: string) =>
            pages[navigation.getPageAfterTurn(indexOf(from), indexOf(to))].id,
        leave: (id: string) =>
            pages[navigation.getPageAfterLeaving(pages[indexOf(id)])].id,
    };
}

test.each([
    ["on from the menu goes past the game", "menu", "one", "after"],
    ["back from after the game goes to the menu", "after", "score", "menu"],
    ["to the menu goes there", "cover", "menu", "menu"],
    ["on from a level goes past the game", "one", "two", "after"],
    ["on from the score goes past the game", "score", "after", "after"],
    ["back from a level goes to the page before it", "two", "one", "one"],
])("turning the page %s", (_, from, to, expected) => {
    expect(openBook().turn(from, to)).toBe(expected);
});

test.each([
    ["an explanation with no button", ["how", "unplayed"], "one"],
    ["an explanation with a Start button", ["how", "unplayed", "one"], "after"],
    ["an older game page, which has no Next", ["how", "older level"], "one"],
])("turning on from %s", (_, start, expected) => {
    const book = openBook([
        ["cover", "story"],
        start,
        ["one", "level"],
        ["two", "level"],
        ["after", "story"],
    ]);
    expect(book.turn("how", "one")).toBe(expected);
});

test("turning on from a teaching page between two pages of a quiz goes to the second", () => {
    const book = openBook([
        ["one", "level"],
        ["teaching", "unplayed", "one"],
        ["two", "level"],
        ["after", "story"],
    ]);
    expect(book.turn("teaching", "two")).toBe("two");
});

test("an explanation leads to the menu, and turning back from after the game goes to the menu", () => {
    const book = openBook([
        ["cover", "story"],
        ["how", "unplayed"],
        ...withMenu.slice(1),
    ]);
    expect(book.turn("how", "menu")).toBe("menu");
    expect(book.turn("menu", "one")).toBe("after");
    expect(book.turn("after", "score")).toBe("menu");
});

test("turning the page goes into the next game, and not past that one too", () => {
    const pages = openBook([
        ["one", "level"],
        ["two", "level"],
        ["other", "unnamed game"],
        ["after", "story"],
    ]);
    pages.getPage("other").setAttribute("data-game", "h");
    expect(pages.turn("one", "two")).toBe("other");
});

test("the X of a game after an explanation without a button goes past the game", () => {
    const { leave } = openBook([
        ["cover", "story"],
        ["how", "unplayed"],
        ["one", "level"],
        ["after", "story"],
    ]);
    expect(leave("one")).toBe("after");
});

test("the X goes to the page before the game whose button the reader pressed, also when a menu follows it", () => {
    const { navigation, leave, show } = openBook([
        ["quick start", "menu", "one"],
        ...withMenu.slice(1),
    ]);
    navigation.noteLinkFollowed("quick start", "one", null);
    show("one");
    expect(leave("one")).toBe("quick start");
});

test("a score page with buttons for the levels is not the menu", () => {
    const { navigation, getPage, show, leave } = openBook([
        ["cover", "story"],
        ["one", "level"],
        ["score", "menu", "one"],
        ["after", "story"],
    ]);
    navigation.noteLinkFollowed("score", "one", "hard");
    show("one");
    show("score");
    expect(navigation.getStartOfGame(getPage("score"))).toMatchObject({
        levelId: "hard",
    });
    expect(leave("score")).toBe("after");
});

test("at the end of the book, turning on from a level goes to the next page of the game", () => {
    expect(openBook(withMenu.slice(0, -1)).turn("one", "two")).toBe("two");
});

test("turning on from the menu of a game at the end of the book stays there", () => {
    expect(openBook(withMenu.slice(0, -1)).turn("menu", "one")).toBe("menu");
});

test.each(["one", "two", "score"])(
    "leaving from the page %s goes to the page that sent the reader, or else to the menu",
    (page) => {
        const { navigation, leave, show } = openBook();
        show("one");
        expect(leave(page)).toBe("menu");
        navigation.noteLinkFollowed("cover", "one", null);
        expect(leave(page)).toBe("cover");
    },
);

test("a link from the score page to a level does not change where leaving goes", () => {
    const { navigation, leave } = openBook();
    navigation.noteLinkFollowed("menu", "one", null);
    navigation.noteLinkFollowed("score", "one", null);
    expect(leave("one")).toBe("menu");
    expect(leave("score")).toBe("menu");
});

test("a game with no menu is left for the page after all of it, or before it at the end", () => {
    const kinds = withMenu.filter(([id]) => id !== "menu");
    expect(openBook(kinds).leave("one")).toBe("after");
    expect(openBook(kinds.slice(0, -1)).leave("one")).toBe("cover");
});

test("a game page that names no game is left for the page after it", () => {
    const { getPage, leave } = openBook([
        ["cover", "story"],
        ["quiz", "unnamed game"],
        ["after", "story"],
    ]);
    expect(getPage("quiz").hasAttribute("data-activity")).toBe(true);
    expect(leave("quiz")).toBe("after");
});

test("Play again starts what a button started, until the reader comes to the menu", () => {
    const { navigation, getPage, show } = openBook();
    navigation.noteLinkFollowed("menu", "two", "hard");
    show("two");
    show("score");
    const getStart = () => navigation.getStartOfGame(getPage("score"));
    expect(getStart()).toMatchObject({ pageId: "two", levelId: "hard" });
    show("menu");
    expect(getStart()).toEqual({ pageId: "one", levelId: null });
});

test("a page after the levels that has no button for a level is no menu", () => {
    const { navigation, getPage, show, leave } = openBook([
        ["menu", "menu"],
        ["one", "level"],
        ["two", "level"],
        ["unmarked", "unplayed"],
    ]);
    navigation.noteLinkFollowed("menu", "two", "hard");
    show("unmarked");
    expect(navigation.getStartOfGame(getPage("unmarked"))).toMatchObject({
        pageId: "two",
        levelId: "hard",
    });
    navigation.noteLinkFollowed("unmarked", "one", null);
    expect(leave("one")).toBe("menu");
});

test("the page with a button for a level is the menu, also when it is not the first", () => {
    const kinds = [
        ["instructions", "unplayed"],
        ["menu", "menu", "one"],
        ["one", "level"],
    ];
    const { navigation, getPage } = openBook(kinds);
    expect(navigation.getPageAfterLeaving(getPage("one"))).toBe(1);
});
