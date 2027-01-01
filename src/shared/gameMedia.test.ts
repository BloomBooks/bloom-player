import { afterEach, expect, test } from "vitest";
import { chooseImages, readGameMediaPage, setGameMedia } from "./gameMedia";

// The images that the rounds of a game take from a Game Media page.

afterEach(() => setGameMedia({}));
// Leaves a shuffled list in its order.
const inOrder = () => 0.999;

test("a page gives the image of each row, also when publishing made it a background", () => {
    const page = document.createElement("div");
    page.innerHTML = `
        <div data-game-media-id="img"><img src="cow.png"></div><div>cow</div>
        <div data-game-media-id="background"><div style="background-image:url('dog%20(1).png')"></div></div>
        <div data-game-media-id="empty"><img src="placeHolder.png"></div>`;
    expect(readGameMediaPage(page, (src) => "book/" + src)).toEqual([
        { id: "img", image: "book/cow.png" },
        { id: "background", image: "book/dog%20(1).png" },
        { id: "empty", image: undefined },
    ]);
});

test("a round gets the image that it names, and the others get each image once before any comes again", () => {
    setGameMedia({
        p: [{ id: "a", image: "A" }, { id: "b", image: "B" }, { id: "none" }],
    });
    expect(
        chooseImages("p", [{ media: "b" }, {}, {}, {}, {}], inOrder),
    ).toEqual(["B", "A", "B", "A", "B"]);
    // A row that is gone, or has no image, is as good as none.
    expect(chooseImages("p", [{ media: "none" }], inOrder)).toEqual(["A"]);
});

test("an image that a later round names is not used up by an earlier one", () => {
    setGameMedia({
        p: ["A", "B", "C"].map((name) => ({ id: name, image: name })),
    });
    expect(chooseImages("p", [{}, {}, { media: "A" }, {}], inOrder)).toEqual([
        "B",
        "C",
        "A",
        "B",
    ]);
});

test.each([undefined, "gone"])(
    "with the set %s, the rounds keep the image of the page",
    (set) => {
        expect(chooseImages(set, [{ media: "a" }], inOrder)).toEqual([
            undefined,
        ]);
    },
);
