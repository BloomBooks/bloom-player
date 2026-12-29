import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
    prepareActivity,
    setReportScore,
    undoPrepareActivity,
} from "./dragActivityRuntime";
import {
    forgetGameScores,
    getTotalsOfScore,
    isPlayerKeptOnPage,
} from "./gamePagePlay";
import {
    isSelectionCorrect,
    kSelectedChoiceClass,
    kWrongChoiceClass,
} from "./multipleChoiceRuntime";

// Playing a Multiple Choice game page, as Bloom Player and Bloom desktop's Play tab do it:
// prepareActivity() to start, and undoPrepareActivity() to stop.

let pageParent: HTMLElement;
let page: HTMLElement;
let choices: HTMLElement[];
let scores: [number, number][];

// A page with four text choices; correctIndexes says which are right answers.
function makePage(mode: string | undefined, correctIndexes: number[]) {
    document.body.innerHTML = "";
    pageParent = document.createElement("div");
    pageParent.classList.add("drag-activity-play");
    page = document.createElement("div");
    page.classList.add("bloom-page");
    page.setAttribute("data-activity", "multiple-choice");
    if (mode) {
        page.setAttribute("data-choice-mode", mode);
    }
    choices = [0, 1, 2, 3].map((i) => {
        const choice = document.createElement("div");
        choice.classList.add("bloom-canvas-element", "game-choice");
        if (correctIndexes.includes(i)) {
            choice.classList.add("game-choice-correct");
        }
        const text = document.createElement("div");
        text.classList.add("bloom-editable", "bloom-visibility-code-on");
        text.textContent = `choice ${i}`;
        choice.appendChild(text);
        page.appendChild(choice);
        return choice;
    });
    for (const buttonClass of [
        "check-button",
        "try-again-button",
        "show-correct-button",
    ]) {
        const button = document.createElement("button");
        button.classList.add(buttonClass, "game-button");
        // Clicks usually land on the button's image.
        button.appendChild(document.createElement("img"));
        page.appendChild(button);
    }
    pageParent.appendChild(page);
    document.body.appendChild(pageParent);
}

function play() {
    prepareActivity(page, () => {});
}

// Puts a video into the choice, as Bloom's Game tool does for a video answer.
function addVideoTo(choice: HTMLElement): HTMLVideoElement {
    const videoContainer = document.createElement("div");
    videoContainer.classList.add("bloom-videoContainer");
    const video = document.createElement("video");
    videoContainer.appendChild(video);
    choice.appendChild(videoContainer);
    return video;
}

function tap(element: Element) {
    element.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
}

function clickButton(buttonClass: string) {
    tap(page.querySelector(`.${buttonClass} img`)!);
}

function selected(): number[] {
    return choices
        .map((c, i) => (c.classList.contains(kSelectedChoiceClass) ? i : -1))
        .filter((i) => i >= 0);
}

function state(): string[] {
    return [
        "drag-activity-correct",
        "drag-activity-wrong",
        "drag-activity-solution",
    ].filter((c) => pageParent.classList.contains(c));
}

beforeEach(() => {
    scores = [];
    setReportScore((possible, actual) => scores.push([possible, actual]));
});

afterEach(() => {
    undoPrepareActivity(page);
});

