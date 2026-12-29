import {
    afterAll,
    afterEach,
    beforeAll,
    describe,
    expect,
    test,
    vi,
} from "vitest";

// Playing media is mocked; the functions that only add or remove markup are the real ones.
vi.mock("./narration", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./narration")>()),
    cancelVideoFirstFramePriming: vi.fn(),
    playAllAudio: vi.fn(),
    playAllVideo: vi.fn(),
    showVideoFirstFrameWhenReady: vi.fn(),
    stopPlayAllVideoPlayback: vi.fn(),
    urlPrefix: () => "",
}));

import {
    findPiecesOn,
    prepareActivity,
    prepareDraggables,
    setReportPieceDropped,
    undoPrepareActivity,
} from "./dragActivityRuntime";

// The four marks that a game page can put on its targets and pieces (data-target-holds,
// data-target-count, data-target-accepts, data-drop-anywhere), and the hooks that a game's script
// uses (prepareDraggables, setReportPieceDropped, findPiecesOn).
//
// jsdom does no layout, so these tests take an element's offsets from its inline style, which is
// where the drag code puts them, and drag pieces by sending pointer events at a scale of 1.

const layoutProperties = [
    ["offsetLeft", "left"],
    ["offsetTop", "top"],
    ["offsetWidth", "width"],
    ["offsetHeight", "height"],
] as const;
const originalDescriptors = new Map<string, PropertyDescriptor | undefined>();
const originalSetPointerCapture = HTMLElement.prototype.setPointerCapture;
beforeAll(() => {
    for (const [property, styleName] of layoutProperties) {
        originalDescriptors.set(
            property,
            Object.getOwnPropertyDescriptor(HTMLElement.prototype, property),
        );
        Object.defineProperty(HTMLElement.prototype, property, {
            configurable: true,
            get(this: HTMLElement) {
                return parseFloat(this.style[styleName]) || 0;
            },
        });
    }
    HTMLElement.prototype.setPointerCapture = () => {};
});
afterAll(() => {
    for (const [property] of layoutProperties) {
        const descriptor = originalDescriptors.get(property);
        if (descriptor) {
            Object.defineProperty(HTMLElement.prototype, property, descriptor);
        }
    }
    HTMLElement.prototype.setPointerCapture = originalSetPointerCapture;
});

let page: HTMLElement;
afterEach(() => {
    setReportPieceDropped(() => {});
    if (page) undoPrepareActivity(page);
    document.body.innerHTML = "";
});

// Starts a game page 500px square with the given targets and pieces, its Check, Try Again and
// Show Answer buttons, and any game page settings, and prepares it for play.
function makePage(
    build: (add: (attributes: Record<string, string>) => HTMLElement) => void,
    settings?: object,
): HTMLElement {
    const wrapper = document.createElement("div");
    page = document.createElement("div");
    page.classList.add("bloom-page");
    page.id = "marks-page";
    page.setAttribute("data-activity", "drag-image-to-target");
    page.setAttribute("data-correct-sound", "none");
    page.setAttribute("data-wrong-sound", "none");
    if (settings) {
        page.setAttribute("data-game-settings", JSON.stringify(settings));
    }
    page.style.width = "500px";
    page.style.height = "500px";
    page.getBoundingClientRect = () =>
        ({ width: 500, height: 500, left: 0, top: 0 }) as DOMRect;
    wrapper.appendChild(page);
    document.body.appendChild(wrapper);
    build((attributes) => {
        const elt = document.createElement("div");
        for (const [name, value] of Object.entries(attributes)) {
            if (["left", "top", "width", "height"].includes(name)) {
                elt.style.setProperty(name, value);
            } else {
                elt.setAttribute(name, value);
            }
        }
        page.appendChild(elt);
        return elt;
    });
    for (const className of [
        "check-button",
        "try-again-button",
        "show-correct-button",
    ]) {
        const button = document.createElement("button");
        button.classList.add(className, "game-button");
        page.appendChild(button);
    }
    prepareActivity(page, () => {});
    return page;
}

// A 20px piece with this draggable id, starting at (x, y).
const piece = (id: string, x: number, y: number) => ({
    "data-draggable-id": id,
    left: `${x}px`,
    top: `${y}px`,
    width: "20px",
    height: "20px",
});

// A target of this id, 100px square at (x, y), with any marks.
const target = (
    id: string,
    x: number,
    y: number,
    marks: Record<string, string> = {},
) => ({
    "data-target-of": id,
    left: `${x}px`,
    top: `${y}px`,
    width: "100px",
    height: "100px",
    ...marks,
});

const pointer = (type: string, x: number, y: number) =>
    new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });

// Drags the piece so that its top left corner is let go at (x, y).
function dragPieceTo(dragged: HTMLElement, x: number, y: number) {
    const startX = dragged.offsetLeft + 1;
    const startY = dragged.offsetTop + 1;
    dragged.dispatchEvent(pointer("pointerdown", startX, startY));
    dragged.dispatchEvent(pointer("pointermove", x + 1, y + 1));
    dragged.dispatchEvent(pointer("pointerup", x + 1, y + 1));
}

const positionOf = (elt: HTMLElement) => [elt.offsetLeft, elt.offsetTop];

const clickButton = (className: string) =>
    page
        .querySelector<HTMLElement>(`.${className}`)!
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));

// Presses Check and says whether the answer was right, then Try Again; on a page whose settings keep
// the player's work, the pieces stay where they are for the next check.
const isAnswerRight = () => {
    clickButton("check-button");
    const right = page.parentElement!.classList.contains(
        "drag-activity-correct",
    );
    clickButton("try-again-button");
    return right;
};

function putAt(elt: HTMLElement, x: number, y: number) {
    elt.style.left = `${x}px`;
    elt.style.top = `${y}px`;
}

describe("a page with none of the marks", () => {
    test("a piece dropped on a target that holds one sends the earlier piece back, as before", () => {
        let first!: HTMLElement;
        let second!: HTMLElement;
        makePage((add) => {
            add(target("a", 200, 200));
            first = add(piece("a", 10, 10));
            second = add(piece("a", 10, 50));
        });

        dragPieceTo(first, 240, 240);
        expect(positionOf(first)).toEqual([240, 240]);
        dragPieceTo(second, 238, 238);

        expect(positionOf(second)).toEqual([240, 240]);
        expect(positionOf(first)).toEqual([10, 10]);
    });

    test("a piece let go away from every target goes back where it started", () => {
        let lone!: HTMLElement;
        makePage((add) => {
            add(target("a", 200, 200));
            lone = add(piece("a", 10, 10));
        });

        dragPieceTo(lone, 400, 20);

        expect(positionOf(lone)).toEqual([10, 10]);
    });
});

