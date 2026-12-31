import { afterEach, describe, expect, test, vi } from "vitest";
import {
    forgetGameScores,
    getTotalsOfScore,
    isPlayerKeptOnPage,
    recordRightAnswer,
    recordShowAnswer,
    recordWrongAnswer,
    startScoreAgainForLinkTo,
    startScoreOfGameAgain,
    setReportGamePageChange,
    showNextButton,
    startPlayingGamePage,
    stopPlayingGamePage,
} from "./gamePagePlay";

// These tests play pages through gamePagePlay alone, as dragActivityRuntime.ts
// does: they start a page, report its answers, and press the buttons that it adds.

afterEach(() => {
    setReportGamePageChange(() => {});
    document.body.innerHTML = "";
});

// A game page inside the wrapper that the players put around a page, with the given settings.
function makeGamePage(id: string, settings?: object): HTMLElement {
    const wrapper = document.createElement("div");
    const page = document.createElement("div");
    page.classList.add("bloom-page");
    page.id = id;
    if (settings) {
        page.setAttribute("data-game-settings", JSON.stringify(settings));
    }
    wrapper.appendChild(page);
    document.body.appendChild(wrapper);
    return page;
}

const click = (element: HTMLElement) =>
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));

function pressPlayAgain(page: HTMLElement) {
    const button = page.querySelector<HTMLElement>(".game-play-again-button");
    expect(button).not.toBeNull();
    click(button!);
}

const isFinished = (page: HTMLElement) =>
    page.parentElement!.classList.contains("game-page-finished");

test.each([
    ["shows no result", "", "20%"],
    ["shows Correct", "drag-activity-correct", "20%"],
    ["shows Wrong", "drag-activity-wrong", "30%"],
])(
    "Next of a page that %s stands where the author put it on that tab",
    (_, screen, top) => {
        const page = makeGamePage("scripted-page");
        page.innerHTML = '<button class="check-button game-button"></button>';
        page.setAttribute("data-game-buttons", "left 5% top 10%");
        page.setAttribute("data-game-buttons-correct", "left 5% top 20%");
        page.setAttribute("data-game-buttons-wrong", "left 5% top 30%");
        if (screen) page.parentElement!.classList.add(screen);
        startPlayingGamePage(page, () => {});
        showNextButton(page, () => {});
        const row = page.querySelector<HTMLElement>(".game-finished-buttons")!;
        expect(row.querySelector(".game-next-button")).not.toBeNull();
        expect(row.style.top).toBe(top);
    },
);

