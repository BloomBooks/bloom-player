import { beforeEach, describe, expect, test } from "vitest";
import {
    choosePlace,
    formatButtonsPlace,
    getButtonsOf,
    getButtonsPlace,
    getRowBox,
    parseButtonsPlace,
    placeGameButtons,
    placeRow,
} from "./gameButtonsPlace";

const kPage = { width: 800, height: 400 };
const kCheck = { width: 50, height: 36 };
const at = (left: number, top: number) => ({ left, top, ...kCheck });

describe("the place that the author chooses", () => {
    test.each([
        ["at the right", at(740, 354), "right 1.25% bottom 2.5%"],
        ["at the left", at(20, 10), "left 2.5% top 2.5%"],
        ["in the middle", at(375, 180), "center 50% top 45%"],
        ["below the middle", at(400, 200), "center 53.13% bottom 41%"],
    ])("%s", (_, box, expected) => {
        expect(formatButtonsPlace(choosePlace(box, kPage, 50))).toBe(expected);
    });

    test("leaves room for the longest words, and stays on the page", () => {
        // 300 pixels of words, growing from where the row stands.
        const place = (left: number, top: number) => {
            const chosen = choosePlace(at(left, top), kPage, 300);
            const box = getRowBox(chosen, { width: 300, height: 36 }, kPage);
            expect(box.left).toBeGreaterThanOrEqual(0);
            expect(box.left + box.width).toBeLessThanOrEqual(800);
            expect(box.top).toBeGreaterThanOrEqual(0);
            expect(box.top + box.height).toBeLessThanOrEqual(400);
            return chosen.side;
        };
        expect(place(-500, -90)).toBe("left");
        expect(place(5000, 900)).toBe("right");
        expect(place(300, 10)).toBe("center");
        // A page that is narrower than the words has them in its middle.
        expect(
            choosePlace(at(100, 10), { width: 250, height: 400 }, 300),
        ).toMatchObject({ side: "center", along: 50 });
    });

    test("goes by steps from the side, or from the middle", () => {
        expect(choosePlace(at(713, 303), kPage, 50, 10)).toMatchObject({
            along: (40 / 800) * 100,
            away: (60 / 400) * 100,
        });
        expect(choosePlace(at(378, 303), kPage, 50, 10).along).toBe(50);
    });

    test("is read as it is written, and anything else is no place", () => {
        const value = "center 53.13% bottom 41%";
        expect(formatButtonsPlace(parseButtonsPlace(value)!)).toBe(value);
        for (const bad of [null, "", "left 10px top 1%", "middle 1% top 1%"]) {
            expect(parseButtonsPlace(bad)).toBeUndefined();
        }
    });
});

let page: HTMLElement;
const buttons = ["check", "try-again", "show-correct"];
const find = (name: string) =>
    page.querySelector<HTMLElement>(`.${name}-button`)!;
beforeEach(() => {
    document.body.innerHTML = `<div><div class="bloom-page"><div class="marginBox">
        <button class="check-button game-button" style="right: 10px; bottom: 10px"></button>
        <button class="try-again-button game-button" style="right: 130px; bottom: 10px"></button>
        <button class="show-correct-button game-button" style="right: 70px; bottom: 10px"></button>
    </div></div></div>`;
    page = document.querySelector<HTMLElement>(".bloom-page")!;
});