describe("a page without a Check button", () => {
    const has = (className: string) =>
        page.parentElement!.classList.contains(className);
    // Pieces a, b and c, and a target for each of these ids.
    function makeDropPage(
        targets: string[],
        settings = {},
        attributes: Record<string, string> = {},
    ): HTMLElement[] {
        const pieces: HTMLElement[] = [];
        makePage(
            (add) => {
                for (const [name, value] of Object.entries(attributes))
                    page.setAttribute(name, value);
                targets.forEach((id, i) => add(target(id, 120 * i, 200)));
                ["a", "b", "c"].forEach((id, i) =>
                    pieces.push(add(piece(id, 10 + 60 * i, 10))),
                );
            },
            { showCheckButton: false, ...settings },
        );
        return pieces;
    }

    test("one place: a wrong piece goes back and the reader can go on, and the right one finishes the page", () => {
        const [a, b] = makeDropPage(["a"]);
        expect(has("game-page-hides-check")).toBe(true);

        dragPieceTo(b, 40, 240);
        expect(positionOf(b)).toEqual([70, 10]);
        expect(has("drag-activity-wrong")).toBe(false);

        dragPieceTo(a, 40, 240);
        expect(positionOf(a)).toEqual([40, 240]);
        expect(has("drag-activity-correct")).toBe(true);

        dragPieceTo(b, 40, 240);
        expect(positionOf(b), "the page is over").toEqual([70, 10]);
    });

    test("one place and one try: the first piece dropped there ends the page", () => {
        const [a, b] = makeDropPage(["a"], { allowTriesPerTask: 1 });
        dragPieceTo(b, 300, 400);
        expect(
            has("drag-activity-wrong"),
            "a piece let go elsewhere is no answer",
        ).toBe(false);

        dragPieceTo(b, 40, 240);
        expect(has("drag-activity-wrong")).toBe(true);
        expect(positionOf(b), "the reader's answer shows").toEqual([40, 240]);
        dragPieceTo(a, 40, 240);
        expect(positionOf(a)).toEqual([10, 10]);

        clickButton("game-play-again-button");
        expect(positionOf(b)).toEqual([70, 10]);
        dragPieceTo(a, 40, 240);
        expect(has("drag-activity-correct")).toBe(true);
    });

    test("several places: each right piece stays, and the last one finishes the page", () => {
        const [a, b] = makeDropPage(["a", "b"]);
        dragPieceTo(a, 40, 240);
        expect(has("drag-activity-correct")).toBe(false);

        dragPieceTo(a, 300, 20);
        expect(positionOf(a), "a right piece stays").toEqual([40, 240]);
        dragPieceTo(b, 40, 240);
        expect(positionOf(b), "a wrong one goes back").toEqual([70, 10]);
        expect(positionOf(a), "and does not push out the right one").toEqual([
            40, 240,
        ]);

        dragPieceTo(b, 160, 240);
        expect(has("drag-activity-correct")).toBe(true);
    });

    test("a text piece is right where another with the same words belongs", () => {
        const pieces = makeDropPage(["a", "b"]);
        ["T", "T", "s"].forEach((words, i) => {
            pieces[i].innerHTML =
                `<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on">${words}</div></div>`;
        });
        dragPieceTo(pieces[2], 40, 240);
        expect(positionOf(pieces[2])).toEqual([130, 10]);
        dragPieceTo(pieces[1], 40, 240);
        dragPieceTo(pieces[0], 160, 240);
        expect(has("drag-activity-correct")).toBe(true);
    });

    test("a target that counts its pieces takes that many, and is then right", () => {
        const beans: HTMLElement[] = [];
        makePage(
            (add) => {
                const marks = {
                    "data-target-holds": "any",
                    "data-target-count": "2",
                };
                add(target("bean", 200, 200, marks));
                add(target("a", 350, 200));
                for (let i = 0; i < 3; i++)
                    beans.push(add(piece("bean", 10, 10 + 30 * i)));
                add(piece("a", 400, 10));
            },
            { showCheckButton: false },
        );
        beans.forEach((bean) => dragPieceTo(bean, 250, 250));
        expect(beans.map(positionOf)).toEqual([
            [200, 200],
            [220, 200],
            [10, 70],
        ]);
    });

    test("Order Words keeps its Check button", () => {
        makeDropPage(["a"], {}, { "data-activity": "drag-sort-sentence" });
        expect(has("game-page-hides-check")).toBe(false);
    });
});