describe("selecting choices", () => {
    it("in single mode, selecting a choice deselects the one selected before", () => {
        makePage("single", [0]);
        play();
        tap(choices[1]);
        expect(selected()).toEqual([1]);
        tap(choices[2]);
        expect(selected()).toEqual([2]);
        tap(choices[2]);
        expect(selected(), "tapping it again leaves it selected").toEqual([2]);
    });

    it("with no data-choice-mode, works as single mode", () => {
        makePage(undefined, [0]);
        play();
        tap(choices[1]);
        tap(choices[3]);
        expect(selected()).toEqual([3]);
    });

    it("in multiple mode, selections accumulate and a second tap deselects", () => {
        makePage("multiple", [0]);
        play();
        tap(choices[0]);
        tap(choices[2]);
        tap(choices[3]);
        expect(selected()).toEqual([0, 2, 3]);
        tap(choices[2]);
        expect(selected()).toEqual([0, 3]);
    });

    it("a tap on the text inside a choice selects the choice", () => {
        makePage("single", [0]);
        play();
        tap(choices[1].firstElementChild!);
        expect(selected()).toEqual([1]);
    });

    it("a video choice is selected by its marker, not by tapping the video, when markers show", () => {
        makePage("single", [0]);
        const video = addVideoTo(choices[1]);
        play();
        tap(video);
        expect(selected(), "tapping the video only plays it").toEqual([]);
        tap(choices[1]); // the marker is drawn by the choice itself
        expect(selected()).toEqual([1]);
    });

    it("a video choice is selected by tapping the video when markers are hidden", () => {
        makePage("single", [0]);
        page.setAttribute("data-show-choice-markers", "false");
        const video = addVideoTo(choices[1]);
        play();
        tap(video);
        expect(selected()).toEqual([1]);
    });

    // In Bloom, the video's own click handler (handleVideoClick in bloomVideo.ts) plays it and stops
    // the click there, so the choice never hears it on the way up.
    it("when markers are hidden, tapping a video that stops the click still selects its choice", () => {
        makePage("single", [0]);
        page.setAttribute("data-show-choice-markers", "false");
        const video = addVideoTo(choices[1]);
        let videoHeardTheClick = false;
        video.addEventListener("click", (e) => {
            videoHeardTheClick = true;
            e.stopPropagation();
        });
        play();
        tap(video);
        expect(videoHeardTheClick, "the video still gets the click").toBe(true);
        expect(selected()).toEqual([1]);
    });

    it("when markers are hidden, in multiple mode, one tap on a video selects its choice once", () => {
        makePage("multiple", [0]);
        page.setAttribute("data-show-choice-markers", "false");
        const video = addVideoTo(choices[1]);
        play();
        tap(video);
        expect(selected(), "a second toggle would deselect it").toEqual([1]);
        tap(video);
        expect(selected(), "a second tap deselects it").toEqual([]);
    });

    // Bloom Player puts Play and Replay buttons over a video (video.ts).
    function addPlaybackButtonTo(video: HTMLVideoElement, iconClass: string) {
        const button = document.createElement("div");
        button.classList.add("videoControlContainer", iconClass);
        const icon = document.createElement("svg");
        button.appendChild(icon);
        video.parentElement!.appendChild(button);
        return icon;
    }

    it.each(["videoReplayIcon", "videoPlayIcon"])(
        "when markers are hidden, in multiple mode, tapping %s on a chosen video leaves it chosen",
        (iconClass) => {
            makePage("multiple", [0]);
            page.setAttribute("data-show-choice-markers", "false");
            const video = addVideoTo(choices[1]);
            const icon = addPlaybackButtonTo(video, iconClass);
            play();
            tap(video);
            expect(selected(), "test setup").toEqual([1]);

            tap(icon);

            expect(selected()).toEqual([1]);
        },
    );

    it("when markers are hidden, tapping Replay on a video not yet chosen chooses it", () => {
        makePage("single", [0]);
        page.setAttribute("data-show-choice-markers", "false");
        const video = addVideoTo(choices[1]);
        const icon = addPlaybackButtonTo(video, "videoReplayIcon");
        play();

        tap(icon);

        expect(selected()).toEqual([1]);
    });

    it("taps do nothing before play is prepared", () => {
        makePage("single", [0]);
        tap(choices[1]);
        expect(selected()).toEqual([]);
    });
});

describe("isSelectionCorrect", () => {
    it("is true only when the selection is exactly the right answers", () => {
        makePage("multiple", [0, 2]);
        const select = (indexes: number[]) =>
            choices.forEach((c, i) =>
                c.classList.toggle(kSelectedChoiceClass, indexes.includes(i)),
            );
        select([0, 2]);
        expect(isSelectionCorrect(page)).toBe(true);
        select([0]);
        expect(isSelectionCorrect(page), "missed one of two").toBe(false);
        select([0, 2, 3]);
        expect(isSelectionCorrect(page), "right ones plus a wrong one").toBe(
            false,
        );
        select([]);
        expect(isSelectionCorrect(page), "nothing selected").toBe(false);
    });
});