describe("the buttons that a reader can get", () => {
    const kFinished = ["playAgain", "next"];
    test.each([
        ["{}", ["check"], ["tryAgain", "showAnswer"], []],
        ['{"offerShowAnswer":false}', ["check"], ["tryAgain"], kFinished],
        ['{"allowTriesPerTask":1}', ["check"], kFinished, kFinished],
        ['{"showCheckButton":false}', [], [], []],
        [
            '{"showCheckButton":false,"allowTriesPerTask":2}',
            [],
            kFinished,
            kFinished,
        ],
        ["not JSON", ["check"], ["tryAgain", "showAnswer"], []],
    ])("settings %s", (settings, start, wrong, correct) => {
        page.setAttribute("data-game-settings", settings);
        expect(getButtonsOf(page, "start")).toEqual(start);
        expect(getButtonsOf(page, "wrong")).toEqual(wrong);
        expect(getButtonsOf(page, "correct")).toEqual(correct);
    });

    test("a script that shows no Wrong screen brings nothing there, on the last try neither", () => {
        page.setAttribute("data-game-script", "x.js");
        page.setAttribute(
            "data-game-settings",
            '{"showResultScreens":false,"allowTriesPerTask":1}',
        );
        expect(getButtonsOf(page, "wrong")).toEqual([]);
        expect(getButtonsOf(page, "correct")).toEqual(kFinished);
    });

    test("a script that finishes the page brings Next, and one that judges nothing brings none", () => {
        page.setAttribute("data-game-script", "x.js");
        expect(getButtonsOf(page, "correct")).toEqual(kFinished);
        page.setAttribute("data-game-script-uses", "theme judges-nothing");
        expect(getButtonsOf(page, "start")).toEqual([]);
        expect(getButtonsOf(page, "wrong")).toEqual([]);
    });
});

describe("placing the buttons of a page", () => {
    test("a page whose buttons nobody moved is not touched", () => {
        const before = page.outerHTML;
        placeGameButtons(page, true);
        placeGameButtons(page, false);
        expect(page.outerHTML).toBe(before);
        expect(placeRow(document.createElement("div"), page, "wrong")).toBe(
            false,
        );
    });

    const styleOf = (name: string) => {
        const { left, right, top, bottom } = find(name).style;
        return [left, right, top, bottom].join(" | ");
    };

    test("all of them go where the page says, Try Again before Show Answer", () => {
        page.setAttribute("data-game-buttons", "left 5% top 10%");
        placeGameButtons(page, false);
        expect(buttons.map(styleOf)).toEqual([
            "5% | auto | 10% | auto",
            "5% | auto | 10% | auto",
            "calc(5% + 60px) | auto | 10% | auto",
        ]);
        page.setAttribute("data-game-buttons", "right 5% bottom 10%");
        placeGameButtons(page, false);
        expect(buttons.map(styleOf)).toEqual([
            "auto | 5% | auto | 10%",
            "auto | calc(5% + 60px) | auto | 10%",
            "auto | 5% | auto | 10%",
        ]);
    });

    test("a wrong answer can have a place of its own, and Check stays where it was", () => {
        page.setAttribute("data-game-buttons-wrong", "center 50% top 10%");
        placeGameButtons(page, false);
        expect(buttons.map(styleOf)).toEqual([
            " | 10px |  | 10px",
            "calc(50% - 55px) | auto | 10% | auto",
            "calc(50% + 5px) | auto | 10% | auto",
        ]);
        expect(getButtonsPlace(page, "correct")).toBeUndefined();
    });

    test("without Show Answer, Try Again stands at the place itself", () => {
        page.setAttribute("data-game-buttons", "right 5% bottom 10%");
        page.setAttribute("data-game-settings", '{"offerShowAnswer":false}');
        placeGameButtons(page, false);
        expect(styleOf("try-again")).toBe("auto | 5% | auto | 10%");
    });

    test("in play, a page that reads from right to left has Try Again at the right, and what is saved has not", () => {
        page.setAttribute("data-game-buttons", "right 5% bottom 10%");
        find("check").insertAdjacentHTML(
            "beforebegin",
            '<div class="bloom-editable bloom-visibility-code-on" dir="rtl" style="direction: rtl">א</div>',
        );
        placeGameButtons(page, true);
        expect(styleOf("try-again")).toBe("auto | 5% | auto | 10%");
        placeGameButtons(page, false);
        expect(styleOf("show-correct")).toBe("auto | 5% | auto | 10%");
    });
});