describe("data-target-holds", () => {
    test("each piece dropped on the target goes to its next free place, and none goes back", () => {
        const beans: HTMLElement[] = [];
        makePage((add) => {
            add(target("bean", 200, 200, { "data-target-holds": "any" }));
            for (let i = 0; i < 3; i++)
                beans.push(add(piece("bean", 10, 10 + 30 * i)));
        });

        beans.forEach((bean) => dragPieceTo(bean, 250, 250));

        expect(beans.map(positionOf)).toEqual([
            [200, 200],
            [220, 200],
            [240, 200],
        ]);
    });

    test("places fill a row, then the next row", () => {
        const beans: HTMLElement[] = [];
        makePage((add) => {
            // 50px wide: two 20px places a row.
            add({
                ...target("bean", 200, 200, { "data-target-holds": "3" }),
                width: "50px",
            });
            for (let i = 0; i < 3; i++)
                beans.push(add(piece("bean", 10, 10 + 30 * i)));
        });

        beans.forEach((bean) => dragPieceTo(bean, 205, 205));

        expect(beans.map(positionOf)).toEqual([
            [200, 200],
            [220, 200],
            [200, 220],
        ]);
    });

    test("a full target takes the piece into its last place and sends the piece there back", () => {
        const beans: HTMLElement[] = [];
        makePage((add) => {
            add(target("bean", 200, 200, { "data-target-holds": "2" }));
            for (let i = 0; i < 3; i++)
                beans.push(add(piece("bean", 10, 10 + 30 * i)));
        });

        beans.forEach((bean) => dragPieceTo(bean, 250, 250));

        expect(beans.map(positionOf)).toEqual([
            [200, 200],
            [10, 40],
            [220, 200],
        ]);
    });

    test("Check is right when each of its pieces is anywhere on the target, and wrong when one is not", () => {
        const beans: HTMLElement[] = [];
        makePage(
            (add) => {
                add(target("bean", 200, 200, { "data-target-holds": "any" }));
                for (let i = 0; i < 2; i++)
                    beans.push(add(piece("bean", 10, 10 + 30 * i)));
            },
            { tryAgainKeepsPlayersWork: true },
        );
        dragPieceTo(beans[0], 250, 250);
        expect(isAnswerRight()).toBe(false);

        dragPieceTo(beans[1], 250, 250);
        expect(isAnswerRight()).toBe(true);
    });

    test("Show Answer puts the target's pieces in its places, which Check finds right", () => {
        const beans: HTMLElement[] = [];
        makePage(
            (add) => {
                add(target("bean", 200, 200, { "data-target-holds": "any" }));
                for (let i = 0; i < 2; i++)
                    beans.push(add(piece("bean", 10, 10 + 30 * i)));
            },
            { tryAgainKeepsPlayersWork: true },
        );

        clickButton("show-correct-button");

        expect(beans.map(positionOf)).toEqual([
            [200, 200],
            [220, 200],
        ]);
        expect(isAnswerRight()).toBe(true);
    });

    describe("on a page that reads from right to left", () => {
        const rightToLeftText = {
            class: "bloom-editable bloom-visibility-code-on bloom-content1",
            dir: "rtl",
        };

        test("the target lays its pieces out from its top right corner", () => {
            const pieces: HTMLElement[] = [];
            makePage((add) => {
                add(rightToLeftText);
                add(target("bean", 200, 200, { "data-target-holds": "any" }));
                for (const width of ["20px", "50px", "40px", "120px"])
                    pieces.push(add({ ...piece("bean", 10, 10), width }));
            });

            clickButton("show-correct-button");

            expect(pieces.map(positionOf)).toEqual([
                [280, 200],
                [230, 200],
                // A new row, since only 30px are left.
                [260, 220],
                // Wider than the target, so centered on it.
                [190, 240],
            ]);
        });

        test("pieces that the target did not lay out keep their order from the right", () => {
            const pieces: HTMLElement[] = [];
            makePage((add) => {
                add(rightToLeftText);
                add(target("bean", 200, 200, { "data-target-holds": "any" }));
                for (let i = 0; i < 3; i++)
                    pieces.push(add(piece("bean", 10, 10 + 30 * i)));
            });
            putAt(pieces[0], 210, 250);
            putAt(pieces[1], 260, 250);

            dragPieceTo(pieces[2], 240, 240);

            expect(pieces.map(positionOf)).toEqual([
                [260, 200],
                [280, 200],
                [240, 200],
            ]);
        });
    });

    test("a piece whose size cannot be found takes the whole target", () => {
        let bean!: HTMLElement;
        makePage((add) => {
            add(target("bean", 200, 200, { "data-target-holds": "any" }));
            bean = add({ ...piece("bean", 10, 10), width: "", height: "" });
        });

        clickButton("show-correct-button");

        expect(positionOf(bean)).toEqual([200, 200]);
    });

    test("Try Again puts every piece back where it started, though several share an id", () => {
        const beans: HTMLElement[] = [];
        makePage((add) => {
            add(target("bean", 200, 200, { "data-target-holds": "any" }));
            for (let i = 0; i < 3; i++)
                beans.push(add(piece("bean", 10, 10 + 30 * i)));
        });
        beans.forEach((bean) => dragPieceTo(bean, 250, 250));

        clickButton("check-button");
        clickButton("try-again-button");

        expect(beans.map(positionOf)).toEqual([
            [10, 10],
            [10, 40],
            [10, 70],
        ]);
    });

    test("pieces of different sizes never overlap, and a full target still holds only its number", () => {
        let bowl!: HTMLElement;
        let big1!: HTMLElement;
        let big2!: HTMLElement;
        let small!: HTMLElement;
        makePage((add) => {
            bowl = add(target("bean", 200, 200, { "data-target-holds": "2" }));
            big1 = add({ ...piece("bean", 10, 10), width: "40px" });
            big2 = add({ ...piece("bean", 10, 40), width: "40px" });
            small = add(piece("bean", 10, 70));
        });

        dragPieceTo(big1, 250, 250);
        dragPieceTo(big2, 250, 250);
        expect([big1, big2].map(positionOf)).toEqual([
            [200, 200],
            [240, 200],
        ]);
        dragPieceTo(small, 250, 250);

        expect(findPiecesOn(bowl)).toHaveLength(2);
        expect(findPiecesOn(bowl)).toContain(small);
    });

    test("a piece taller than the target is centred on it, and Check finds it there", () => {
        let tall!: HTMLElement;
        makePage(
            (add) => {
                add({
                    ...target("bean", 200, 200, { "data-target-holds": "any" }),
                    height: "50px",
                });
                tall = add({ ...piece("bean", 10, 10), height: "100px" });
            },
            { tryAgainKeepsPlayersWork: true },
        );

        dragPieceTo(tall, 205, 180);

        expect(positionOf(tall)).toEqual([200, 175]);
        expect(isAnswerRight()).toBe(true);
    });

    test("a narrow piece and a wide one both fit in a target that holds two, in either order", () => {
        for (const wideFirst of [true, false]) {
            let bowl!: HTMLElement;
            let wide!: HTMLElement;
            let narrow!: HTMLElement;
            makePage((add) => {
                bowl = add({
                    ...target("bean", 200, 200, { "data-target-holds": "2" }),
                    height: "20px",
                });
                wide = add({ ...piece("bean", 10, 10), width: "60px" });
                narrow = add(piece("bean", 10, 40));
            });

            const order = wideFirst ? [wide, narrow] : [narrow, wide];
            order.forEach((bean) => dragPieceTo(bean, 230, 200));

            expect(findPiecesOn(bowl)).toHaveLength(2);
            expect(
                Math.abs(wide.offsetLeft - narrow.offsetLeft),
            ).toBeGreaterThanOrEqual(wideFirst ? 60 : 20);
            undoPrepareActivity(page);
        }
    });

    test("Show Answer fits a narrow piece beside a wide one", () => {
        let bowl!: HTMLElement;
        makePage((add) => {
            bowl = add({
                ...target("bean", 200, 200, {
                    "data-target-holds": "2",
                    "data-target-count": "2",
                }),
                height: "20px",
            });
            add({ ...piece("bean", 10, 10), width: "60px" });
            add(piece("bean", 10, 40));
        });

        clickButton("show-correct-button");

        expect(findPiecesOn(bowl)).toHaveLength(2);
    });

    test("a full target replaces the piece in its last place, whatever order the pieces came in", () => {
        let a!: HTMLElement;
        let b!: HTMLElement;
        let c!: HTMLElement;
        makePage((add) => {
            add(target("bean", 200, 200, { "data-target-holds": "2" }));
            a = add(piece("bean", 10, 10));
            b = add(piece("bean", 10, 40));
            c = add(piece("bean", 10, 70));
        });
        dragPieceTo(b, 250, 250);
        dragPieceTo(a, 250, 250);
        expect([b, a].map(positionOf), "test setup").toEqual([
            [200, 200],
            [220, 200],
        ]);

        dragPieceTo(c, 250, 250);

        expect([a, b, c].map(positionOf)).toEqual([
            [10, 10],
            [200, 200],
            [220, 200],
        ]);
    });

    test("a tall piece that replaces a small one in a full target is still on the target", () => {
        let bowl!: HTMLElement;
        let tall!: HTMLElement;
        const small: HTMLElement[] = [];
        makePage((add) => {
            bowl = add({
                ...target("bean", 200, 200, { "data-target-holds": "2" }),
                height: "20px",
            });
            for (let i = 0; i < 2; i++)
                small.push(add(piece("bean", 10, 10 + 30 * i)));
            tall = add({ ...piece("bean", 400, 10), height: "60px" });
        });
        small.forEach((bean) => dragPieceTo(bean, 230, 200));

        dragPieceTo(tall, 230, 180);

        expect(findPiecesOn(bowl)).toHaveLength(2);
        expect(findPiecesOn(bowl)).toContain(tall);
    });

    test("a drop never sends back a piece of a neighbouring target", () => {
        let wide!: HTMLElement;
        let small!: HTMLElement;
        makePage((add) => {
            add({
                ...target("big", 200, 200, { "data-target-holds": "any" }),
                height: "20px",
            });
            add({
                ...target("small", 305, 200, { "data-target-holds": "any" }),
                width: "20px",
                height: "20px",
            });
            wide = add({ ...piece("big", 10, 10), width: "140px" });
            small = add(piece("small", 10, 40));
        });

        dragPieceTo(wide, 190, 200);
        dragPieceTo(small, 305, 200);
        dragPieceTo(wide, 190, 200);

        expect(positionOf(wide)).toEqual([180, 200]);
        expect(positionOf(small)).toEqual([305, 200]);
    });

    test("a piece wider than the room left in its row starts the next row, below the tallest piece", () => {
        let tall!: HTMLElement;
        let wide!: HTMLElement;
        makePage((add) => {
            add({
                ...target("bean", 200, 200, { "data-target-holds": "any" }),
                width: "50px",
            });
            tall = add({ ...piece("bean", 10, 10), height: "30px" });
            wide = add({ ...piece("bean", 10, 50), width: "40px" });
        });

        dragPieceTo(tall, 205, 205);
        dragPieceTo(wide, 205, 205);

        expect([tall, wide].map(positionOf)).toEqual([
            [200, 200],
            [200, 230],
        ]);
    });

    test("pieces that do not fit go on below the target, and still count as on it", () => {
        let bowl!: HTMLElement;
        const beans: HTMLElement[] = [];
        makePage(
            (add) => {
                bowl = add({
                    ...target("bean", 200, 200, {
                        "data-target-holds": "any",
                        "data-target-count": "3",
                    }),
                    width: "40px",
                    height: "20px",
                });
                for (let i = 0; i < 3; i++)
                    beans.push(add(piece("bean", 10, 10 + 30 * i)));
            },
            { tryAgainKeepsPlayersWork: true },
        );

        beans.forEach((bean) => dragPieceTo(bean, 205, 200));

        expect(positionOf(beans[2])).toEqual([200, 220]);
        expect(findPiecesOn(bowl)).toHaveLength(3);
        expect(isAnswerRight()).toBe(true);
    });

    test("Check finds a piece that overflowed a target with no count right", () => {
        const beans: HTMLElement[] = [];
        makePage(
            (add) => {
                add({
                    ...target("bean", 200, 200, { "data-target-holds": "any" }),
                    width: "40px",
                    height: "20px",
                });
                for (let i = 0; i < 3; i++)
                    beans.push(add(piece("bean", 10, 10 + 30 * i)));
            },
            { tryAgainKeepsPlayersWork: true },
        );

        beans.forEach((bean) => dragPieceTo(bean, 205, 200));

        expect(positionOf(beans[2])).toEqual([200, 220]);
        expect(isAnswerRight()).toBe(true);
    });

    test("a piece that overflowed onto the target below is on its own target only", () => {
        let upper!: HTMLElement;
        let lower!: HTMLElement;
        const beans: HTMLElement[] = [];
        makePage((add) => {
            upper = add({
                ...target("bean", 200, 200, { "data-target-holds": "any" }),
                width: "40px",
                height: "20px",
            });
            lower = add({
                ...target("pea", 200, 220, {
                    "data-target-holds": "any",
                    "data-target-count": "0",
                }),
                width: "40px",
                height: "20px",
            });
            for (let i = 0; i < 3; i++)
                beans.push(add(piece("bean", 10, 10 + 30 * i)));
        });

        beans.forEach((bean) => dragPieceTo(bean, 205, 200));

        expect(positionOf(beans[2])).toEqual([200, 220]);
        expect(findPiecesOn(upper)).toHaveLength(3);
        expect(findPiecesOn(lower)).toHaveLength(0);
    });

    test("a piece that would overflow past the bottom of the page stops at its edge, and still counts", () => {
        let bowl!: HTMLElement;
        const beans: HTMLElement[] = [];
        makePage((add) => {
            bowl = add({
                ...target("bean", 200, 470, { "data-target-holds": "any" }),
                width: "40px",
                height: "20px",
            });
            for (let i = 0; i < 3; i++)
                beans.push(add(piece("bean", 10, 10 + 30 * i)));
        });

        beans.forEach((bean) => dragPieceTo(bean, 205, 470));

        expect(positionOf(beans[2])).toEqual([200, 480]);
        expect(findPiecesOn(bowl)).toHaveLength(3);
    });

    test("a full target near the page's edge replaces the piece that came last in its layout", () => {
        // Devin's example on PR 474: the tall third piece stops at the page's edge, above the
        // second piece, but it is still the last piece in the target's layout.
        const pieces: HTMLElement[] = [];
        makePage((add) => {
            add({
                ...target("bean", 200, 450, { "data-target-holds": "3" }),
                width: "20px",
                height: "20px",
            });
            pieces.push(add(piece("bean", 10, 10)));
            pieces.push(add(piece("bean", 10, 40)));
            pieces.push(add({ ...piece("bean", 10, 70), height: "50px" }));
            pieces.push(add(piece("bean", 10, 130)));
        });
        dragPieceTo(pieces[0], 200, 450);
        dragPieceTo(pieces[1], 200, 450);
        // The tall piece's middle must be over the target.
        dragPieceTo(pieces[2], 200, 435);
        expect(positionOf(pieces[2]), "test setup").toEqual([200, 450]);

        dragPieceTo(pieces[3], 200, 450);

        expect(positionOf(pieces[2])).toEqual([10, 70]);
        expect(positionOf(pieces[1])).toEqual([200, 470]);
    });

    test("a piece that the page's edge put on another target's place stays when that target is filled", () => {
        // Devin's example on PR 474.
        const beans: HTMLElement[] = [];
        let pea!: HTMLElement;
        makePage((add) => {
            add({
                ...target("bean", 200, 450, { "data-target-holds": "any" }),
                width: "20px",
                height: "20px",
            });
            add({ ...target("pea", 200, 480), width: "20px", height: "20px" });
            for (let i = 0; i < 3; i++)
                beans.push(add(piece("bean", 10, 10 + 30 * i)));
            pea = add(piece("pea", 10, 100));
        });
        beans.forEach((bean) => dragPieceTo(bean, 200, 450));
        expect(positionOf(beans[2]), "test setup").toEqual([200, 480]);

        dragPieceTo(pea, 200, 480);

        expect(positionOf(pea)).toEqual([200, 480]);
        expect(positionOf(beans[2])).toEqual([200, 480]);
    });

    test("a piece dragged from a target's overflow onto its own target, at the same place, is right there", () => {
        // Devin's example on PR 474: the pea overflows the bowl exactly onto the pea's own target.
        const beans: HTMLElement[] = [];
        let pea!: HTMLElement;
        makePage(
            (add) => {
                add({
                    ...target("bean", 200, 450, { "data-target-holds": "any" }),
                    width: "20px",
                    height: "20px",
                });
                add({
                    ...target("pea", 200, 480),
                    width: "20px",
                    height: "20px",
                });
                for (let i = 0; i < 2; i++)
                    beans.push(add(piece("bean", 10, 10 + 30 * i)));
                pea = add(piece("pea", 10, 100));
            },
            { tryAgainKeepsPlayersWork: true },
        );
        [...beans, pea].forEach((p) => dragPieceTo(p, 200, 450));
        expect(positionOf(pea), "test setup").toEqual([200, 480]);

        dragPieceTo(pea, 200, 480);

        expect(positionOf(pea)).toEqual([200, 480]);
        expect(isAnswerRight()).toBe(true);
    });

    test("a piece that Try Again puts back where it had overflowed a target is no longer on it", () => {
        // Devin's example on PR 474: the third bean starts where the bowl puts it when it overflows.
        makePage((add) => {
            add({
                ...target("bean", 200, 200, {
                    "data-target-holds": "any",
                    "data-target-count": "1",
                }),
                width: "40px",
                height: "20px",
            });
            add(piece("bean", 10, 10));
            add(piece("bean", 10, 40));
            add(piece("bean", 200, 220));
        });
        const beans = Array.from(
            page.querySelectorAll<HTMLElement>("[data-draggable-id]"),
        );
        beans.forEach((bean) => dragPieceTo(bean, 205, 200));
        expect(positionOf(beans[2]), "test setup").toEqual([200, 220]);
        expect(isAnswerRight(), "three beans").toBe(false);

        expect(isAnswerRight(), "no beans, after Try Again").toBe(false);
    });

    test("a full target takes a piece of any size in place of its last one", () => {
        // Devin's example on PR 474: a 100px square target that holds three, with a 60×80, a 30×40
        // and a 30×20 piece in it, takes a 20×60 piece in place of the 30×20 one.
        let bowl!: HTMLElement;
        const pieces: HTMLElement[] = [];
        let incoming!: HTMLElement;
        makePage((add) => {
            bowl = add(target("bean", 200, 200, { "data-target-holds": "3" }));
            for (const [width, height] of [
                [60, 80],
                [30, 40],
                [30, 20],
            ]) {
                pieces.push(
                    add({
                        ...piece("bean", 10, 10 + 90 * pieces.length),
                        width: `${width}px`,
                        height: `${height}px`,
                    }),
                );
            }
            incoming = add({
                ...piece("bean", 400, 10),
                width: "20px",
                height: "60px",
            });
        });
        pieces.forEach((p) => dragPieceTo(p, 220, 220));

        dragPieceTo(incoming, 220, 220);

        expect(findPiecesOn(bowl)).toHaveLength(3);
        expect(findPiecesOn(bowl)).toContain(incoming);
        expect(positionOf(pieces[2])).toEqual([10, 190]);
    });

    test("a full target takes a piece that stays where it is dropped, and holds no more than its number", () => {
        // Devin's example on PR 474: two 50×40 pieces in a 100×40 target that holds and counts two,
        // then a 60×40 piece of the same id with data-drop-anywhere.
        let bowl!: HTMLElement;
        const halves: HTMLElement[] = [];
        let incoming!: HTMLElement;
        makePage(
            (add) => {
                bowl = add({
                    ...target("bean", 200, 200, {
                        "data-target-holds": "2",
                        "data-target-count": "2",
                    }),
                    height: "40px",
                });
                for (let i = 0; i < 2; i++)
                    halves.push(
                        add({
                            ...piece("bean", 10, 10 + 50 * i),
                            width: "50px",
                            height: "40px",
                        }),
                    );
                incoming = add({
                    ...piece("bean", 400, 10),
                    width: "60px",
                    height: "40px",
                    "data-drop-anywhere": "",
                });
            },
            { tryAgainKeepsPlayersWork: true },
        );
        halves.forEach((half) => dragPieceTo(half, 220, 200));

        dragPieceTo(incoming, 220, 200);

        expect(findPiecesOn(bowl)).toHaveLength(2);
        expect(findPiecesOn(bowl)).toContain(incoming);
        expect(isAnswerRight()).toBe(true);
    });

    test("the next drop fills the room that a piece dragged away left", () => {
        const beans: HTMLElement[] = [];
        makePage((add) => {
            add(target("bean", 200, 200, { "data-target-holds": "any" }));
            for (let i = 0; i < 3; i++)
                beans.push(add(piece("bean", 10, 10 + 30 * i)));
        });
        beans.slice(0, 2).forEach((bean) => dragPieceTo(bean, 250, 250));
        dragPieceTo(beans[0], 400, 400);

        dragPieceTo(beans[2], 250, 250);

        expect([beans[1], beans[2]].map(positionOf)).toEqual([
            [200, 200],
            [220, 200],
        ]);
    });

    test("a drop that the listener refuses leaves the target's other pieces where they were", () => {
        const beans: HTMLElement[] = [];
        makePage((add) => {
            add(target("bean", 200, 200, { "data-target-holds": "any" }));
            for (let i = 0; i < 3; i++)
                beans.push(add(piece("bean", 10, 10 + 30 * i)));
        });
        beans.slice(0, 2).forEach((bean) => dragPieceTo(bean, 250, 250));
        dragPieceTo(beans[0], 400, 400);
        setReportPieceDropped(() => false);

        dragPieceTo(beans[2], 250, 250);

        expect(beans.map(positionOf)).toEqual([
            [10, 10],
            [220, 200],
            [10, 70],
        ]);
    });

    test("a target that no piece belongs to still takes pieces", () => {
        let bean!: HTMLElement;
        makePage((add) => {
            add(target("tray", 200, 200, { "data-target-holds": "any" }));
            add(target("bean", 350, 350));
            bean = add(piece("bean", 10, 10));
        });

        dragPieceTo(bean, 250, 250);

        expect(positionOf(bean)).toEqual([200, 200]);
    });

    test("a target that the page's language hides, with its piece, asks nothing of the player", () => {
        makePage((add) => {
            add({
                ...target("letter", 200, 200, {
                    "data-target-holds": "any",
                    "data-target-count": "1",
                }),
                width: "0px",
                height: "0px",
            });
            add({ ...piece("letter", 10, 10), width: "0px", height: "0px" });
        });

        expect(isAnswerRight()).toBe(true);
    });
});