describe("Check", () => {
    it("a right answer shows Correct and scores 1 of 1", () => {
        makePage("single", [2]);
        play();
        tap(choices[2]);
        clickButton("check-button");
        expect(state()).toEqual(["drag-activity-correct"]);
        expect(scores).toEqual([[1, 1]]);
    });

    it("a wrong answer shows Wrong, not the drag games' check, which would call it correct", () => {
        makePage("single", [2]);
        play();
        tap(choices[1]);
        clickButton("check-button");
        expect(state()).toEqual(["drag-activity-wrong"]);
        expect(scores).toEqual([[1, 0]]);
    });

    it("in multiple mode, a right one plus a wrong one is wrong", () => {
        makePage("multiple", [0, 2]);
        play();
        tap(choices[0]);
        tap(choices[2]);
        tap(choices[3]);
        clickButton("check-button");
        expect(state()).toEqual(["drag-activity-wrong"]);
    });

    it("in multiple mode, missing one of two right ones is wrong", () => {
        makePage("multiple", [0, 2]);
        play();
        tap(choices[0]);
        clickButton("check-button");
        expect(state()).toEqual(["drag-activity-wrong"]);
    });

    it("in multiple mode, both right ones is correct", () => {
        makePage("multiple", [0, 2]);
        play();
        tap(choices[2]);
        tap(choices[0]);
        clickButton("check-button");
        expect(state()).toEqual(["drag-activity-correct"]);
    });

    it("once checked, taps do not change the selection", () => {
        makePage("single", [2]);
        play();
        tap(choices[1]);
        clickButton("check-button");
        tap(choices[3]);
        expect(selected()).toEqual([1]);
    });
});

describe("Try Again and Show Answer", () => {
    it("Try Again clears the state and the selection", () => {
        makePage("multiple", [0, 2]);
        play();
        tap(choices[1]);
        tap(choices[2]);
        clickButton("check-button");
        expect(state(), "test setup").toEqual(["drag-activity-wrong"]);

        clickButton("try-again-button");
        expect(state()).toEqual([]);
        expect(selected()).toEqual([]);
        tap(choices[0]);
        expect(selected(), "the reader can choose again").toEqual([0]);
    });

    it("Show Answer selects exactly the right answers and shows the solution", () => {
        makePage("multiple", [0, 2]);
        play();
        tap(choices[1]);
        tap(choices[2]);
        clickButton("check-button");
        expect(state(), "test setup").toEqual(["drag-activity-wrong"]);

        clickButton("show-correct-button");
        expect(state()).toEqual(["drag-activity-solution"]);
        expect(selected()).toEqual([0, 2]);
    });
});

describe("undoPrepareActivity on a Multiple Choice page", () => {
    it("leaves no selection and no working listeners", () => {
        makePage("single", [2]);
        play();
        tap(choices[1]);
        expect(selected(), "test setup").toEqual([1]);

        undoPrepareActivity(page);

        expect(page.getElementsByClassName(kSelectedChoiceClass).length).toBe(
            0,
        );
        tap(choices[3]);
        expect(selected(), "taps no longer select").toEqual([]);
        clickButton("check-button");
        expect(state(), "Check no longer does anything").toEqual([]);
        expect(scores).toEqual([]);
    });

    it("is safe on a page never prepared, and twice", () => {
        makePage("single", [2]);
        undoPrepareActivity(page);
        undoPrepareActivity(page);
        expect(selected()).toEqual([]);
    });

    it("on a copy, removes the selection but leaves the live page playing", () => {
        makePage("single", [2]);
        play();
        tap(choices[1]);
        const copy = page.cloneNode(true) as HTMLElement;

        undoPrepareActivity(copy);

        expect(copy.getElementsByClassName(kSelectedChoiceClass).length).toBe(
            0,
        );
        expect(selected(), "live page keeps its selection").toEqual([1]);
        tap(choices[3]);
        expect(selected(), "live page still plays").toEqual([3]);
    });

    it("the page can be played again after play ends", () => {
        makePage("single", [2]);
        play();
        undoPrepareActivity(page);
        play();
        tap(choices[2]);
        clickButton("check-button");
        expect(state()).toEqual(["drag-activity-correct"]);
    });
});

