import { afterEach, describe, expect, test, vi } from "vitest";
import {
    forgetGameScores,
    prepareGamePageForScore,
    recordRightAnswer,
    recordShowAnswer,
    recordWrongAnswer,
    startPlayingGamePage,
    stopPlayingGamePage,
} from "./gamePagePlay";
import {
    getScaleForGameScore,
    kPageWithGameScoreClass,
    setGameScoreWords,
} from "./gameScoreDisplay";

// What the score above a game page shows as pages of one score, and of another, are played through
// gamePagePlay.

const useEnglishWords = () =>
    setGameScoreWords(() => ({
        language: "en",
        sentence: "Score: {0} of {1}",
    }));
useEnglishWords();

afterEach(() => {
    forgetGameScores();
    useEnglishWords();
    document.body.innerHTML = "";
});

function makeGamePage(id: string, settings: object): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = `<div class="bloom-page Device16x9Landscape" id="${id}"></div>`;
    const page = wrapper.firstElementChild as HTMLElement;
    page.setAttribute("data-game-settings", JSON.stringify(settings));
    document.body.appendChild(wrapper);
    return page;
}

function playPage(id: string, settings: object): HTMLElement {
    const page = makeGamePage(id, settings);
    startPlayingGamePage(page, () => {});
    return page;
}

// The score shown above the page, or undefined when none is.
const shownScore = (page: HTMLElement) =>
    page.parentElement!.querySelector(".game-score-numbers")?.textContent ??
    undefined;

const pressPlayAgain = (page: HTMLElement) =>
    page.querySelector<HTMLElement>(".game-play-again-button")!.click();

describe("the score above a game page", () => {
    test("counts right and wrong answers and Show Answer across the pages of the score, and no others", () => {
        const first = playPage("first", { addScoreTo: "shapes" });
        const second = playPage("second", {
            addScoreTo: "shapes",
            allowTriesPerTask: 2,
        });
        const third = playPage("third", { addScoreTo: "shapes" });
        const other = playPage("other", { addScoreTo: "colors" });
        const shown = () => [first, second, third, other].map(shownScore);
        expect(shown()).toEqual(["0 / 0", "0 / 0", "0 / 0", "0 / 0"]);

        recordRightAnswer(first);
        expect(shown()).toEqual(["1 / 1", "1 / 1", "1 / 1", "0 / 0"]);

        // A wrong answer with a try left does not finish the page.
        recordWrongAnswer(second);
        expect(shown()).toEqual(["1 / 1", "1 / 1", "1 / 1", "0 / 0"]);
        recordWrongAnswer(second);
        expect(shown()).toEqual(["1 / 2", "1 / 2", "1 / 2", "0 / 0"]);

        recordShowAnswer(third);
        expect(shown()).toEqual(["1 / 3", "1 / 3", "1 / 3", "0 / 0"]);

        recordRightAnswer(other);
        expect(shown()).toEqual(["1 / 3", "1 / 3", "1 / 3", "1 / 1"]);
    });

    test("Play again returns the score to the start on every page of it, and on no others", () => {
        const first = playPage("first", { addScoreTo: "shapes" });
        const second = playPage("second", { addScoreTo: "shapes" });
        const other = playPage("other", { addScoreTo: "colors" });
        [first, second, other].forEach(recordRightAnswer);

        pressPlayAgain(second);

        expect([first, second, other].map(shownScore)).toEqual([
            "0 / 0",
            "0 / 0",
            "1 / 1",
        ]);
    });

    test("a page that the player turns to shows the score so far", () => {
        const first = playPage("first", { addScoreTo: "shapes" });
        recordRightAnswer(first);
        stopPlayingGamePage(first);

        expect(shownScore(playPage("second", { addScoreTo: "shapes" }))).toBe(
            "1 / 1",
        );
    });

    test("a page that adds to no score shows none and keeps its size", () => {
        const page = makeGamePage("plain", { allowTriesPerTask: 1 });
        prepareGamePageForScore(page, document);
        startPlayingGamePage(page, () => {});
        recordRightAnswer(page);

        expect(shownScore(page)).toBeUndefined();
        expect(getScaleForGameScore(page)).toBe(1);
    });

    test("ending play leaves nothing of the score around the page, and the page itself never changes", () => {
        const page = makeGamePage("first", { addScoreTo: "shapes" });
        const pageAtStart = page.outerHTML;
        const wrapperAtStart = page.parentElement!.innerHTML;
        startPlayingGamePage(page, () => {});
        expect(shownScore(page)).toBe("0 / 0");
        expect(getScaleForGameScore(page)).toBeLessThan(1);
        expect(page.outerHTML).toBe(pageAtStart);

        stopPlayingGamePage(page);

        expect(page.parentElement!.innerHTML).toBe(wrapperAtStart);
        expect(page.parentElement!.classList).not.toContain(
            kPageWithGameScoreClass,
        );
    });

    test("cleaning a detached copy of a page in play leaves the score on the page itself", () => {
        const page = playPage("first", { addScoreTo: "shapes" });

        stopPlayingGamePage(page.cloneNode(true) as HTMLElement);

        expect(shownScore(page)).toBe("0 / 0");
    });

    test("a page whose settings cannot be read shows no score", () => {
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});
        const page = makeGamePage("bad", { addScoreTo: 3 });
        prepareGamePageForScore(page, document);
        startPlayingGamePage(page, () => {});
        consoleError.mockRestore();

        expect(shownScore(page)).toBeUndefined();
        expect(getScaleForGameScore(page)).toBe(1);
    });

    test("a page prepared before play keeps the room for its score after play", () => {
        const page = makeGamePage("first", { addScoreTo: "shapes" });
        prepareGamePageForScore(page, document);
        const scale = getScaleForGameScore(page);
        expect(scale).toBeLessThan(1);

        startPlayingGamePage(page, () => {});
        stopPlayingGamePage(page);

        expect(getScaleForGameScore(page)).toBe(scale);
    });

    test("uses the digits and the words that the host gives", () => {
        setGameScoreWords(() => ({
            language: "ar-EG",
            sentence: "{1} played, {0} right",
        }));
        const page = playPage("first", { addScoreTo: "shapes" });
        recordShowAnswer(page);

        expect(shownScore(page)).toBe("٠ / ١");
        expect(
            page.parentElement!.querySelector(".game-score-words")!.textContent,
        ).toBe("١ played, ٠ right");
    });
});