describe("data-target-count", () => {
    // Try Again keeps the player's work, so that a test can check, add a piece and check again.
    function makeBowlPage(count: number) {
        const beans: HTMLElement[] = [];
        let pebble!: HTMLElement;
        makePage(
            (add) => {
                add(
                    target("bean", 200, 200, {
                        "data-target-holds": "any",
                        "data-target-count": String(count),
                    }),
                );
                for (let i = 0; i < 5; i++)
                    beans.push(add(piece("bean", 10, 10 + 30 * i)));
                pebble = add(piece("pebble", 400, 10));
            },
            { tryAgainKeepsPlayersWork: true },
        );
        return { beans, pebble };
    }

    test("Check is right when the target holds that many of its pieces, and wrong with one more", () => {
        const { beans } = makeBowlPage(3);
        beans.slice(0, 3).forEach((bean, i) => putAt(bean, 200 + 20 * i, 200));
        expect(isAnswerRight()).toBe(true);

        putAt(beans[3], 260, 200);
        expect(isAnswerRight()).toBe(false);
    });

    test("one piece too few is wrong", () => {
        const { beans } = makeBowlPage(3);
        beans.slice(0, 2).forEach((bean, i) => putAt(bean, 200 + 20 * i, 200));

        expect(isAnswerRight()).toBe(false);
    });

    test("pieces with another id do not count", () => {
        const { beans, pebble } = makeBowlPage(3);
        beans.slice(0, 2).forEach((bean, i) => putAt(bean, 200 + 20 * i, 200));
        putAt(pebble, 240, 200);
        expect(isAnswerRight()).toBe(false);

        putAt(beans[2], 260, 200);
        expect(isAnswerRight()).toBe(true);
    });

    test("Show Answer puts that many of the target's pieces into it, and leaves the rest", () => {
        const { beans } = makeBowlPage(3);

        clickButton("show-correct-button");

        expect(beans.map(positionOf)).toEqual([
            [200, 200],
            [220, 200],
            [240, 200],
            [10, 100],
            [10, 130],
        ]);
    });
});

