import { afterEach, describe, expect, test, vi } from "vitest";
import {
    playInitialElements,
    prepareActivity,
    undoPrepareActivity,
} from "./dragActivityRuntime";
import * as narration from "./narration";
import { drawPlacesForOptions } from "./optionShuffling";

// The page setting shuffleOptions. Each option here is named for its place in the author's layout.

let page: HTMLElement;
afterEach(() => {
    undoPrepareActivity(page);
    document.body.innerHTML = "";
    vi.restoreAllMocks();
});

type Box = [left: number, top: number, width: number, height: number];

const setBox = (elt: HTMLElement, [left, top, width, height]: Box) =>
    Object.assign(elt.style, {
        left: `${left}px`,
        top: `${top}px`,
        width: `${width}px`,
        height: `${height}px`,
    });

// A page of a game with an option in each box; option 1 is the right choice.
function makePage(
    kind: "choices" | "pieces",
    boxes: Box[],
    settings: object | undefined = { shuffleOptions: true },
): HTMLElement[] {
    const wrapper = document.createElement("div");
    wrapper.classList.add("drag-activity-play");
    page = document.createElement("div");
    page.classList.add("bloom-page");
    page.id = "shuffled-page";
    page.setAttribute(
        "data-activity",
        kind === "choices" ? "multiple-choice" : "drag-image-to-target",
    );
    page.setAttribute("data-correct-sound", "none");
    page.setAttribute("data-wrong-sound", "none");
    if (settings) {
        page.setAttribute("data-game-settings", JSON.stringify(settings));
    }
    for (const className of [
        "check-button",
        "try-again-button",
        "show-correct-button",
    ]) {
        const button = document.createElement("button");
        button.classList.add(className, "game-button");
        page.appendChild(button);
    }
    const options = boxes.map((box, i) => {
        const option = addElement(box);
        option.setAttribute("data-name", String(i));
        if (kind === "choices") {
            option.classList.add("game-choice");
            if (i === 1) option.classList.add("game-choice-correct");
        } else {
            option.setAttribute("data-draggable-id", `piece${i}`);
        }
        return option;
    });
    wrapper.appendChild(page);
    document.body.appendChild(wrapper);
    return options;
}

function addElement(box: Box): HTMLElement {
    const element = document.createElement("div");
    element.classList.add("bloom-canvas-element");
    setBox(element, box);
    page.appendChild(element);
    return element;
}

// Random numbers that turn the author's order by one, so that the first option goes last.
const firstGoesLast = () => 0;
// Random numbers that turn it the other way. Each draw of an order takes count - 1 numbers.
const lastGoesFirst = (count: number) => {
    // Fisher-Yates from the end: swapping each place with the one before turns the list.
    let i = count;
    return () => {
        i--;
        const result = (i - 1 + 0.5) / (i + 1);
        if (i === 1) i = count;
        return result;
    };
};

const placesOf = (options: HTMLElement[]) =>
    options.map(({ style }) => `${style.left} ${style.top}`);
const play = (random: () => number) => prepareActivity(page, () => {}, random);
const press = (className: string) =>
    page
        .querySelector(`.${className}`)!
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
const isShowing = (state: string) =>
    page.parentElement!.classList.contains(`drag-activity-${state}`);

const column: Box[] = [
    [50, 10, 100, 40],
    [50, 60, 100, 40],
    [50, 110, 100, 40],
];