describe("keepPlayerOnPageUntilFinished", () => {
    test("keeps the player on the page until a right answer finishes it", () => {
        const page = makeGamePage("kept-page", {
            keepPlayerOnPageUntilFinished: true,
        });
        startPlayingGamePage(page, () => {});
        expect(isPlayerKeptOnPage(page)).toBe(true);

        recordWrongAnswer(page);
        expect(isPlayerKeptOnPage(page)).toBe(true);

        recordRightAnswer(page);
        expect(isPlayerKeptOnPage(page)).toBe(false);
    });

    test("lets the player go after Show Answer, and after the last try", () => {
        const shown = makeGamePage("shown-page", {
            keepPlayerOnPageUntilFinished: true,
        });
        startPlayingGamePage(shown, () => {});
        recordShowAnswer(shown);
        expect(isPlayerKeptOnPage(shown)).toBe(false);

        const limited = makeGamePage("limited-page", {
            keepPlayerOnPageUntilFinished: true,
            allowTriesPerTask: 2,
        });
        startPlayingGamePage(limited, () => {});
        recordWrongAnswer(limited);
        expect(isPlayerKeptOnPage(limited)).toBe(true);
        recordWrongAnswer(limited);
        expect(isPlayerKeptOnPage(limited)).toBe(false);
    });

    test("Play again keeps the player on the page again", () => {
        const page = makeGamePage("replayed-page", {
            keepPlayerOnPageUntilFinished: true,
        });
        startPlayingGamePage(page, () => {});
        recordRightAnswer(page);

        pressPlayAgain(page);

        expect(isPlayerKeptOnPage(page)).toBe(true);
    });

    test("a page without the setting, or one that is not being played, keeps nobody", () => {
        const plain = makeGamePage("plain-page");
        startPlayingGamePage(plain, () => {});
        expect(isPlayerKeptOnPage(plain)).toBe(false);

        const otherSettings = makeGamePage("other-settings-page", {
            allowTriesPerTask: 3,
        });
        startPlayingGamePage(otherSettings, () => {});
        expect(isPlayerKeptOnPage(otherSettings)).toBe(false);

        const stopped = makeGamePage("stopped-page", {
            keepPlayerOnPageUntilFinished: true,
        });
        startPlayingGamePage(stopped, () => {});
        stopPlayingGamePage(stopped);
        expect(isPlayerKeptOnPage(stopped)).toBe(false);

        const neverPlayed = makeGamePage("never-played-page", {
            keepPlayerOnPageUntilFinished: true,
        });
        expect(isPlayerKeptOnPage(neverPlayed)).toBe(false);
    });

    test("the host hears when a page starts, finishes, is played again and stops", () => {
        const heard = vi.fn();
        setReportGamePageChange(heard);
        const page = makeGamePage("heard-page", {
            keepPlayerOnPageUntilFinished: true,
        });

        startPlayingGamePage(page, () => {});
        expect(heard).toHaveBeenCalledTimes(1);
        recordWrongAnswer(page);
        expect(heard).toHaveBeenCalledTimes(1);
        recordRightAnswer(page);
        expect(heard).toHaveBeenCalledTimes(2);
        pressPlayAgain(page);
        expect(heard).toHaveBeenCalledTimes(3);
        stopPlayingGamePage(page);
        expect(heard).toHaveBeenCalledTimes(4);
        // Stopping a page that is not being played tells nobody anything.
        stopPlayingGamePage(page);
        expect(heard).toHaveBeenCalledTimes(4);
        expect(heard.mock.calls.every(([p]) => p === page)).toBe(true);
    });
});