describe("several targets with one id", () => {
    // Four places in a row that ask for a capital, a small letter, a capital and a small letter, as in
    // the book Mayúsculas y minúsculas, and any more pieces.
    const placeX = [0, 110, 220, 330];
    const middle = (place: number) => [placeX[place] + 40, 240] as const;
    function makeLetterPage(
        ids: string[],
        settings: object = { tryAgainKeepsPlayersWork: true },
        marks: Record<string, string> = {},
    ): HTMLElement[] {
        const pieces: HTMLElement[] = [];
        makePage((add) => {
            ["capital", "small", "capital", "small"].forEach((id, i) =>
                add(target(id, placeX[i], 200, marks)),
            );
            ids.forEach((id, i) =>
                pieces.push(add(piece(id, 10 + 60 * i, 10))),
            );
        }, settings);
        return pieces;
    }
    const letters = ["capital", "small", "capital", "small"]; // T, s, N, r

    test.each([
        ["T s N r", [0, 1, 2, 3], true],
        ["N s T r", [2, 1, 0, 3], true],
        ["T r N s", [0, 3, 2, 1], true],
        ["N r T s", [2, 3, 0, 1], true],
        ["s T N r", [1, 0, 2, 3], false],
        ["T s N and an empty place", [0, 1, 2], false],
    ])("%s: %j in the places is %s", (_answer, inPlaces, isRight) => {
        const pieces = makeLetterPage(letters);
        inPlaces.forEach((letter, place) =>
            dragPieceTo(pieces[letter], ...middle(place)),
        );
        expect(isAnswerRight()).toBe(isRight);
    });

    test("a piece that is not needed may stay where it started", () => {
        const pieces = makeLetterPage([...letters, "capital"]);
        [4, 1, 2, 3].forEach((letter, place) =>
            dragPieceTo(pieces[letter], ...middle(place)),
        );
        expect(isAnswerRight()).toBe(true);
    });

    test("a wrong piece in one of the places is wrong, though a right one is left over", () => {
        const pieces = makeLetterPage([...letters, "capital", "comma"]);
        [5, 1, 2, 3].forEach((letter, place) =>
            dragPieceTo(pieces[letter], ...middle(place)),
        );
        expect(isAnswerRight()).toBe(false);
    });

    test("each place holds one piece, and sends the earlier one back", () => {
        const pieces = makeLetterPage(letters);
        dragPieceTo(pieces[0], ...middle(2));
        dragPieceTo(pieces[2], ...middle(2));
        expect(positionOf(pieces[2])).toEqual(middle(2));
        expect(positionOf(pieces[0])).toEqual([10, 10]);
    });

    test("Show Answer puts one piece in each place and leaves the others where they started", () => {
        const pieces = makeLetterPage([...letters, "capital"]);
        dragPieceTo(pieces[4], ...middle(1));
        clickButton("check-button");
        clickButton("show-correct-button");
        expect(pieces.map(positionOf)).toEqual([
            middle(0),
            middle(1),
            middle(2),
            middle(3),
            [250, 10],
        ]);
    });

    test("Try Again puts every piece back, unless the page keeps the player's work", () => {
        let pieces = makeLetterPage(letters, {});
        dragPieceTo(pieces[0], ...middle(2));
        expect(isAnswerRight()).toBe(false);
        expect(positionOf(pieces[0])).toEqual([10, 10]);
        undoPrepareActivity(page);

        pieces = makeLetterPage(letters);
        dragPieceTo(pieces[0], ...middle(2));
        expect(isAnswerRight()).toBe(false);
        expect(positionOf(pieces[0])).toEqual(middle(2));
    });

    test("each place shows the shadow of a piece of its own", () => {
        makePage((add) => {
            page.setAttribute("data-show-answers-in-targets", "true");
            ["capital", "small", "capital", "small"].forEach((id, i) =>
                add(target(id, placeX[i], 200)),
            );
            letters.forEach((id, i) => {
                add(piece(id, 10 + 60 * i, 10)).textContent = "TsNr"[i];
            });
        });
        const shadows = () =>
            Array.from(page.querySelectorAll("[data-target-of]")).map(
                (place) => place.textContent,
            );
        expect(shadows()).toEqual(["T", "s", "N", "r"]);
    });

    test("a text piece with the same words will do", () => {
        // A piece that is right nowhere, but says T, as a right one does.
        const pieces = makeLetterPage([...letters, "spare"]);
        ["T", "s", "N", "r", "T"].forEach((words, i) => {
            pieces[i].innerHTML =
                `<div class="bloom-translationGroup"><div class="bloom-editable">${words}</div></div>`;
        });
        [4, 1, 2, 3].forEach((letter, place) =>
            dragPieceTo(pieces[letter], ...middle(place)),
        );
        expect(isAnswerRight()).toBe(true);
    });

    test("a text piece with no words does not stand in for a picture", () => {
        // The pieces with the ids of the places are pictures.
        const pieces = makeLetterPage([...letters, "spare"]);
        pieces[4].innerHTML = `<div class="bloom-translationGroup"></div>`;
        [4, 1, 2, 3].forEach((letter, place) =>
            dragPieceTo(pieces[letter], ...middle(place)),
        );
        expect(isAnswerRight()).toBe(false);
    });

    test("every place takes a piece, though there are fewer pieces than places", () => {
        const [capital] = makeLetterPage(["capital"]);
        dragPieceTo(capital, ...middle(2));
        expect(positionOf(capital)).toEqual(middle(2));
    });

    test.each([
        ["with no marks", {}],
        ["that hold one", { "data-target-holds": "1" }],
        [
            "that hold and count one",
            { "data-target-holds": "1", "data-target-count": "1" },
        ],
    ])(
        "places %s ask nothing when the page's language hides them and their pieces",
        (_marks, marks) => {
            const keep = { tryAgainKeepsPlayersWork: true };
            const pieces = makeLetterPage(letters, keep, marks);
            const places =
                page.querySelectorAll<HTMLElement>("[data-target-of]");
            // Hidden elements have no size and no place.
            [pieces[2], places[2]].forEach((elt) =>
                elt.removeAttribute("style"),
            );
            dragPieceTo(pieces[1], ...middle(3));
            dragPieceTo(pieces[3], ...middle(1));
            expect(isAnswerRight()).toBe(false);
            dragPieceTo(pieces[0], ...middle(0));
            expect(isAnswerRight()).toBe(true);
        },
    );

    describe("that hold one piece and count it", () => {
        test("let a piece that is not needed stay where it started", () => {
            const keep = { tryAgainKeepsPlayersWork: true };
            const ids = [...letters, "capital"];
            const pieces = makeLetterPage(ids, keep, holdsOne);
            [4, 1, 2, 3].forEach((letter, place) =>
                dragPieceTo(pieces[letter], ...middle(place)),
            );
            expect(isAnswerRight()).toBe(true);
        });

        const holdsOne = { "data-target-holds": "1", "data-target-count": "1" };

        test("are judged and shown like the others", () => {
            const keep = { tryAgainKeepsPlayersWork: true };
            const pieces = makeLetterPage(letters, keep, holdsOne);
            [2, 3, 0, 1].forEach((letter, place) =>
                dragPieceTo(pieces[letter], ...middle(place)),
            );
            expect(isAnswerRight()).toBe(true);
            dragPieceTo(pieces[0], ...middle(1));
            expect(isAnswerRight()).toBe(false);

            clickButton("check-button");
            clickButton("show-correct-button");
            const places = Array.from(
                page.querySelectorAll<HTMLElement>("[data-target-of]"),
            );
            expect(places.map(findPiecesOn)).toEqual(pieces.map((p) => [p]));
        });
    });

    test("that hold any number, with no count, ask for every piece on some one of them", () => {
        const keep = { tryAgainKeepsPlayersWork: true };
        const pieces = makeLetterPage(letters, keep, {
            "data-target-holds": "any",
        });
        dragPieceTo(pieces[0], ...middle(2));
        dragPieceTo(pieces[1], ...middle(3));
        dragPieceTo(pieces[3], ...middle(1));
        expect(isAnswerRight()).toBe(false);
        dragPieceTo(pieces[2], ...middle(2));
        expect(isAnswerRight()).toBe(true);
    });
});