describe("page settings", () => {
    function playWithSettings(
        mode: string,
        correctIndexes: number[],
        settings: object,
    ) {
        makePage(mode, correctIndexes);
        page.setAttribute("data-game-settings", JSON.stringify(settings));
        play();
    }
    const nextButton = () => page.querySelector(".game-next-button");
    const playAgainButton = () => page.querySelector(".game-play-again-button");
    const isFinished = () =>
        pageParent.classList.contains("game-page-finished");
    function answer(choice: number) {
        tap(choices[choice]);
        clickButton("check-button");
    }

    it("tryAgainKeepsPlayersWork: Try Again keeps the selection", () => {
        playWithSettings("multiple", [0, 2], {
            tryAgainKeepsPlayersWork: true,
        });
        tap(choices[1]);
        answer(2);
        expect(state(), "test setup").toEqual(["drag-activity-wrong"]);

        clickButton("try-again-button");

        expect(state()).toEqual([]);
        expect(selected()).toEqual([1, 2]);
        tap(choices[1]);
        expect(selected(), "the reader can change the selection").toEqual([2]);
    });

    it("offerShowAnswer false marks the page so that Show Answer is hidden", () => {
        playWithSettings("single", [0], { offerShowAnswer: false });

        expect(
            pageParent.classList.contains("game-page-hides-show-answer"),
        ).toBe(true);
    });

    it("with a limit of two tries, the first wrong answer offers Try Again and the second finishes the page", () => {
        playWithSettings("single", [0], { allowTriesPerTask: 2 });
        answer(1);
        expect(isFinished()).toBe(false);
        expect(nextButton()).toBeNull();

        clickButton("try-again-button");
        answer(2);

        expect(isFinished()).toBe(true);
        expect(nextButton()).not.toBeNull();
        expect(playAgainButton()).not.toBeNull();
    });

    it("Check is off on a page that limits the tries, until a choice is selected", () => {
        const check = () =>
            page.querySelector<HTMLButtonElement>(".check-button")!;
        playWithSettings("multiple", [0], { allowTriesPerTask: 1 });
        expect(check().disabled).toBe(true);
        clickButton("check-button");
        expect(state()).toEqual([]);
        expect(isFinished()).toBe(false);

        tap(choices[1]);
        expect(check().disabled).toBe(false);
        tap(choices[1]);
        expect(check().disabled, "after deselecting it").toBe(true);

        tap(choices[1]);
        clickButton("check-button");
        expect(isFinished()).toBe(true);
        tap(playAgainButton()!);
        expect(check().disabled, "after Play again").toBe(true);

        undoPrepareActivity(page);
        expect(check().disabled).toBe(false);
        expect(check().hasAttribute("style")).toBe(false);
    });

    it.each([
        [false, true],
        [true, false],
    ])(
        "after Try Again, when tryAgainKeepsPlayersWork is %s, Check being off is %s",
        (keeps, isOff) => {
            playWithSettings("single", [0], {
                allowTriesPerTask: 2,
                tryAgainKeepsPlayersWork: keeps,
            });
            answer(1);
            clickButton("try-again-button");
            expect(
                page.querySelector<HTMLButtonElement>(".check-button")!
                    .disabled,
            ).toBe(isOff);
        },
    );

    it("a right answer finishes a page that has settings", () => {
        playWithSettings("single", [0], { allowTriesPerTask: 3 });
        answer(0);
        expect(isFinished()).toBe(true);
        expect(nextButton()).not.toBeNull();
    });

    it("Show Answer finishes a page that has settings", () => {
        playWithSettings("single", [0], { allowTriesPerTask: 3 });
        answer(1);
        clickButton("show-correct-button");
        expect(isFinished()).toBe(true);
        expect(nextButton()).not.toBeNull();
    });

    it("Play again clears the selection and the result, with every try back", () => {
        // Play again clears the selection even where Try Again keeps it.
        playWithSettings("single", [0], {
            allowTriesPerTask: 2,
            tryAgainKeepsPlayersWork: true,
        });
        answer(1);
        clickButton("try-again-button");
        answer(1);
        expect(isFinished(), "test setup").toBe(true);

        tap(playAgainButton()!);

        expect(isFinished()).toBe(false);
        expect(state()).toEqual([]);
        expect(selected()).toEqual([]);
        expect(playAgainButton()).toBeNull();
        answer(2);
        expect(selected(), "the reader can choose again").toEqual([2]);
        expect(isFinished(), "the first of two tries again").toBe(false);
        clickButton("try-again-button");
        answer(2);
        expect(isFinished(), "the second of two tries again").toBe(true);
    });

    it("a page with no settings shows neither Next nor Play again", () => {
        makePage("single", [0]);
        play();
        answer(1);
        clickButton("show-correct-button");
        expect(nextButton()).toBeNull();
        expect(playAgainButton()).toBeNull();

        clickButton("try-again-button");
        answer(0);
        expect(state(), "test setup").toEqual(["drag-activity-correct"]);
        expect(nextButton()).toBeNull();
        expect(playAgainButton()).toBeNull();
    });

    it("keepPlayerOnPageUntilFinished keeps the player until the right answer", () => {
        playWithSettings("single", [0], {
            keepPlayerOnPageUntilFinished: true,
        });
        expect(isPlayerKeptOnPage(page)).toBe(true);
        answer(1);
        expect(isPlayerKeptOnPage(page)).toBe(true);
        clickButton("try-again-button");
        answer(0);
        expect(isPlayerKeptOnPage(page)).toBe(false);
    });

    it("addScoreTo adds each page's result to the score that the pages share", () => {
        forgetGameScores();
        const settings = { addScoreTo: "quiz", allowTriesPerTask: 1 };
        playWithSettings("single", [0], settings);
        page.id = "first";
        answer(0);
        undoPrepareActivity(page);
        playWithSettings("single", [0], settings);
        page.id = "second";
        answer(1);

        expect(getTotalsOfScore("quiz")).toEqual({
            tasksPlayed: 2,
            tasksRight: 1,
        });
        forgetGameScores();
    });
});

