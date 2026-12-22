import { afterEach, beforeAll, afterAll, describe, expect, test } from "vitest";
import { prepareActivity, undoPrepareActivity } from "./dragActivityRuntime";
import { getDirectionOfPage } from "./gamePageDirection";

// Game pages that read from right to left. Nothing around these pages has a direction, as in the Play
// tab of Bloom's editor. jsdom works out no direction from a dir attribute, so these tests go by the
// attribute; e2e/rtl-game-pages.spec.ts has the real styles.

const box = (dir: "rtl" | "ltr" | undefined, classes = "", words = "") =>
    `<div class="bloom-editable bloom-visibility-code-on ${classes}" lang="xx"${dir ? ` dir="${dir}"` : ""}><p>${words}</p></div>`;
const choice = (content: string) =>
    `<div class="bloom-canvas-element game-choice">${content}</div>`;

let page: HTMLElement;
afterEach(() => {
    if (page) undoPrepareActivity(page);
    document.body.innerHTML = "";
});

function makePage(content: string, activity = "multiple-choice") {
    document.body.innerHTML = `<div class="drag-activity-play">
        <div class="bloom-page" id="direction-page" data-activity="${activity}"
            data-correct-sound="none" data-wrong-sound="none"
            data-game-settings='{"offerShowAnswer":true}'>
            ${content}
            <button class="check-button game-button"></button>
            <button class="try-again-button game-button"></button>
            <button class="show-correct-button game-button"></button>
        </div></div>`;
    page = document.getElementById("direction-page")!;
    return page;
}
const play = () => prepareActivity(page, () => {});
const click = (className: string) =>
    page
        .querySelector(`.${className}`)!
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));

describe("the direction of a page", () => {
    test.each([
        ["its text", box("rtl", "bloom-content1"), "rtl"],
        [
            "the book's first language, though text in another comes first",
            box("ltr", "bloom-contentNational1") + box("rtl", "bloom-content1"),
            "rtl",
        ],
        [
            "the text that shows, not a hidden translation",
            `<div class="bloom-editable" dir="rtl"></div>` + box(undefined),
            "ltr",
        ],
        ["left to right when it has no text", "", "ltr"],
    ])("is that of %s", (_, content, expected) => {
        expect(getDirectionOfPage(makePage(content))).toBe(expected);
    });

    test("is that of what is around it when it has no text", () => {
        makePage("").parentElement!.setAttribute("dir", "rtl");
        expect(getDirectionOfPage(page)).toBe("rtl");
    });
});

describe("the choices of a Multiple Choice page", () => {
    const sides = () =>
        Array.from(page.querySelectorAll(".game-choice")).map((c) =>
            c.classList.contains("game-choice-rtl"),
        );

    test("each go by their own text, and a picture by the page", () => {
        makePage(
            box("rtl", "bloom-content1") +
                choice(box("rtl")) +
                choice(box("ltr")) +
                choice("<img>"),
        );
        play();
        expect(page.classList.contains("game-page-rtl")).toBe(true);
        expect(sides()).toEqual([true, false, true]);
    });

    test("have no mark on a left-to-right page", () => {
        makePage(
            box(undefined, "bloom-content1") +
                choice(box(undefined)) +
                choice("<img>"),
        );
        play();
        expect(page.classList.contains("game-page-rtl")).toBe(false);
        expect(sides()).toEqual([false, false]);
    });

    test("lose the marks when play ends", () => {
        makePage(box("rtl", "bloom-content1") + choice(box("rtl")));
        const before = page.outerHTML;
        play();
        // Bloom saves a copy of the page during play.
        const copy = page.cloneNode(true) as HTMLElement;
        undoPrepareActivity(copy);
        expect(copy.innerHTML + copy.className).not.toContain("-rtl");
        undoPrepareActivity(page);
        expect(page.outerHTML).toBe(before);
    });
});

test.each(["rtl", "ltr"] as const)(
    "Next and Play again go in the direction of a page that reads %s, whatever is around it",
    (dir) => {
        makePage(box(dir, "bloom-content1") + choice("<img>"));
        page.parentElement!.setAttribute("dir", dir === "rtl" ? "ltr" : "rtl");
        play();
        click("show-correct-button");
        expect(
            page.querySelector(".game-finished-buttons")!.getAttribute("dir"),
        ).toBe(dir);
    },
);

describe("Order Words", () => {
    const wordsBox = () =>
        page.querySelector<HTMLElement>(".drag-item-random-sentence")!;
    const words = () =>
        Array.from(
            wordsBox().querySelectorAll<HTMLElement>(".drag-item-order-word"),
        ).filter((w) => w.style.display !== "none");
    const makeSentence = (dir: "rtl" | "ltr") =>
        makePage(
            `<div class="drag-item-order-sentence">${box(dir, "bloom-content1", "one two three")}</div>`,
            "drag-sort-sentence",
        );

    test.each(["rtl", "ltr"] as const)(
        "lays its words in the direction of a %s sentence, whatever the page is in",
        (dir) => {
            makeSentence(dir);
            const other = dir === "rtl" ? "ltr" : "rtl";
            page.parentElement!.setAttribute("dir", other);
            play();
            expect(wordsBox().getAttribute("dir")).toBe(dir);
            click("show-correct-button");
            expect(wordsBox().getAttribute("dir")).toBe(dir);
        },
    );

    describe("a word let go beyond the last one goes to the end", () => {
        const originalCapture = HTMLElement.prototype.setPointerCapture;
        const originalRelease = HTMLElement.prototype.releasePointerCapture;
        beforeAll(() => {
            HTMLElement.prototype.setPointerCapture = () => {};
            HTMLElement.prototype.releasePointerCapture = () => {};
        });
        afterAll(() => {
            HTMLElement.prototype.setPointerCapture = originalCapture;
            HTMLElement.prototype.releasePointerCapture = originalRelease;
        });

        test.each([
            ["rtl", "left", 5, true],
            ["rtl", "right", 395, false],
            ["ltr", "right", 395, true],
            ["ltr", "left", 5, false],
        ] as const)("%s, to the %s", async (dir, _side, x, goesToEnd) => {
            makeSentence(dir);
            play();
            page.getBoundingClientRect = () =>
                ({ width: 0, height: 0, left: 0, top: 0 }) as DOMRect;
            // Three words of 100px between 50 and 350.
            words().forEach((word, i) => {
                const left = dir === "rtl" ? 250 - 100 * i : 50 + 100 * i;
                word.getBoundingClientRect = () =>
                    ({
                        left,
                        right: left + 100,
                        top: 10,
                        bottom: 40,
                    }) as DOMRect;
            });
            const first = words()[0];
            const send = (type: string, clientX: number) =>
                first.dispatchEvent(
                    new MouseEvent(type, {
                        bubbles: true,
                        button: 0,
                        clientX,
                        clientY: 20,
                    }),
                );
            send("pointerdown", dir === "rtl" ? 300 : 100);
            send("pointermove", x);
            // The other words slide for 200ms, during which a move does nothing.
            await new Promise((resolve) => setTimeout(resolve, 300));
            send("pointerup", x);
            expect(words().indexOf(first)).toBe(goesToEnd ? 2 : 0);
        });
    });
});