describe("data-target-accepts", () => {
    test("a piece snaps only to a target that accepts its id", () => {
        let apple!: HTMLElement;
        let rock!: HTMLElement;
        makePage((add) => {
            add(
                target("apple", 200, 200, {
                    "data-target-accepts": "apple pear",
                }),
            );
            apple = add(piece("apple", 10, 10));
            rock = add(piece("rock", 10, 50));
        });

        dragPieceTo(rock, 240, 240);
        expect(positionOf(rock)).toEqual([10, 50]);

        dragPieceTo(apple, 240, 240);
        expect(positionOf(apple)).toEqual([240, 240]);
    });

    test("a target that accepts pieces that it is not the target of takes them", () => {
        let pear!: HTMLElement;
        makePage((add) => {
            add(
                target("apple", 200, 200, {
                    "data-target-accepts": "apple pear",
                }),
            );
            add(piece("apple", 10, 10));
            pear = add(piece("pear", 10, 50));
        });

        dragPieceTo(pear, 240, 240);

        expect(positionOf(pear)).toEqual([240, 240]);
    });
});

describe("data-drop-anywhere", () => {
    test("a piece with the mark stays where it is let go, and Try Again puts it back", () => {
        let leaf!: HTMLElement;
        makePage((add) => {
            add(target("leaf", 200, 200));
            leaf = add({ ...piece("leaf", 10, 10), "data-drop-anywhere": "" });
        });

        dragPieceTo(leaf, 400, 20);
        expect(positionOf(leaf)).toEqual([400, 20]);

        clickButton("check-button");
        clickButton("try-again-button");
        expect(positionOf(leaf)).toEqual([10, 10]);
    });

    test("a piece dropped on another away from every target sends neither back", () => {
        let first!: HTMLElement;
        let second!: HTMLElement;
        makePage((add) => {
            add(target("leaf", 200, 200));
            first = add({ ...piece("leaf", 10, 10), "data-drop-anywhere": "" });
            second = add({
                ...piece("leaf", 10, 50),
                "data-drop-anywhere": "",
            });
        });

        dragPieceTo(first, 400, 20);
        dragPieceTo(second, 400, 20);

        expect([first, second].map(positionOf)).toEqual([
            [400, 20],
            [400, 20],
        ]);
    });
});

