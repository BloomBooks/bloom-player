import { describe, expect, test } from "vitest";
import { readGamePageSettings } from "./gamePageSettings";

function pageWithSettings(json?: string): HTMLElement {
    const page = document.createElement("div");
    page.classList.add("bloom-page");
    if (json !== undefined) {
        page.setAttribute("data-game-settings", json);
    }
    return page;
}

describe("readGamePageSettings", () => {
    test("a page with no data-game-settings gets every default, and sets nothing", () => {
        expect(readGamePageSettings(pageWithSettings())).toEqual({
            allowTriesPerTask: undefined,
            tryAgainKeepsPlayersWork: false,
            offerShowAnswer: true,
            addScoreTo: undefined,
            keepPlayerOnPageUntilFinished: false,
            goToPageWhenFinished: undefined,
            shuffleOptions: false,
            showCheckButton: true,
            pageSetsAnySetting: false,
        });
    });

    test("each of the eight settings is read", () => {
        const settings = readGamePageSettings(
            pageWithSettings(
                JSON.stringify({
                    allowTriesPerTask: 2,
                    tryAgainKeepsPlayersWork: true,
                    offerShowAnswer: false,
                    addScoreTo: "vowels",
                    keepPlayerOnPageUntilFinished: true,
                    goToPageWhenFinished: "menu-page",
                    shuffleOptions: true,
                    showCheckButton: false,
                }),
            ),
        );
        expect(settings).toEqual({
            allowTriesPerTask: 2,
            tryAgainKeepsPlayersWork: true,
            offerShowAnswer: false,
            addScoreTo: "vowels",
            keepPlayerOnPageUntilFinished: true,
            goToPageWhenFinished: "menu-page",
            shuffleOptions: true,
            showCheckButton: false,
            pageSetsAnySetting: true,
        });
    });

    test("a setting named at its default still counts as set", () => {
        expect(
            readGamePageSettings(pageWithSettings('{"offerShowAnswer": true}'))
                .pageSetsAnySetting,
        ).toBe(true);
    });

    test("a page without Check that only shuffles its choices sets nothing, like the older games", () => {
        const sets = (json: string) =>
            readGamePageSettings(pageWithSettings(json)).pageSetsAnySetting;
        expect(sets('{"showCheckButton": false, "shuffleOptions": true}')).toBe(
            false,
        );
        expect(sets('{"shuffleOptions": true}')).toBe(true);
    });

    test("an empty object, or only settings of later work, sets nothing", () => {
        expect(
            readGamePageSettings(pageWithSettings("{}")).pageSetsAnySetting,
        ).toBe(false);
        const settings = readGamePageSettings(
            pageWithSettings(
                '{"showCheckButton": false, "setGame": {"beans": 3}, "shuffleTasks": true}',
            ),
        );
        expect(settings.pageSetsAnySetting).toBe(false);
        expect(settings.offerShowAnswer).toBe(true);
    });

    test.each([
        ["not JSON", "{allowTriesPerTask: 2}"],
        ["not an object", "[1, 2]"],
        ["null", "null"],
        ["tries of zero", '{"allowTriesPerTask": 0}'],
        ["a fraction of a try", '{"allowTriesPerTask": 1.5}'],
        ["tries as a string", '{"allowTriesPerTask": "2"}'],
        ["a boolean as a string", '{"tryAgainKeepsPlayersWork": "true"}'],
        ["offerShowAnswer as a number", '{"offerShowAnswer": 0}'],
        [
            "keepPlayerOnPageUntilFinished as null",
            '{"keepPlayerOnPageUntilFinished": null}',
        ],
        ["an empty score name", '{"addScoreTo": ""}'],
        ["a page id that is a number", '{"goToPageWhenFinished": 7}'],
    ])("a bad value throws: %s", (_, json) => {
        expect(() => readGamePageSettings(pageWithSettings(json))).toThrow(
            /data-game-settings/,
        );
    });
});