describe.each(["choices", "pieces"] as const)("a page of %s", (kind) => {
    test("starts in a random order, and is as the author made it when play ends", () => {
        const options = makePage(kind, column);
        const authored = page.outerHTML;

        play(lastGoesFirst(3));
        expect(placesOf(options)).toEqual([
            "50px 60px",
            "50px 110px",
            "50px 10px",
        ]);

        undoPrepareActivity(page);
        expect(placesOf(options)).toEqual([
            "50px 10px",
            "50px 60px",
            "50px 110px",
        ]);
        expect(page.outerHTML).toBe(authored);
    });

    test("without the setting, keeps the author's order and draws no random number", () => {
        const options = makePage(kind, column, { allowTriesPerTask: 2 });
        const random = vi.fn(() => 0);

        play(random);

        expect(random).not.toHaveBeenCalled();
        expect(placesOf(options)).toEqual([
            "50px 10px",
            "50px 60px",
            "50px 110px",
        ]);
    });

    test("a copy that Bloom saves during play has the author's order, and play goes on", () => {
        const options = makePage(kind, column);
        const authored = placesOf(options);
        play(lastGoesFirst(3));
        const inPlay = placesOf(options);

        const copy = page.cloneNode(true) as HTMLElement;
        undoPrepareActivity(copy);

        expect(
            placesOf(Array.from(copy.querySelectorAll("[data-name]"))),
        ).toEqual(authored);
        expect(placesOf(options)).toEqual(inPlay);
    });

    // Starts a page of three options with the last one first, and gives a wrong answer.
    function answerWrong(settings: object) {
        const options = makePage(kind, column, {
            shuffleOptions: true,
            ...settings,
        });
        if (kind === "pieces") {
            const target = addElement([300, 10, 100, 40]);
            target.setAttribute("data-target-of", "piece0");
            // jsdom lays nothing out, so a piece never sits on its target; give the target a size.
            Object.defineProperty(target, "offsetWidth", { value: 100 });
        }
        const random = vi.fn(lastGoesFirst(3));
        play(random);
        press("check-button");
        expect(isShowing("wrong"), "test setup: a wrong answer").toBe(true);
        random.mockImplementation(firstGoesLast);
        return options;
    }
    const lastFirst = ["50px 60px", "50px 110px", "50px 10px"];
    const firstLast = ["50px 110px", "50px 10px", "50px 60px"];

    test("Try Again is a fresh start, in another order", () => {
        const options = answerWrong({});
        expect(placesOf(options)).toEqual(lastFirst);
        press("try-again-button");
        expect(placesOf(options)).toEqual(firstLast);
    });

    test("a Try Again that keeps the player's work keeps the order, and Play again draws another", () => {
        const options = answerWrong({ tryAgainKeepsPlayersWork: true });
        press("try-again-button");
        expect(placesOf(options)).toEqual(lastFirst);

        press("check-button");
        press("show-correct-button");
        press("game-play-again-button");
        expect(placesOf(options)).toEqual(firstLast);
    });
});

test("after Play again, a piece dropped nowhere goes to its new start", () => {
    const [piece] = makePage("pieces", column, {
        shuffleOptions: true,
        allowTriesPerTask: 1,
    });
    // jsdom lays nothing out: a piece is where its style says.
    for (const elt of page.querySelectorAll<HTMLElement>("[data-name]")) {
        Object.defineProperties(elt, {
            offsetLeft: { get: () => parseFloat(elt.style.left) },
            offsetTop: { get: () => parseFloat(elt.style.top) },
        });
    }
    const random = vi.fn(lastGoesFirst(3));
    play(random);
    random.mockImplementation(firstGoesLast);
    press("check-button");
    press("game-play-again-button");
    expect(placesOf([piece])).toEqual(["50px 110px"]);

    piece.setPointerCapture = () => {};
    const send = (type: string, x: number) =>
        piece.dispatchEvent(
            new MouseEvent(type, { bubbles: true, clientX: x, clientY: x }),
        );
    page.getBoundingClientRect = () => new DOMRect(0, 0, 600, 400);
    Object.defineProperty(page, "offsetWidth", { value: 600 });
    send("pointerdown", 100);
    send("pointermove", 300);
    expect(placesOf([piece]), "test setup: it moved").not.toEqual([
        "50px 110px",
    ]);
    send("pointerup", 300);

    expect(placesOf([piece])).toEqual(["50px 110px"]);
});

test("a piece that the page's language hides takes no part", () => {
    const options = makePage("pieces", column);
    options[1].classList.add("bloom-unused-in-lang");
    play(firstGoesLast);
    expect(placesOf(options)).toEqual(["50px 110px", "50px 60px", "50px 10px"]);
});