describe("hooks for scripts", () => {
    test("a piece added after the page was prepared can be dragged once prepareDraggables runs again", () => {
        makePage((add) => {
            add(target("a", 200, 200));
            add(piece("a", 10, 10));
        });
        const added = document.createElement("div");
        Object.entries(piece("a", 10, 100)).forEach(([name, value]) =>
            name === "data-draggable-id"
                ? added.setAttribute(name, value)
                : added.style.setProperty(name, value),
        );
        page.appendChild(added);

        dragPieceTo(added, 240, 240);
        expect(positionOf(added)).toEqual([10, 100]);

        prepareDraggables(page);
        dragPieceTo(added, 240, 240);
        expect(positionOf(added)).toEqual([240, 240]);
        dragPieceTo(added, 400, 400);
        expect(positionOf(added)).toEqual([10, 100]);
    });

    test("the drop listener hears the piece and the target it snapped to, or no target", () => {
        let bowl!: HTMLElement;
        let bean!: HTMLElement;
        makePage((add) => {
            bowl = add(target("bean", 200, 200));
            bean = add(piece("bean", 10, 10));
        });
        const heard = vi.fn();
        setReportPieceDropped(heard);

        dragPieceTo(bean, 240, 240);
        dragPieceTo(bean, 400, 400);

        expect(heard.mock.calls).toEqual([
            [bean, bowl],
            [bean, undefined],
        ]);
    });

    test("a tap on a piece is not a drop", () => {
        let bean!: HTMLElement;
        makePage((add) => {
            add(target("bean", 200, 200));
            bean = add(piece("bean", 10, 10));
        });
        dragPieceTo(bean, 240, 240);
        const heard = vi.fn();
        setReportPieceDropped(heard);

        bean.dispatchEvent(pointer("pointerdown", 241, 241));
        bean.dispatchEvent(pointer("pointerup", 241, 241));

        expect(heard).not.toHaveBeenCalled();
        expect(positionOf(bean)).toEqual([240, 240]);
    });

    test("the drop listener hears of a drop once a piece that it replaced has gone back", () => {
        let bowl!: HTMLElement;
        let first!: HTMLElement;
        let second!: HTMLElement;
        makePage((add) => {
            bowl = add(target("a", 200, 200));
            first = add(piece("a", 10, 10));
            second = add(piece("a", 10, 50));
        });
        dragPieceTo(first, 240, 240);
        let piecesOnBowl: HTMLElement[] = [];
        setReportPieceDropped(() => {
            piecesOnBowl = findPiecesOn(bowl);
        });

        dragPieceTo(second, 240, 240);

        expect(piecesOnBowl).toEqual([second]);
    });

    test("a piece added later goes back to its own start on Try Again, and the others to theirs", () => {
        const beans: HTMLElement[] = [];
        makePage((add) => {
            add(target("bean", 200, 200, { "data-target-holds": "any" }));
            for (let i = 0; i < 2; i++)
                beans.push(add(piece("bean", 10, 10 + 30 * i)));
        });
        // Added before the others, with the same id.
        const added = document.createElement("div");
        added.setAttribute("data-draggable-id", "bean");
        Object.entries(piece("bean", 100, 10)).forEach(
            ([name, value]) =>
                name !== "data-draggable-id" &&
                added.style.setProperty(name, value),
        );
        page.insertBefore(added, page.firstChild);
        prepareDraggables(page);
        [added, ...beans].forEach((bean) => dragPieceTo(bean, 250, 250));

        clickButton("check-button");
        clickButton("try-again-button");

        expect([added, ...beans].map(positionOf)).toEqual([
            [100, 10],
            [10, 10],
            [10, 40],
        ]);
    });

    test("a drop that the listener refuses sends the piece back and brings back a piece it replaced", () => {
        let first!: HTMLElement;
        let second!: HTMLElement;
        makePage((add) => {
            add(target("a", 200, 200));
            first = add(piece("a", 10, 10));
            second = add(piece("a", 10, 50));
        });
        dragPieceTo(first, 240, 240);
        setReportPieceDropped((dropped) => dropped !== second);

        dragPieceTo(second, 240, 240);

        expect(positionOf(second)).toEqual([10, 50]);
        expect(positionOf(first)).toEqual([240, 240]);
    });

    test("findPiecesOn lists exactly the pieces on a target", () => {
        let bowl!: HTMLElement;
        const beans: HTMLElement[] = [];
        makePage((add) => {
            bowl = add(
                target("bean", 200, 200, { "data-target-holds": "any" }),
            );
            add(target("other", 350, 350));
            for (let i = 0; i < 4; i++)
                beans.push(add(piece("bean", 10, 10 + 30 * i)));
        });
        putAt(beans[0], 200, 200);
        putAt(beans[1], 280, 280);
        putAt(beans[2], 360, 360);

        expect(findPiecesOn(bowl)).toEqual([beans[0], beans[1]]);
    });
});

describe("a finger on a piece", () => {
    const isPrevented = (elt: HTMLElement, type: string) =>
        !elt.dispatchEvent(
            new Event(type, { bubbles: true, cancelable: true }),
        );

    test("its moves are prevented while the page is played, but its touch is not, so that a tap gives a click", () => {
        let only!: HTMLElement;
        makePage((add) => {
            add(target("a", 200, 200));
            only = add(piece("a", 10, 10));
        });
        expect(isPrevented(only, "touchmove")).toBe(true);
        expect(isPrevented(only, "touchstart")).toBe(false);

        undoPrepareActivity(page);

        expect(isPrevented(only, "touchmove")).toBe(false);
    });
});
