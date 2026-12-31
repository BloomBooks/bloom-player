import { kDragHintClass } from "./dragHint";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { playInitialElements, setReportScore } from "./dragActivityRuntime";
import {
    forgetGameScores,
    getPointsOfScore,
    getTotalsOfScore,
    isPlayerKeptOnPage,
    setGoToPage,
    startPlayingGamePage,
    stopPlayingGamePage,
} from "./gamePagePlay";
import {
    GameScriptHost,
    startGameScript,
    stopGameScript,
    withScriptedGameChangesUndone,
} from "./gameScript";
import { setPlayerUrlPrefix } from "./narration";
import * as narration from "./narration";
import {
    GameHost,
    GameScriptModule,
    PlayingTask,
    setScriptedPageMediaPaused,
} from "./scriptedGamePlay";

// Loading a page's script, starting and stopping its play, and what the page adds to its score.
// scriptedGamePlay.test.ts tests the play itself.

let pagesPlayed: HTMLElement[] = [];
beforeEach(() => {
    // Each page that cannot be played is reported on the console.
    vi.spyOn(console, "error").mockImplementation(() => {});
    setPlayerUrlPrefix("https://example.org/books/My Book");
});
afterEach(() => {
    pagesPlayed.forEach(leavePage);
    pagesPlayed = [];
    forgetGameScores();
    setReportScore(() => {});
    setGoToPage(() => {});
    setPlayerUrlPrefix("");
    document.body.innerHTML = "";
    vi.restoreAllMocks();
});

function makePage(attributes: Record<string, string> = {}): HTMLElement {
    const wrapper = document.createElement("div");
    const page = document.createElement("div");
    page.classList.add("bloom-page");
    page.innerHTML = `<p>beans</p><button class="check-button game-button"></button>
        <button class="try-again-button game-button"></button>
        <button class="show-correct-button game-button"></button>`;
    for (const [name, value] of Object.entries({
        id: "bean-page",
        "data-game-script": "beans.js",
        "data-correct-sound": "none",
        "data-wrong-sound": "none",
        ...attributes,
    })) {
        page.setAttribute(name, value);
    }
    wrapper.appendChild(page);
    document.body.appendChild(wrapper);
    return page;
}

const settings = (values: object) => ({
    "data-game-settings": JSON.stringify(values),
});

// A script without Check, so that a test reports each answer through the host.
function makeScript(task: PlayingTask = {}) {
    let host: GameHost;
    const module: GameScriptModule = {
        declareWhatGameNeeds: () => ({
            expectTaskValues: {},
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: true,
        }),
        startGame: vi.fn((page: HTMLElement, h: GameHost) => {
            host = h;
            page.querySelector("p")!.textContent = "changed by the script";
            return task;
        }),
    };
    return { module, host: () => host };
}

function makeHost(importScript: GameScriptHost["importScript"]) {
    return {
        importScript: vi.fn(importScript),
        getRefusalWords: () => Promise.resolve("It cannot be played."),
        goToContentsPage: vi.fn(),
    };
}

// Lets the promises that have already settled, and those that follow from them, run their handlers.
const settle = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
};

// Shows a page and starts its script, as bloom-player's activity code does.
async function showPage(
    page: HTMLElement,
    importScript: GameScriptHost["importScript"],
) {
    const host = makeHost(importScript);
    pagesPlayed.push(page);
    startPlayingGamePage(page, () => {});
    startGameScript(page, host);
    await settle();
    return host;
}

function leavePage(page: HTMLElement) {
    stopGameScript(page);
    stopPlayingGamePage(page);
}

const click = (element: Element | null) =>
    element!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
const refusalOf = (page: HTMLElement) =>
    page.querySelector(".game-script-refusal");