describe("addScoreTo", () => {
    test("pages that name the same score add their answers to it", () => {
        const first = makeGamePage("score-a-1", { addScoreTo: "quiz A" });
        const second = makeGamePage("score-a-2", { addScoreTo: "quiz A" });
        const third = makeGamePage("score-a-3", {
            addScoreTo: "quiz A",
            allowTriesPerTask: 1,
        });
        startPlayingGamePage(first, () => {});
        startPlayingGamePage(second, () => {});
        startPlayingGamePage(third, () => {});
        expect(getTotalsOfScore("quiz A")).toEqual({
            tasksPlayed: 0,
            tasksRight: 0,
        });

        // A right answer after a wrong one still counts as right.
        recordWrongAnswer(first);
        recordRightAnswer(first);
        recordShowAnswer(second);
        recordWrongAnswer(third);

        expect(getTotalsOfScore("quiz A")).toEqual({
            tasksPlayed: 3,
            tasksRight: 1,
        });
    });

    test("Play again on one page of a score starts every page of it again, and the score", () => {
        const putBackFirst = vi.fn();
        const putBackSecond = vi.fn();
        const first = makeGamePage("score-b-1", { addScoreTo: "quiz B" });
        const second = makeGamePage("score-b-2", { addScoreTo: "quiz B" });
        startPlayingGamePage(first, putBackFirst);
        startPlayingGamePage(second, putBackSecond);
        recordRightAnswer(first);
        recordRightAnswer(second);

        pressPlayAgain(second);

        expect(putBackFirst).toHaveBeenCalledTimes(1);
        expect(putBackSecond).toHaveBeenCalledTimes(1);
        expect(isFinished(first)).toBe(false);
        expect(isFinished(second)).toBe(false);
        expect(first.querySelector(".game-play-again-button")).toBeNull();
        expect(getTotalsOfScore("quiz B")).toEqual({
            tasksPlayed: 0,
            tasksRight: 0,
        });
        // A page that was played again finishes again, and adds to the fresh score.
        recordRightAnswer(first);
        expect(getTotalsOfScore("quiz B")).toEqual({
            tasksPlayed: 1,
            tasksRight: 1,
        });
    });

    test("a page of a score that the player left and came back to counts once until Play again", () => {
        const putBack = vi.fn();
        const page = makeGamePage("score-c-1", { addScoreTo: "quiz C" });
        startPlayingGamePage(page, putBack);
        recordShowAnswer(page);
        stopPlayingGamePage(page);

        startPlayingGamePage(page, putBack);
        recordRightAnswer(page);
        expect(getTotalsOfScore("quiz C")).toEqual({
            tasksPlayed: 1,
            tasksRight: 0,
        });

        pressPlayAgain(page);
        recordRightAnswer(page);
        expect(getTotalsOfScore("quiz C")).toEqual({
            tasksPlayed: 1,
            tasksRight: 1,
        });
    });

    test("a page with no addScoreTo keeps its own, and Play again on it leaves other pages alone", () => {
        const putBackScored = vi.fn();
        const putBackLoner = vi.fn();
        const scored = makeGamePage("score-d-1", { addScoreTo: "quiz D" });
        const loner = makeGamePage("loner", { allowTriesPerTask: 1 });
        startPlayingGamePage(scored, putBackScored);
        startPlayingGamePage(loner, putBackLoner);
        recordRightAnswer(scored);
        recordWrongAnswer(loner);

        pressPlayAgain(loner);

        expect(putBackLoner).toHaveBeenCalledTimes(1);
        expect(putBackScored).not.toHaveBeenCalled();
        expect(isFinished(scored)).toBe(true);
        expect(getTotalsOfScore("quiz D")).toEqual({
            tasksPlayed: 1,
            tasksRight: 1,
        });
    });

    test("scores with different names are separate", () => {
        const putBackE = vi.fn();
        const inE = makeGamePage("score-e-1", { addScoreTo: "quiz E" });
        const inF = makeGamePage("score-f-1", { addScoreTo: "quiz F" });
        startPlayingGamePage(inE, putBackE);
        startPlayingGamePage(inF, () => {});
        recordRightAnswer(inE);
        recordShowAnswer(inF);

        pressPlayAgain(inF);

        expect(putBackE).not.toHaveBeenCalled();
        expect(getTotalsOfScore("quiz E")).toEqual({
            tasksPlayed: 1,
            tasksRight: 1,
        });
        expect(getTotalsOfScore("quiz F")).toEqual({
            tasksPlayed: 0,
            tasksRight: 0,
        });
    });

    test("a page that stopped being played is not started again by Play again on another page of its score", () => {
        const putBackLeft = vi.fn();
        const left = makeGamePage("score-g-1", { addScoreTo: "quiz G" });
        const shown = makeGamePage("score-g-2", { addScoreTo: "quiz G" });
        startPlayingGamePage(left, putBackLeft);
        recordRightAnswer(left);
        stopPlayingGamePage(left);
        startPlayingGamePage(shown, () => {});
        recordRightAnswer(shown);
        expect(getTotalsOfScore("quiz G").tasksPlayed).toBe(2);

        pressPlayAgain(shown);

        expect(putBackLeft).not.toHaveBeenCalled();
        expect(getTotalsOfScore("quiz G").tasksPlayed).toBe(0);
    });
    test("forgetting the scores, as when another book opens, empties them and leaves Play again to the page alone", () => {
        const putBackOther = vi.fn();
        const other = makeGamePage("score-h-1", { addScoreTo: "quiz H" });
        const page = makeGamePage("score-h-2", { addScoreTo: "quiz H" });
        startPlayingGamePage(other, putBackOther);
        recordRightAnswer(other);

        forgetGameScores();

        expect(getTotalsOfScore("quiz H")).toEqual({
            tasksPlayed: 0,
            tasksRight: 0,
        });
        startPlayingGamePage(page, () => {});
        recordRightAnswer(page);
        pressPlayAgain(page);
        expect(putBackOther).not.toHaveBeenCalled();
    });
});

