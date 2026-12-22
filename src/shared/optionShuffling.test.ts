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

// Random numbers that put `count` options in the author's order turned by one: the last option goes
// first. Each draw of an order takes count - 1 numbers.
const turnByOne = () => 0.999999;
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

    test("Try Again keeps the order, and Play again draws another", () => {
        const options = makePage(kind, column, {
            shuffleOptions: true,
            allowTriesPerTask: 2,
        });
        if (kind === "pieces") {
            const target = addElement([300, 10, 100, 40]);
            target.setAttribute("data-target-of", "piece0");
            // jsdom lays nothing out, so a piece never sits on its target; give the target a size.
            Object.defineProperty(target, "offsetWidth", { value: 100 });
        }
        const random = vi.fn(lastGoesFirst(3));
        play(random);
        const first = placesOf(options);
        const drawn = random.mock.calls.length;

        press("check-button");
        expect(isShowing("wrong"), "test setup: a wrong answer").toBe(true);
        press("try-again-button");
        expect(placesOf(options)).toEqual(first);
        expect(random).toHaveBeenCalledTimes(drawn);

        press("check-button");
        random.mockImplementation(turnByOne); // leaves each option in its own place
        press("game-play-again-button");
        expect(placesOf(options)).toEqual([
            "50px 10px",
            "50px 60px",
            "50px 110px",
        ]);
    });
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