describe("loading a page's script", () => {
    test("a page that names no script loads nothing", async () => {
        const page = makePage();
        page.removeAttribute("data-game-script");
        const host = await showPage(page, () => Promise.reject());

        expect(host.importScript).not.toHaveBeenCalled();
        expect(refusalOf(page)).toBeNull();
    });

    test("the script comes from the book's folder, whatever characters its name has", async () => {
        const page = makePage({ "data-game-script": "add 50% #1.js" });
        const { module } = makeScript();
        const host = await showPage(page, () => Promise.resolve(module));

        expect(host.importScript).toHaveBeenCalledWith(
            "https://example.org/books/My%20Book/add%2050%25%20%231.js",
        );
    });

    test("the page hears no click until the script has loaded, and then the script plays", async () => {
        const page = makePage();
        const heard = vi.fn();
        page.querySelector("p")!.addEventListener("click", heard);
        const { module } = makeScript();
        let arrive: (module: GameScriptModule) => void = () => {};
        await showPage(
            page,
            () => new Promise((resolve) => (arrive = resolve)),
        );

        click(page.querySelector("p"));
        expect(heard).not.toHaveBeenCalled();

        arrive(module);
        await settle();
        expect(module.startGame).toHaveBeenCalledTimes(1);
        click(page.querySelector("p"));
        expect(heard).toHaveBeenCalledTimes(1);
    });

    test("a script that arrives after the player left the page does not start", async () => {
        const page = makePage();
        const { module } = makeScript();
        let arrive: (module: GameScriptModule) => void = () => {};
        await showPage(
            page,
            () => new Promise((resolve) => (arrive = resolve)),
        );

        leavePage(page);
        arrive(module);
        await settle();

        expect(module.startGame).not.toHaveBeenCalled();
    });

    test("a player who leaves and comes back before the script arrives gets one game", async () => {
        const page = makePage();
        const { module } = makeScript();
        const arrivals: ((module: GameScriptModule) => void)[] = [];
        const importScript = () =>
            new Promise<GameScriptModule>((resolve) => arrivals.push(resolve));
        await showPage(page, importScript);
        leavePage(page);
        await showPage(page, importScript);

        arrivals.forEach((arrive) => arrive(module));
        await settle();

        expect(module.startGame).toHaveBeenCalledTimes(1);
    });
});

describe("urlOfBookFile", () => {
    test("gives a script the url of a file in the book's folder, whether or not the script encoded its name", async () => {
        const { module, host } = makeScript();
        await showPage(makePage(), () => Promise.resolve(module));

        expect(host().urlOfBookFile("audio/two beans.mp3")).toBe(
            "https://example.org/books/My%20Book/audio/two%20beans.mp3",
        );
        expect(
            host().urlOfBookFile(`audio/${encodeURIComponent("bean #1.mp3")}`),
        ).toBe("https://example.org/books/My%20Book/audio/bean%20%231.mp3");
    });
});

describe("leaving a page whose script is playing", () => {
    test("stops the script and puts the page back as the author made it", async () => {
        const page = makePage();
        const authored = page.outerHTML;
        const stopGame = vi.fn();
        const { module, host } = makeScript({ stopGame });
        await showPage(page, () => Promise.resolve(module));
        host().playerAnsweredWrong();
        expect(page.textContent).toContain("changed by the script");

        leavePage(page);

        expect(stopGame).toHaveBeenCalledTimes(1);
        expect(page.outerHTML).toBe(authored);
        expect(page.parentElement!.className).toBe("");
    });

    test("puts the page back even when the script's stopGame throws", async () => {
        const page = makePage();
        const authored = page.outerHTML;
        const { module } = makeScript({
            stopGame: () => {
                throw new Error("cannot stop");
            },
        });
        await showPage(page, () => Promise.resolve(module));

        leavePage(page);

        expect(page.outerHTML).toBe(authored);
    });
});

test("a script that leaves the page as it starts is still stopped", async () => {
    const page = makePage();
    // Bloom's Play tab ends play at once.
    setGoToPage(() => leavePage(page));
    const stopGame = vi.fn();
    const { module } = makeScript();
    module.startGame = (_page, host) => {
        host.goToNextPage();
        return { stopGame };
    };
    await showPage(page, () => Promise.resolve(module));

    expect(stopGame).toHaveBeenCalledTimes(1);
});

