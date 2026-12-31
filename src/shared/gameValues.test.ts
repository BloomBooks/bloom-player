import { describe, expect, test, vi } from "vitest";
import { getPointsFor, getValuesOfLastGame } from "./gamePagePlay";
import { getOwnText, showValuesOnPage } from "./gameValues";

describe("getPointsFor", () => {
    test.each([
        ["anyTry", [1, 1, 1, 1], 1],
        ["firstTry", [1, 0, 0, 0], 1],
        ["fewerEachTry", [3, 2, 1, 1], 3],
    ] as const)("%s", (scoring, points, most) => {
        const results = [0, 1, 2, 3].map((wrong) =>
            getPointsFor(scoring, wrong),
        );
        expect(results.map((r) => r.points)).toEqual(points);
        expect(results.every((r) => r.most === most)).toBe(true);
    });
});

describe("showValuesOnPage", () => {
    const makePage = (html: string) => {
        const page = document.createElement("div");
        page.innerHTML = html;
        return page;
    };
    const values = (known: Record<string, string>) => ({
        getText: (name: string) => known[name],
        getLargest: () => undefined,
    });

    test("fills in the names it knows, leaves others, and can fill in again", () => {
        const page = makePage(
            '<div class="bloom-editable" lang="en"><p>{right} of { total }, {smile}</p></div>',
        );
        showValuesOnPage(page, values({ right: "2", total: "5" }));
        expect(page.textContent).toBe("2 of 5, {smile}");
        showValuesOnPage(page, values({ right: "3", total: "5" }));
        expect(page.textContent).toBe("3 of 5, {smile}");
    });

    test("a page in no game keeps its braces when no game has been played", () => {
        const page = makePage(
            '<div class="bloom-editable" lang="en"><p>{total}</p></div>',
        );
        showValuesOnPage(page, getValuesOfLastGame(page));
        expect(page.textContent).toBe("{total}");

        page.setAttribute("data-game", "a-game");
        showValuesOnPage(page, getValuesOfLastGame(page));
        expect(page.textContent).toBe("0");
    });

    test("repeats a picture that has not loaded yet", () => {
        const page = makePage(
            '<div data-repeat="points"><div class="bloom-imageContainer" data-background="star.svg"></div></div>',
        );
        const element = page.firstElementChild as HTMLElement;
        vi.spyOn(element, "clientWidth", "get").mockReturnValue(90);
        vi.spyOn(element, "clientHeight", "get").mockReturnValue(30);
        showValuesOnPage(page, values({ points: "2" }));
        // Bloom removes the preview when it saves the page, keeping the original picture.
        expect(
            element
                .querySelector(".repeated-pictures")!
                .classList.contains("bloom-ui"),
        ).toBe(true);
        expect(
            element.querySelectorAll(".repeated-pictures [style*='star.svg']")
                .length,
        ).toBe(2);
    });

    test("what every object has is no value", () => {
        expect(getOwnText({ right: 2 }, "right")).toBe("2");
        expect(getOwnText({ right: 2 }, "constructor")).toBeUndefined();
    });
});