describe("starting a score again from another page", () => {
    // Two pages of one score, with a page of another between them, and the score 1 of 2.
    function playTwoPages() {
        forgetGameScores();
        const settings = { addScoreTo: "quiz Z" };
        const pages = [
            makeGamePage("story"),
            makeGamePage("z1", settings),
            makeGamePage("other", { addScoreTo: "another quiz" }),
            makeGamePage("z2", settings),
        ];
        const play = (page: HTMLElement, record: (p: HTMLElement) => void) => {
            startPlayingGamePage(page, () => {});
            record(page);
            stopPlayingGamePage(page);
        };
        play(pages[1], recordRightAnswer);
        play(pages[2], recordRightAnswer);
        play(pages[3], recordShowAnswer);
        return { pages, play };
    }
    const quiz = () => getTotalsOfScore("quiz Z");

    test("Play again beside the game starts the score again, also from a later page", () => {
        const { pages, play } = playTwoPages();
        startScoreOfGameAgain("z2", pages);
        expect(getTotalsOfScore("another quiz").tasksPlayed).toBe(1);

        play(pages[3], recordRightAnswer);
        expect(quiz()).toEqual({ tasksPlayed: 1, tasksRight: 1 });
    });

    test("a link to the first page of a score starts that score again, and its pages count again", () => {
        const { pages, play } = playTwoPages();
        startScoreAgainForLinkTo("z1", pages);
        expect(quiz()).toEqual({ tasksPlayed: 0, tasksRight: 0 });
        expect(getTotalsOfScore("another quiz").tasksPlayed).toBe(1);

        play(pages[1], recordRightAnswer);
        play(pages[3], recordRightAnswer);
        expect(quiz()).toEqual({ tasksPlayed: 2, tasksRight: 2 });
    });

    test.each([
        ["a later page of the score", "z2"],
        ["a page with no score", "story"],
        ["no page of the book", "nowhere"],
    ])("a link to %s keeps the score", (_where, id) => {
        const { pages } = playTwoPages();
        startScoreAgainForLinkTo(id, pages);
        expect(quiz()).toEqual({ tasksPlayed: 2, tasksRight: 1 });
    });
});

describe("the icons of the finished page's buttons", () => {
    test.each([
        { direction: "ltr", nearSide: "marginRight", arrowTransform: "" },
        {
            direction: "rtl",
            nearSide: "marginLeft",
            arrowTransform: "scaleX(-1)",
        },
    ] as const)(
        "on a $direction page, Play again's comes before its words and Next's after, pointing onward",
        ({ direction, nearSide, arrowTransform }) => {
            const page = makeGamePage(`icons-${direction}`, {
                allowTriesPerTask: 1,
            });
            page.innerHTML = `<div class="bloom-editable bloom-visibility-code-on" dir="${direction}" style="direction: ${direction}">text</div>`;
            startPlayingGamePage(page, () => {});
            recordRightAnswer(page);

            const playAgain = page.querySelector(".game-play-again-button")!;
            const next = page.querySelector(".game-next-button")!;
            const [replayIcon, arrow] = [playAgain, next].map(
                (button) => button.querySelector("svg")!,
            );
            expect(playAgain.firstChild).toBe(replayIcon);
            expect(next.lastChild).toBe(arrow);
            expect(replayIcon.style[nearSide]).toBe("4px");
            expect(replayIcon.style.transform).toBe("");
            expect(arrow.style.transform).toBe(arrowTransform);
        },
    );
});