describe("the right answer", () => {
    test("is the same choice wherever it lands, and Show Answer selects it there", () => {
        const options = makePage("choices", column);
        play(lastGoesFirst(3));
        options[1].dispatchEvent(new MouseEvent("click", { bubbles: true }));
        press("check-button");
        expect(isShowing("correct")).toBe(true);

        press("game-play-again-button");
        options[2].dispatchEvent(new MouseEvent("click", { bubbles: true }));
        press("check-button");
        expect(isShowing("wrong")).toBe(true);
        press("show-correct-button");
        expect(
            options.map((o) => o.classList.contains("game-choice-selected")),
        ).toEqual([false, true, false]);
    });

    test("is as likely in any place as in another, the author's own included", () => {
        const options = makePage("choices", column.slice(0, 2));
        let stayed = 0;
        for (let i = 0; i < 1000; i++) {
            // Two orders, by the half of the range that the number is in.
            const placed = drawPlacesForOptions(
                options,
                () => (i + 0.5) / 1000,
            );
            if (placed[0].option === options[0]) stayed++;
        }
        expect(stayed).toBe(500);
    });
});

test("the choices are read aloud in the order in which they show", () => {
    const options = makePage("choices", column);
    options.forEach((option, i) => {
        option.innerHTML = `<div class="bloom-editable audio-sentence" id="text${i}">${i}</div>`;
    });
    const playAllAudio = vi
        .spyOn(narration, "playAllAudio")
        .mockImplementation(() => {});
    play(lastGoesFirst(3));

    playInitialElements(page, false);

    expect(playAllAudio.mock.calls[0][0].map((e) => e.id)).toEqual([
        "text2",
        "text0",
        "text1",
    ]);
});

test.each([
    [false, [10, 170, 340]],
    [true, [340, 170, 10]],
])(
    "a row of choices goes in the order that the page reads (right to left: %s)",
    (isRightToLeft, lefts) => {
        for (const width of [100, 120]) {
            const options = makePage("choices", [
                [10, 100, 100, 40],
                [170, 100, width, 40],
                [340, 100, 100, 40],
            ]);
            page.classList.toggle("game-page-rtl", isRightToLeft);
            const placed = drawPlacesForOptions(options, () => 0.999);
            expect(placed.map(({ place }) => parseFloat(place.x))).toEqual(
                lefts,
            );
        }
    },
);