test("the player's moves reach the page only while a task is being played", async () => {
    const page = makePage({ "data-game-tasks": "[{},{}]" });
    const { module, host } = makeScript();
    await showPage(page, () => Promise.resolve(module));
    const heard = vi.fn();
    page.querySelector("p")!.addEventListener("click", heard);
    click(page.querySelector("p"));
    expect(heard).toHaveBeenCalledTimes(1);

    host().playerAnsweredWrong();
    click(page.querySelector("p"));
    expect(heard).toHaveBeenCalledTimes(1);

    click(page.querySelector(".try-again-button"));
    click(page.querySelector("p"));
    expect(heard).toHaveBeenCalledTimes(2);
});

describe("a page that cannot be played", () => {
    const keepsPlayer = settings({ keepPlayerOnPageUntilFinished: true });
    const throwError = () => {
        throw new Error("no bowl");
    };

    async function expectRefused(page: HTMLElement) {
        await settle();
        expect(refusalOf(page)!.textContent).toBe("It cannot be played.");
        expect(isPlayerKeptOnPage(page)).toBe(false);
        expect(page.textContent).not.toContain("changed by the script");

        leavePage(page);
        expect(refusalOf(page)).toBeNull();
    }

    test("shows why, and lets the player go, when its script does not load", async () => {
        const page = makePage(keepsPlayer);
        await showPage(page, () => Promise.reject(new Error("404")));
        await expectRefused(page);
    });

    test("shows why, and lets the player go, when its script does not finish loading", async () => {
        vi.useFakeTimers();
        try {
            const page = makePage(keepsPlayer);
            const { module } = makeScript();
            let arrive: (module: GameScriptModule) => void = () => {};
            await showPage(
                page,
                () => new Promise((resolve) => (arrive = resolve)),
            );
            expect(isPlayerKeptOnPage(page)).toBe(true);

            vi.advanceTimersByTime(20000);
            // Too late: the page already says that it cannot be played.
            arrive(module);
            await expectRefused(page);
            expect(module.startGame).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });

    test("shows why, and lets the player go, when it lacks what its script needs", async () => {
        const page = makePage(keepsPlayer);
        const { module } = makeScript();
        module.declareWhatGameNeeds = () => ({
            expectTaskValues: { count: "number" },
            canPlayWithCheckButton: true,
            canPlayWithoutCheckButton: true,
        });
        await showPage(page, () => Promise.resolve(module));
        await expectRefused(page);
        expect(module.startGame).not.toHaveBeenCalled();
    });

    test("shows why, and lets the player go, when its script fails to start", async () => {
        const page = makePage(keepsPlayer);
        const { module } = makeScript();
        module.startGame = throwError;
        await showPage(page, () => Promise.resolve(module));
        await expectRefused(page);
    });

    test.each([
        ["throws", throwError],
        ["rejects", () => Promise.reject(new Error("no bowl"))],
        ["gives no answer", () => undefined as unknown as boolean],
    ])(
        "shows why, and lets the player go, when its script %s while judging an answer",
        async (_how, isPlayersAnswerRight) => {
            const page = makePage(keepsPlayer);
            const { module, host } = makeScript({ isPlayersAnswerRight });
            module.declareWhatGameNeeds = () => ({
                expectTaskValues: {},
                canPlayWithCheckButton: true,
                canPlayWithoutCheckButton: false,
            });
            await showPage(page, () => Promise.resolve(module));
            expect(isPlayerKeptOnPage(page)).toBe(true);
            host().enableCheckButton(true);
            click(page.querySelector(".check-button"));
            await expectRefused(page);
        },
    );
});

describe("keepPlayerOnPageUntilFinished", () => {
    const keepsPlayer = settings({ keepPlayerOnPageUntilFinished: true });

    test("keeps the player until the last task is over", async () => {
        const page = makePage({ ...keepsPlayer, "data-game-tasks": "[{},{}]" });
        const { module, host } = makeScript();
        await showPage(page, () => Promise.resolve(module));

        host().playerAnsweredRight();
        expect(isPlayerKeptOnPage(page)).toBe(true);
        click(page.querySelector(".game-next-button"));
        host().playerAnsweredRight();
        expect(isPlayerKeptOnPage(page)).toBe(false);
    });

    test("does not keep the player on a page whose script judges nothing", async () => {
        const page = makePage(keepsPlayer);
        const { module } = makeScript();
        module.declareWhatGameNeeds = () => ({
            expectTaskValues: {},
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: false,
            judgesAnswers: false,
        });
        await showPage(page, () => Promise.resolve(module));

        expect(isPlayerKeptOnPage(page)).toBe(false);
    });
});

describe("going to another page", () => {
    test("Next on the finished page goes to the page that its settings name", async () => {
        const goTo = vi.fn();
        setGoToPage(goTo);
        const page = makePage(settings({ goToPageWhenFinished: "menu-page" }));
        const { module, host } = makeScript();
        await showPage(page, () => Promise.resolve(module));
        host().playerAnsweredRight();

        click(page.querySelector(".game-next-button"));

        expect(goTo.mock.calls).toEqual([["menu-page"]]);
    });

    test("the script can go to the next page, a named page and the contents page", async () => {
        const goTo = vi.fn();
        setGoToPage(goTo);
        const page = makePage();
        const { module, host } = makeScript();
        const gameHost = await showPage(page, () => Promise.resolve(module));

        host().goToNextPage();
        host().goToPage("menu-page");
        host().goToContentsPage();

        expect(goTo.mock.calls).toEqual([[undefined], ["menu-page"]]);
        expect(gameHost.goToContentsPage).toHaveBeenCalledTimes(1);
    });
});

describe("the score", () => {
    const addsToScore = settings({
        addScoreTo: "level 2",
        allowTriesPerTask: 1,
    });

    // Shows a page of the score and answers its tasks in turn, right or wrong.
    async function playPage(page: HTMLElement, answers: boolean[]) {
        const { module, host } = makeScript();
        await showPage(page, () => Promise.resolve(module));
        answers.forEach((isRight, i) => {
            if (i > 0) click(page.querySelector(".game-next-button"));
            if (isRight) host().playerAnsweredRight();
            else host().playerAnsweredWrong();
        });
        return host();
    }

    test("counts the tasks of every page that names it, as each task ends", async () => {
        const first = makePage({
            ...addsToScore,
            id: "first",
            "data-game-tasks": "[{},{},{}]",
        });
        await playPage(first, [true, false]);
        expect(getTotalsOfScore("level 2")).toEqual({
            tasksPlayed: 2,
            tasksRight: 1,
        });
        leavePage(first);

        await playPage(makePage({ ...addsToScore, id: "second" }), [true]);
        expect(getTotalsOfScore("level 2")).toEqual({
            tasksPlayed: 3,
            tasksRight: 2,
        });
    });

    test("points are one for each task right, plus those that the script adds", async () => {
        const host = await playPage(makePage(addsToScore), [true]);
        host.addPoints(5);
        expect(getPointsOfScore("level 2")).toBe(6);
    });

    test("a finished page counts once, when the player comes back to it", async () => {
        const page = makePage(addsToScore);
        await playPage(page, [false]);
        leavePage(page);
        await playPage(page, [true]);

        expect(getTotalsOfScore("level 2")).toEqual({
            tasksPlayed: 1,
            tasksRight: 0,
        });
    });

    test("Play again starts the score over", async () => {
        const first = makePage({ ...addsToScore, id: "first" });
        await playPage(first, [true]);
        leavePage(first);
        const second = makePage({ ...addsToScore, id: "second" });
        const { module, host } = makeScript();
        await showPage(second, () => Promise.resolve(module));
        host().playerAnsweredWrong();

        click(second.querySelector(".game-play-again-button"));
        expect(getTotalsOfScore("level 2").tasksPlayed).toBe(0);
        host().playerAnsweredRight();

        expect(getTotalsOfScore("level 2")).toEqual({
            tasksPlayed: 1,
            tasksRight: 1,
        });
    });

    test("the host's statistics hear of the page when it is finished, with its tasks", async () => {
        const reported = vi.fn();
        setReportScore(reported);
        const page = makePage({
            ...addsToScore,
            "data-game-tasks": "[{},{}]",
        });
        const { module, host } = makeScript();
        await showPage(page, () => Promise.resolve(module));
        host().playerAnsweredWrong();
        expect(reported).not.toHaveBeenCalled();
        click(page.querySelector(".game-next-button"));
        host().playerAnsweredRight();

        expect(reported.mock.calls).toEqual([[2, 1]]);
    });

    test("the host's statistics count an answer that is right on a later try, also when the score does not", async () => {
        const reported = vi.fn();
        setReportScore(reported);
        const page = makePage({
            "data-game-settings": JSON.stringify({
                addScoreTo: "level 1",
                scoring: "firstTry",
            }),
        });
        const { module, host } = makeScript();
        await showPage(page, () => Promise.resolve(module));
        host().playerMovedWrong();
        host().playerAnsweredRight();

        expect(getTotalsOfScore("level 1").tasksRight).toBe(0);
        expect(reported.mock.calls).toEqual([[1, 1]]);
    });
});

describe("withScriptedGameChangesUndone", () => {
    test("copies the page as the author made it, and leaves the game playing", async () => {
        const page = makePage();
        const authored = page.outerHTML;
        const { module } = makeScript();
        await showPage(page, () => Promise.resolve(module));

        const copy = withScriptedGameChangesUndone(
            page,
            () => page.cloneNode(true) as HTMLElement,
        );

        expect(copy.outerHTML).toBe(authored);
        expect(page.textContent).toContain("changed by the script");
    });
});

describe("the page's videos", () => {
    // A page with a video that remembers whether it is playing, which jsdom's does not.
    function makeVideoPage() {
        const page = makePage();
        const video = document.createElement("video");
        let isPlaying = false;
        Object.defineProperty(video, "paused", { get: () => !isPlaying });
        video.play = () => {
            isPlaying = true;
            return Promise.resolve();
        };
        video.pause = () => {
            isPlaying = false;
        };
        page.appendChild(video);
        return { page, video };
    }
    afterEach(() => setScriptedPageMediaPaused(false));

    test("stop when the player leaves the page", async () => {
        const { page, video } = makeVideoPage();
        const { module } = makeScript();
        await showPage(page, () => Promise.resolve(module));
        expect(video.paused).toBe(false);

        leavePage(page);

        expect(video.paused).toBe(true);
    });

    test("show the hint to tap them, when the browser waits for that", async () => {
        const { page, video } = makeVideoPage();
        const container = document.createElement("div");
        container.classList.add("bloom-videoContainer");
        page.appendChild(container);
        container.appendChild(video);
        video.play = () =>
            Promise.reject(new DOMException("not yet", "NotAllowedError"));
        const showHint = vi.spyOn(narration, "showVideoAutoplayBlockedHint");
        const { module } = makeScript();
        await showPage(page, () => Promise.resolve(module));

        expect(showHint).toHaveBeenCalledWith(video);
    });

    test("pause and go on with the book", async () => {
        const { page, video } = makeVideoPage();
        const { module } = makeScript();
        await showPage(page, () => Promise.resolve(module));

        setScriptedPageMediaPaused(true);
        expect(video.paused).toBe(true);

        setScriptedPageMediaPaused(false);
        await settle();
        expect(video.paused).toBe(false);
    });

    test("wait, on a page that the player reaches while the book is paused", async () => {
        const { page, video } = makeVideoPage();
        const { module } = makeScript();
        setScriptedPageMediaPaused(true);
        await showPage(page, () => Promise.resolve(module));
        expect(video.paused).toBe(true);

        setScriptedPageMediaPaused(false);
        await settle();
        expect(video.paused).toBe(false);
    });
});

describe("the page's recordings", () => {
    // A page whose text box has a recording.
    function makeRecordedPage() {
        const page = makePage({ "data-game-tasks": "[{},{}]" });
        const box = document.createElement("div");
        box.innerHTML = `<div class="bloom-editable audio-sentence" id="beans">Beans</div>`;
        page.appendChild(box);
        vi.spyOn(narration, "playAllAudio").mockImplementation(() => {});
        return { page, box };
    }

    test("playRecordingOf resolves when the recording ends", async () => {
        const { page, box } = makeRecordedPage();
        const { module, host } = makeScript();
        await showPage(page, () => Promise.resolve(module));
        const ended = vi.fn();
        void host().playRecordingOf(box).then(ended);
        await settle();
        expect(narration.playAllAudio).toHaveBeenCalledTimes(1);
        expect(ended).not.toHaveBeenCalled();

        narration.PlayCompleted.raise();
        await settle();
        expect(ended).toHaveBeenCalledTimes(1);
    });

    test("a recording does not go on into the next task", async () => {
        const { page, box } = makeRecordedPage();
        const { module, host } = makeScript();
        await showPage(page, () => Promise.resolve(module));
        const ended = vi.fn();
        void host().playRecordingOf(box).then(ended);
        const stopNarration = vi.spyOn(narration, "stopNarration");
        host().playerAnsweredRight();
        expect(stopNarration).not.toHaveBeenCalled();

        click(page.querySelector(".game-next-button"));
        await settle();

        expect(stopNarration).toHaveBeenCalled();
        expect(ended).toHaveBeenCalledTimes(1);
    });

    test("do not play by themselves when the page opens, since its script plays them", () => {
        const playAllAudio = vi
            .spyOn(narration, "playAllAudio")
            .mockImplementation(() => {});
        const page = makePage();
        playInitialElements(page, false);
        expect(playAllAudio).not.toHaveBeenCalled();

        page.removeAttribute("data-game-script");
        playInitialElements(page, false);
        expect(playAllAudio).toHaveBeenCalledTimes(1);
    });
});

describe("the hint that pieces can be dragged", () => {
    beforeEach(() => vi.stubGlobal("PointerEvent", Event)); // which jsdom lacks
    afterEach(() => vi.unstubAllGlobals());

    test("waits for a slow script, and is not put back with the page", async () => {
        vi.useFakeTimers();
        forgetGameScores();
        const page = makePage();
        page.insertAdjacentHTML(
            "beforeend",
            "<div data-draggable-id='a'></div>",
        );
        const piece = page.querySelector<HTMLElement>("[data-draggable-id]")!;
        Object.defineProperty(piece, "offsetWidth", { value: 60 });
        const hint = () => page.querySelector(`.${kDragHintClass}`);
        let load: (module: GameScriptModule) => void = () => {};
        await showPage(page, () => new Promise((resolve) => (load = resolve)));

        vi.advanceTimersByTime(5000);
        expect(hint()).toBeNull();
        load(makeScript().module);
        await settle();
        vi.advanceTimersByTime(2100);
        expect(hint()).not.toBeNull();

        piece.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        leavePage(page); // which puts the page back as its author made it
        expect(hint()).toBeNull();
        vi.useRealTimers();
    });

    test("does not come on a page whose script fails as it begins", async () => {
        vi.useFakeTimers();
        vi.spyOn(console, "error").mockImplementation(() => {});
        forgetGameScores();
        const page = makePage();
        page.insertAdjacentHTML(
            "beforeend",
            "<div data-draggable-id='a'></div>",
        );
        const piece = page.querySelector<HTMLElement>("[data-draggable-id]")!;
        Object.defineProperty(piece, "offsetWidth", { value: 60 });
        const { module } = makeScript();
        module.startGame = () => {
            throw new Error("broken");
        };
        await showPage(page, () => Promise.resolve(module));

        vi.advanceTimersByTime(5000);
        expect(refusalOf(page)).not.toBeNull();
        expect(page.querySelector(`.${kDragHintClass}`)).toBeNull();
        vi.useRealTimers();
    });
});