describe("a page without a Check button", () => {
    const wrong = () =>
        choices
            .map((c, i) => (c.classList.contains(kWrongChoiceClass) ? i : -1))
            .filter((i) => i >= 0);
    function makeTapPage(
        mode: string,
        correctIndexes: number[],
        moreSettings = {},
    ) {
        makePage(mode, correctIndexes);
        page.setAttribute(
            "data-game-settings",
            JSON.stringify({ showCheckButton: false, ...moreSettings }),
        );
    }
    const nextButton = () => page.querySelector(".game-next-button");

    it("says at each tap whether the choice is right, and finishes with the right one", () => {
        makeTapPage("single", [2]);
        play();
        expect(pageParent.classList.contains("game-page-hides-check")).toBe(
            true,
        );
        tap(choices[1]);
        expect(wrong()).toEqual([1]);
        expect(selected()).toEqual([]);
        expect(state(), "the reader can go on").toEqual([]);
        tap(choices[2]);
        expect(selected()).toEqual([2]);
        expect(wrong(), "the wrong one stays marked").toEqual([1]);
        expect(state()).toEqual(["drag-activity-correct"]);
        expect(nextButton(), "as on the older pages").toBeNull();
        tap(choices[3]);
        expect(wrong(), "a finished page takes no answer").toEqual([1]);
        // The host keeps the first of these.
        expect(scores).toEqual([
            [1, 0],
            [1, 1],
        ]);
    });

    it("with several right answers, finishes when all of them are found", () => {
        makeTapPage("multiple", [0, 3]);
        play();
        tap(choices[0]);
        expect(selected()).toEqual([0]);
        expect(state()).toEqual([]);
        expect(scores).toEqual([]);
        tap(choices[0]);
        expect(selected(), "a right answer is never taken back").toEqual([0]);
        tap(choices[3]);
        expect(state()).toEqual(["drag-activity-correct"]);
        expect(scores).toEqual([[1, 1]]);
    });

    it("counts each wrong choice as one try, and offers Next when the tries run out", () => {
        makeTapPage("single", [0], { allowTriesPerTask: 2 });
        play();
        tap(choices[1]);
        tap(choices[1]);
        expect(state()).toEqual([]);
        tap(choices[2]);
        expect(state()).toEqual(["drag-activity-wrong"]);
        expect(nextButton()).not.toBeNull();
        tap(page.querySelector(".game-play-again-button")!);
        expect(state()).toEqual([]);
        expect(wrong(), "Play again starts afresh").toEqual([]);
    });

    it("leaves nothing of play on the page", () => {
        makeTapPage("single", [2]);
        play();
        tap(choices[1]);
        const copy = page.cloneNode(true) as HTMLElement;
        undoPrepareActivity(copy);
        expect(copy.querySelector(`.${kWrongChoiceClass}`)).toBeNull();
        expect(wrong(), "play of the live page goes on").toEqual([1]);
        undoPrepareActivity(page);
        expect(wrong()).toEqual([]);
        expect(pageParent.classList.contains("game-page-hides-check")).toBe(
            false,
        );
    });

    it("has Check when its settings cannot be read", () => {
        makeTapPage("single", [2], { showCheckButton: "no" });
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        play();
        error.mockRestore();
        tap(choices[1]);
        expect(selected()).toEqual([1]);
        clickButton("check-button");
        expect(state()).toEqual(["drag-activity-wrong"]);
    });
});