describe("options of different sizes", () => {
    const draw = (options: HTMLElement[], random: () => number) => {
        drawPlacesForOptions(options, random).forEach(({ option, place }) => {
            option.style.left = place.x;
            option.style.top = place.y;
        });
        return placesOf(options);
    };

    test("in a column, a tall option pushes the ones below it down, with the author's gaps", () => {
        const options = makePage("choices", [
            [50, 10, 100, 40],
            [50, 60, 200, 40],
            [50, 110, 100, 90],
        ]);
        expect(draw(options, lastGoesFirst(3))).toEqual([
            "50px 110px",
            "50px 160px",
            "50px 10px",
        ]);
    });

    test("in a row, a wide option pushes the ones after it along", () => {
        const options = makePage("pieces", [
            [10, 50, 40, 60],
            [60, 50, 40, 60],
            [110, 50, 90, 60],
        ]);
        expect(draw(options, lastGoesFirst(3))).toEqual([
            "110px 50px",
            "160px 50px",
            "10px 50px",
        ]);
    });

    test("in a grid, an option is centered on its new place", () => {
        const options = makePage("pieces", [
            [50, 50, 100, 100],
            [250, 50, 60, 60],
            [50, 250, 100, 100],
            [250, 250, 100, 100],
        ]);
        expect(draw(options, lastGoesFirst(4))).toEqual([
            "230px 30px", // around the place of the small one
            "70px 270px",
            "250px 250px",
            "50px 50px",
        ]);
    });

    test("an order that would cover something else on the page is drawn again", () => {
        const options = makePage("pieces", [
            [50, 10, 40, 40],
            [50, 60, 200, 40],
        ]);
        // A picture to the right of the first, narrow piece.
        addElement([150, 10, 40, 40]);
        const swaps = () => 0;
        // The only other order puts the wide piece over the picture.
        expect(draw(options, swaps)).toEqual(["50px 10px", "50px 60px"]);
    });

    test("an order that would cover the Check button is drawn again", () => {
        const options = makePage("choices", [
            [50, 60, 500, 40],
            [50, 110, 100, 40],
        ]);
        // jsdom lays nothing out, so the page and the button say where they are, at a zoom of 2.
        const setLayout = (elt: HTMLElement, box: Box) =>
            (elt.getBoundingClientRect = () => new DOMRect(...box));
        Object.defineProperty(page, "offsetWidth", { value: 600 });
        Object.defineProperty(page, "offsetHeight", { value: 200 });
        setLayout(page, [20, 20, 1200, 400]);
        options.forEach((option) =>
            Object.defineProperty(option, "offsetParent", { value: page }),
        );
        const swaps = () => 0;
        expect(draw(options, swaps)).toEqual(["50px 110px", "50px 60px"]);

        setBox(options[0], [50, 60, 500, 40]);
        setBox(options[1], [50, 110, 100, 40]);
        // From 500 to 580 across, and from 115 to 155 down, in the page's own pixels.
        setLayout(
            page.querySelector<HTMLElement>(".check-button")!,
            [1020, 250, 160, 80],
        );
        expect(draw(options, swaps)).toEqual(["50px 60px", "50px 110px"]);
    });

    test("a column whose options overlap a little is still stacked, and overlaps no more", () => {
        const options = makePage("pieces", [
            [50, 10, 200, 42],
            [50, 50, 200, 42],
            [50, 90, 200, 90],
        ]);
        expect(draw(options, lastGoesFirst(3))).toEqual([
            "50px 98px",
            "50px 138px",
            "50px 10px",
        ]);
    });

    test("options lined up on the right stay so", () => {
        const options = makePage("pieces", [
            [400, 10, 100, 40],
            [200, 60, 300, 40],
        ]);
        expect(draw(options, () => 0)).toEqual(["400px 60px", "200px 10px"]);
    });

    // In a layout that is neither a column nor a row, as these are.
    const grid = (wide: number): Box[] => [
        [100, 100, 40, 40],
        [200, 80, 40, 100],
        [100, 170, wide, 40],
    ];
    test("an order in which one option would cover another is drawn again", () => {
        const options = makePage("pieces", grid(260));
        const random = vi.fn(firstGoesLast);
        // The wide one fits only at the bottom: anywhere else it covers a neighbor.
        random.mockReturnValueOnce(0).mockReturnValueOnce(0);
        const places = draw(options, random);
        expect(places[2]).toBe("100px 170px");
    });

    test("no option leaves the page", () => {
        const options = makePage("choices", [
            [40, 10, 60, 40],
            [300, 60, 200, 40],
        ]);
        // Centered on the first place, the wide one would start left of the page.
        expect(draw(options, () => 0)).toEqual(["40px 10px", "300px 60px"]);
    });

    test("the radio button of a choice has room beside a wide neighbor", () => {
        const boxes: Box[] = [
            [200, 100, 60, 40],
            [350, 80, 60, 80],
            [200, 200, 60, 40],
            [350, 200, 200, 40],
        ];
        // The wide one goes to the first place, where it reaches to 20 pixels from the next choice:
        // enough without radio buttons, but not for the 34 that one takes.
        const wideGoesFirst = lastGoesFirst(4);
        const cards = makePage("choices", boxes);
        page.setAttribute("data-show-choice-markers", "false");
        const withoutMarkers = draw(cards, wideGoesFirst);
        expect(withoutMarkers[3]).toBe("130px 100px");

        const radios = makePage("choices", boxes);
        expect(draw(radios, lastGoesFirst(4))).not.toEqual(withoutMarkers);
    });

    test("the radio button of a choice that reads from right to left takes its room at the right", () => {
        const drawWithWideChoiceFirst = (isRightToLeft: boolean) => {
            const choices = makePage("choices", [
                [50, 10, 100, 40],
                [50, 60, 200, 41],
            ]);
            // Beside the first place, 20 pixels from where the wide choice would reach.
            addElement([270, 10, 100, 40]);
            choices.forEach((choice) =>
                choice.classList.toggle("game-choice-rtl", isRightToLeft),
            );
            return draw(choices, firstGoesLast);
        };
        expect(drawWithWideChoiceFirst(false)).toEqual([
            "50px 61px",
            "50px 10px",
        ]);
        expect(drawWithWideChoiceFirst(true)).toEqual([
            "50px 10px",
            "50px 60px",
        ]);
    });

    test("options whose bubbles are drawn apart from them stay where they are", () => {
        const options = makePage("pieces", column);
        options[0].setAttribute("data-bubble", "{`style`:`ellipse`}");
        expect(draw(options, lastGoesFirst(3))).toEqual([
            "50px 10px",
            "50px 60px",
            "50px 110px",
        ]);
    });
});
