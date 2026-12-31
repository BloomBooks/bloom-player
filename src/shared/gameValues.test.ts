import { describe, expect, test } from "vitest";
import { getPointsFor } from "./gamePagePlay";
import { showValuesOnPage } from "./gameValues";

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
});
