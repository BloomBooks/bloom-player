import { expect, test } from "vitest";
import { GameNavigation } from "./gameNavigation";

// Makes a page from its id and what it is. A page of the game "g" is its menu, a level or its score.
function makePage(id: string, kind: string): HTMLElement {
    const page = document.createElement("div");
    page.id = id;
    if (["menu", "level", "score"].includes(kind)) {
        page.setAttribute("data-game", "g");
    }
    if (kind === "level" || kind === "unnamed game") {
        page.setAttribute("data-activity", "drag");
    }
    if (kind === "score") page.setAttribute("data-game-page", "score");
    return page;
}

const withMenu = [
    ["cover", "story"],
    ["menu", "menu"],
    ["one", "level"],
    ["two", "level"],
    ["score", "score"],
    ["after", "story"],
];

// The names of the pages take the place of their indexes here.
function openBook(kinds: string[][] = withMenu) {
    const pages = kinds.map(([id, kind]) => makePage(id, kind));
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
    ["between pages of the game goes there", "one", "two", "two"],
])("turning the page %s", (_, from, to, expected) => {
    expect(openBook().turn(from, to)).toBe(expected);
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

test("a page of the game that does not say that it shows the score is no menu, unless it comes first", () => {
    const { navigation, getPage, show, leave } = openBook([
        ["menu", "menu"],
        ["one", "level"],
        ["two", "level"],
        ["unmarked", "menu"],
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

test("the page that says that it is the menu is the menu, also when it is not the first", () => {
    const kinds = [
        ["instructions", "menu"],
        ["menu", "menu"],
        ["one", "level"],
    ];
    const { navigation, getPage } = openBook(kinds);
    getPage("menu").setAttribute("data-game-page", "menu");
    expect(navigation.getPageAfterLeaving(getPage("one"))).toBe(1);
});
