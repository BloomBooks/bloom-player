import { afterEach, describe, expect, test, vi } from "vitest";

// The drop listener that a scripted page sets in bloom-player's drag code, so that a test can drop.
const mocks = vi.hoisted(() => ({
    dropListener: undefined as
        | ((piece: HTMLElement, target: HTMLElement | undefined) => unknown)
        | undefined,
}));
vi.mock("./dragActivityRuntime", async (importOriginal) => {
    const original =
        await importOriginal<typeof import("./dragActivityRuntime")>();
    return {
        ...original,
        setReportPieceDropped: (
            listener: (
                piece: HTMLElement,
                target: HTMLElement | undefined,
            ) => unknown,
        ) => {
            mocks.dropListener = listener;
            original.setReportPieceDropped(listener as never);
        },
    };
});

import {
    blockPagePlay,
    findReasonToRefuse,
    GameHost,
    GameScriptModule,
    isDragAnswerRight,
    makeScriptedPagePlay,
    PlayingTask,
    ReasonToRefuse,
    readTaskRows,
    readTextOf,
    recordDomState,
    ScriptedPagePlay,
    TaskValues,
    WhatGameNeeds,
} from "./scriptedGamePlay";
import {
    forgetGameScores,
    getValuesOfLastGame,
    setGoToPage,
    startPlayingGamePage,
} from "./gamePagePlay";
import { setGameMedia } from "./gameMedia";
import { setGamesOfBook } from "./gamesOfBook";

// Playing a scripted game page (design.md §3 and §4), with small scripts made here.

let play: ScriptedPagePlay | undefined;
afterEach(() => {
    play?.stop();
    play = undefined;
    document.body.innerHTML = "";
});

function makePage(attributes: Record<string, string> = {}): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.classList.add("drag-activity-play");
    const page = document.createElement("div");
    page.classList.add("bloom-page");
    page.setAttribute("data-correct-sound", "none");
    page.setAttribute("data-wrong-sound", "none");
    for (const [name, value] of Object.entries(attributes)) {
        page.setAttribute(name, value);
    }
    for (const className of [
        "check-button",
        "try-again-button",
        "show-correct-button",
    ]) {
        const button = document.createElement("button");
        button.classList.add(className, "game-button");
        page.appendChild(button);
    }
    wrapper.appendChild(page);
    document.body.appendChild(wrapper);
    return page;
}

const needsCheck: WhatGameNeeds = {
    expectTaskValues: {},
    canPlayWithCheckButton: true,
    canPlayWithoutCheckButton: false,
};

// A script whose every task is recorded, and whose answer the test decides.
function makeScript(
    needs: WhatGameNeeds,
    makeTask: (
        page: HTMLElement,
        host: GameHost,
        values: TaskValues,
    ) => PlayingTask = () => ({}),
) {
    const started: TaskValues[] = [];
    let host: GameHost | undefined;
    const module: GameScriptModule = {
        declareWhatGameNeeds: () => needs,
        startGame: (page, h, values) => {
            started.push(values);
            host = h;
            return makeTask(page, h, values);
        },
    };
    return { module, started, host: () => host! };
}

const playOptions = {
    goToContentsPage: () => {},
    scriptFailed: (error: unknown) => {
        throw error;
    },
};

function startPlay(
    page: HTMLElement,
    module: GameScriptModule,
    getLanguage?: () => string,
) {
    const endPlay = vi.fn();
    const restore = recordDomState(page);
    play = new ScriptedPagePlay(
        page,
        module,
        module.declareWhatGameNeeds(),
        readTaskRows(page),
        restore,
        { ...playOptions, getLanguage },
    );
    setGoToPage(endPlay);
    play.start();
    return { endPlay };
}

const click = (element: Element | null) =>
    element!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
const button = (page: HTMLElement, className: string) =>
    page.querySelector<HTMLButtonElement>(`.${className}`)!;
const wrapperHas = (page: HTMLElement, className: string) =>
    page.parentElement!.classList.contains(className);
// Lets the handlers of promises that have already resolved (an answer that the script returned,
// a video's play) run. It waits for no time, only for the microtasks already queued and those
// that they queue.
const settle = async () => {
    for (let i = 0; i < 10; i++) {
        await Promise.resolve();
    }
};

describe("the table of tasks", () => {
    test("rows run in order with their values, with Next between them", async () => {
        const page = makePage({
            "data-game-tasks": JSON.stringify([
                { values: { count: 3 } },
                { values: { count: 6 } },
            ]),
        });
        const script = makeScript(
            { ...needsCheck, expectTaskValues: { count: "number" } },
            () => ({ isPlayersAnswerRight: () => true }),
        );
        startPlay(page, script.module);
        expect(script.started).toEqual([{ count: 3 }]);

        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();
        click(page.querySelector(".game-next-button"));

        expect(script.started).toEqual([{ count: 3 }, { count: 6 }]);
    });

    // Plays the page to its finish, answering every task right. Returns the values of the tasks played.
    async function playToFinish(attributes: Record<string, string>) {
        const page = makePage(attributes);
        const script = makeScript(needsCheck, () => ({
            isPlayersAnswerRight: () => true,
        }));
        startPlay(page, script.module);
        for (let i = 0; i < 20; i++) {
            script.host().enableCheckButton(true);
            click(button(page, "check-button"));
            await new Promise((resolve) => setTimeout(resolve));
            const tasksSoFar = script.started.length;
            const next = page.querySelector(".game-next-button");
            // The finished page has Play again beside its Next, which leaves the page.
            if (page.querySelector(".game-play-again-button")) break;
            click(next);
            expect(script.started.length).toBe(tasksSoFar + 1);
        }
        return script.started;
    }
    const fourTasks = [1, 2, 3, 4].map((n) => ({ values: { n } }));

    test("a skipped row may lack a value that the game needs", () => {
        const needs: WhatGameNeeds = {
            ...needsCheck,
            expectTaskValues: { n: "number" },
        };
        const page = makePage({});
        const row = { values: { n: 5 } };
        expect(
            findReasonToRefuse(page, needs, [row, { skip: true }]),
        ).toBeUndefined();
        expect(findReasonToRefuse(page, needs, [row, {}])?.detail).toBe(
            "2 (n)",
        );
    });

    test("a skipped row is not played", async () => {
        const tasks = fourTasks.map((row) => ({
            ...row,
            skip: row.values.n % 2 === 0,
        }));
        expect(
            await playToFinish({ "data-game-tasks": JSON.stringify(tasks) }),
        ).toEqual([{ n: 1 }, { n: 3 }]);
    });

    test("stopAfterTasks finishes the page after that many of the rows that are not skipped", async () => {
        const tasks = [{ ...fourTasks[0], skip: true }, ...fourTasks.slice(1)];
        expect(
            await playToFinish({
                "data-game-tasks": JSON.stringify(tasks),
                "data-game-settings": '{"stopAfterTasks":2}',
            }),
        ).toEqual([{ n: 2 }, { n: 3 }]);
    });

    test.each([
        // These numbers leave every row in its place. Shuffling again until the order differs would use the zeros after them.
        ["the author's own", [0.999, 0.999, 0.999], [1, 2, 3, 4]],
        ["another", [], [2, 3, 4, 1]],
    ])(
        "shuffled rounds come in the order that is drawn: %s",
        async (_, firstNumbers, expected) => {
            const random = vi.spyOn(Math, "random").mockReturnValue(0);
            firstNumbers.forEach((n) => random.mockReturnValueOnce(n));
            try {
                expect(
                    await playToFinish({
                        "data-game-tasks": JSON.stringify(fourTasks),
                        "data-game-settings": '{"shuffleTasks":true}',
                    }),
                ).toEqual(expected.map((n) => ({ n })));
            } finally {
                random.mockRestore();
            }
        },
    );

    test("stopAfterTasks of more rows than there are plays them all", async () => {
        expect(
            await playToFinish({
                "data-game-tasks": JSON.stringify(fourTasks),
                "data-game-settings": '{"stopAfterTasks":9}',
            }),
        ).toHaveLength(4);
    });

    test.each([
        ["every row skipped", '[{"skip":true}]', "{}"],
        ["a limit of no tasks", "[{}]", '{"stopAfterTasks":0}'],
    ])("%s cannot be played", (_, tasks, settings) => {
        const page = makePage({
            "data-game-tasks": tasks,
            "data-game-settings": settings,
        });
        const { module } = makeScript(needsCheck);
        const result = makeScriptedPagePlay(
            page,
            module,
            needsCheck,
            () => {},
            playOptions,
        );
        expect((result as ReasonToRefuse).id).toBe(
            "EditTab.Toolbox.DragActivity.RefuseUnreadable",
        );
    });

    test("a page with no table plays one task with no values", () => {
        const page = makePage();
        const script = makeScript(needsCheck);
        startPlay(page, script.module);

        expect(script.started).toEqual([{}]);
    });

    test("the page is put back between tasks", async () => {
        const page = makePage({
            "data-game-tasks": JSON.stringify([{}, {}]),
        });
        const script = makeScript(needsCheck, (p) => {
            const added = document.createElement("div");
            added.className = "added-by-script";
            p.appendChild(added);
            return { isPlayersAnswerRight: () => true };
        });
        startPlay(page, script.module);
        expect(page.querySelectorAll(".added-by-script").length).toBe(1);

        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();
        click(page.querySelector(".game-next-button"));

        expect(page.querySelectorAll(".added-by-script").length).toBe(1);
    });
});

test("the X, and Menu, take a click while a wrong answer shows, when the pieces do not", () => {
    const page = makePage({
        "data-game-settings": '{"keepPlayerOnPageUntilFinished":true}',
    });
    page.insertAdjacentHTML(
        "beforeend",
        '<div class="piece"></div><div data-game-button="menu"></div>',
    );
    startPlayingGamePage(page, () => {});
    const script = makeScript({
        ...needsCheck,
        canPlayWithCheckButton: false,
        canPlayWithoutCheckButton: true,
    });
    startPlay(page, script.module);
    const onClick = vi.fn();
    const x = page.querySelector(".game-exit-button")!;
    const menu = page.querySelector("[data-game-button]")!;
    const piece = page.querySelector(".piece")!;
    [x, menu, piece].forEach((e) => e.addEventListener("click", onClick));
    script.host().playerAnsweredWrong();

    click(piece);
    expect(onClick).toHaveBeenCalledTimes(0);
    click(x);
    expect(onClick).toHaveBeenCalledTimes(1);
    click(menu);
    expect(onClick).toHaveBeenCalledTimes(2);
});

test("a repeated picture leaves room for the largest number of the rounds that are played", () => {
    const page = makePage({
        "data-game-tasks": JSON.stringify([
            { values: { word: { es: "dos" }, count: 2 } },
            { values: { word: { en: "nine" }, count: 9 } },
        ]),
    });
    page.insertAdjacentHTML(
        "beforeend",
        '<div data-repeat="count"><div class="bloom-imageContainer" data-background="star.svg"></div></div>',
    );
    const repeated = page.querySelector<HTMLElement>("[data-repeat]")!;
    vi.spyOn(repeated, "clientWidth", "get").mockReturnValue(90);
    vi.spyOn(repeated, "clientHeight", "get").mockReturnValue(45);
    const needs: WhatGameNeeds = {
        ...needsCheck,
        expectTaskValues: { word: "text", count: "number" },
    };
    startPlay(page, makeScript(needs).module, () => "es");
    const picture = repeated.querySelector<HTMLElement>("[style*='star.svg']")!;
    expect(picture.style.width).toBe("45px");
});

test("the image of a round takes the place of a picture that repeats a value of the round, and of no other", () => {
    setGameMedia({ media: [{ id: "lion", image: "lion.png" }] });
    setGamesOfBook({
        g: {
            levels: [
                {
                    id: "l",
                    mediaPage: "media",
                    // A round can have a value with a name that the game uses too. The game's comes first.
                    rounds: [{ values: { count: 2, round: 2 } }],
                },
            ],
        },
    });
    try {
        const page = makePage({
            "data-game": "g",
            "data-played-by-script": "true",
        });
        const names = ["count", "round", "rounds", "total"];
        names.forEach((name) =>
            page.insertAdjacentHTML(
                "beforeend",
                `<div data-repeat="${name}"><div class="bloom-imageContainer" data-background="star.svg"></div></div>`,
            ),
        );
        const repeated = Array.from(
            page.querySelectorAll<HTMLElement>("[data-repeat]"),
        );
        repeated.forEach((element) => {
            vi.spyOn(element, "clientWidth", "get").mockReturnValue(90);
            vi.spyOn(element, "clientHeight", "get").mockReturnValue(45);
        });
        const needs: WhatGameNeeds = {
            ...needsCheck,
            expectTaskValues: { count: "number" },
        };
        startPlay(page, makeScript(needs).module);
        expect(
            repeated.map(
                (element) =>
                    /lion\.png|star\.svg/.exec(
                        element.querySelector(".repeated-pictures")!.innerHTML,
                    )![0],
            ),
        ).toEqual(["lion.png", "star.svg", "star.svg", "star.svg"]);
    } finally {
        setGameMedia({});
        setGamesOfBook({});
    }
});

describe("the language of the words in the rounds", () => {
    const box = (lang: string, classes = "") =>
        `<div class="bloom-editable bloom-visibility-code-on ${classes}" lang="${lang}">x</div>`;
    const playWord = (htmlOfPage: string, languageOfReader?: string) => {
        const page = makePage({
            "data-game-tasks": JSON.stringify([
                { values: { word: { es: "gato" } } },
            ]),
        });
        page.insertAdjacentHTML("beforeend", htmlOfPage);
        const script = makeScript({
            ...needsCheck,
            expectTaskValues: { word: "text" },
        });
        startPlay(
            page,
            script.module,
            languageOfReader ? () => languageOfReader : undefined,
        );
        return script.host().languageOfText();
    };

    test("is that of the book, also when another language comes first on the page", () => {
        expect(playWord(box("en") + box("es", "bloom-content1"))).toBe("es");
    });

    test("is the one that the reader chose, or that of the page when the game lacks it", () => {
        expect(playWord(box("en"), "es")).toBe("es");
        expect(playWord(box("es"), "fr")).toBe("es");
    });

    test("comes from another page when this one shows no text", () => {
        const other = document.createElement("div");
        other.innerHTML = box("es", "bloom-content1");
        document.body.appendChild(other);
        expect(playWord("")).toBe("es");
        other.remove();
    });
});

describe("the score on a later page", () => {
    test("is out of all the tasks when the player leaves after wrong answers only", () => {
        const page = makePage({
            "data-game-tasks": JSON.stringify([{}, {}, {}]),
        });
        const script = makeScript({
            ...needsCheck,
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: true,
        });
        forgetGameScores();
        startPlayingGamePage(page, () => {});
        startPlay(page, script.module);
        script.host().playerMovedWrong();

        const { getText } = getValuesOfLastGame();
        expect(getText("right", "en")).toBe("0");
        expect(getText("total", "en")).toBe("3");
    });

    test("is out of all the tasks, also when the player leaves after the first", async () => {
        const page = makePage({
            "data-game-tasks": JSON.stringify([{}, {}, {}]),
        });
        const script = makeScript(needsCheck, () => ({
            isPlayersAnswerRight: () => true,
        }));
        startPlayingGamePage(page, () => {});
        startPlay(page, script.module);
        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();

        const { getText } = getValuesOfLastGame();
        expect(getText("right", "en")).toBe("1");
        expect(getText("total", "en")).toBe("3");
        expect(getText("points", "en")).toBe("1");
        expect(getText("mostPoints", "en")).toBe("3");
    });
});

describe("the score on the page of a game", () => {
    test("is that of its own game, not of the last one played", () => {
        const play = (game: string, tasks: number) => {
            const page = makePage({
                "data-game": game,
                "data-game-tasks": JSON.stringify(Array(tasks).fill({})),
            });
            const script = makeScript({
                ...needsCheck,
                canPlayWithCheckButton: false,
                canPlayWithoutCheckButton: true,
            });
            startPlayingGamePage(page, () => {});
            startPlay(page, script.module);
            script.host().playerAnsweredRight();
        };
        forgetGameScores();
        play("first", 2);
        play("second", 4);
        const getTotal = (game: string) => {
            const page = document.createElement("div");
            page.setAttribute("data-game", game);
            return getValuesOfLastGame(page).getText("total", "en");
        };
        expect(getTotal("first")).toBe("2");
        expect(getTotal("second")).toBe("4");
        expect(getTotal("neverPlayed")).toBe("0");
    });
});

describe("refusing a page", () => {
    test("a row that lacks a declared value refuses the page", () => {
        const page = makePage({
            "data-game-tasks": JSON.stringify([
                { values: { count: 3 } },
                { values: {} },
            ]),
        });
        const reason = findReasonToRefuse(
            page,
            { ...needsCheck, expectTaskValues: { count: "number" } },
            readTaskRows(page),
        );
        expect(reason?.detail).toBe("2 (count)");
    });

    test("a page with Check whose script cannot play with one is refused, and so is the opposite", () => {
        const page = makePage();
        const noCheck: WhatGameNeeds = {
            expectTaskValues: {},
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: true,
        };
        page.setAttribute(
            "data-game-settings",
            JSON.stringify({ showCheckButton: true }),
        );
        expect(findReasonToRefuse(page, noCheck, [{}])).toBeDefined();

        page.setAttribute(
            "data-game-settings",
            JSON.stringify({ showCheckButton: false }),
        );
        expect(findReasonToRefuse(page, needsCheck, [{}])).toBeDefined();
        expect(findReasonToRefuse(page, noCheck, [{}])).toBeUndefined();
    });

    test("a choice is a word, and choices are a list of words", () => {
        const page = makePage();
        const needs: WhatGameNeeds = {
            ...needsCheck,
            expectTaskValues: { sign: "choice", moves: "choices" },
        };
        const reasonFor = (values: TaskValues) =>
            findReasonToRefuse(page, needs, [{ values }])?.detail;
        expect(reasonFor({ sign: "+", moves: ["up", "up"] })).toBeUndefined();
        expect(reasonFor({ sign: 1, moves: [] })).toBe("1 (sign: choice)");
        expect(reasonFor({ sign: "+", moves: "up" })).toBe(
            "1 (moves: choices)",
        );
    });

    test("a script that does its own dragging refuses a page with a Draggable element", () => {
        const page = makePage();
        const needs = { ...needsCheck, doesOwnDragging: true };
        expect(findReasonToRefuse(page, needs, [{}])).toBeUndefined();

        const piece = document.createElement("div");
        piece.setAttribute("data-draggable-id", "x");
        page.appendChild(piece);
        expect(findReasonToRefuse(page, needs, [{}])).toBeDefined();
    });

    test("a value of the wrong kind refuses the page", () => {
        const page = makePage();
        const needs = {
            ...needsCheck,
            expectTaskValues: {
                count: "number",
                beds: "elementIds",
            } as WhatGameNeeds["expectTaskValues"],
        };
        const good = { values: { count: 6, beds: ["a", "b"] } };
        expect(findReasonToRefuse(page, needs, [good])).toBeUndefined();

        const textCount = findReasonToRefuse(page, needs, [
            good,
            { values: { count: "6", beds: ["a"] } },
        ]);
        expect(textCount?.id).toBe(
            "EditTab.Toolbox.DragActivity.RefuseWrongKindOfValue",
        );
        expect(textCount?.detail).toBe("2 (count: number)");

        expect(
            findReasonToRefuse(page, needs, [
                { values: { count: 6, beds: "a" } },
            ])?.id,
        ).toBe("EditTab.Toolbox.DragActivity.RefuseWrongKindOfValue");
    });

    test("an empty table of tasks cannot be read", () => {
        const page = makePage({ "data-game-tasks": "[]" });
        expect(() => readTaskRows(page)).toThrow();
    });

    test("a page whose settings are not valid is refused, and the script does not start", () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({ allowTriesPerTask: "two" }),
        });
        const script = makeScript(needsCheck);
        const result = makeScriptedPagePlay(
            page,
            script.module,
            needsCheck,
            () => {},
            playOptions,
        );
        expect(result).not.toBeInstanceOf(ScriptedPagePlay);
        expect((result as ReasonToRefuse).id).toBe(
            "EditTab.Toolbox.DragActivity.RefuseUnreadable",
        );
        expect((result as ReasonToRefuse).detail).toContain(
            "allowTriesPerTask",
        );
        expect(script.started).toEqual([]);
    });

    test("a page that has what the script needs gets a play, ready to start", () => {
        const page = makePage();
        const script = makeScript(needsCheck);
        const result = makeScriptedPagePlay(
            page,
            script.module,
            needsCheck,
            () => {},
            playOptions,
        );
        expect(result).toBeInstanceOf(ScriptedPagePlay);
        expect(script.started).toEqual([]);
    });
});

describe("Check and the reports", () => {
    test("Check stays disabled until the script enables it", () => {
        const page = makePage();
        let checked = 0;
        const script = makeScript(needsCheck, () => ({
            isPlayersAnswerRight: () => {
                checked++;
                return true;
            },
        }));
        startPlay(page, script.module);

        expect(button(page, "check-button").disabled).toBe(true);
        click(button(page, "check-button"));
        expect(checked).toBe(0);

        script.host().enableCheckButton(true);
        expect(button(page, "check-button").disabled).toBe(false);
        click(button(page, "check-button"));
        expect(checked).toBe(1);
    });

    test("with a limit of two tries, a wrong answer offers Try Again, and the second ends the page", async () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({ allowTriesPerTask: 2 }),
        });
        const script = makeScript(needsCheck, () => ({
            isPlayersAnswerRight: () => false,
        }));
        startPlay(page, script.module);

        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();
        expect(wrapperHas(page, "drag-activity-wrong")).toBe(true);
        expect(wrapperHas(page, "game-page-finished")).toBe(false);

        click(button(page, "try-again-button"));
        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();
        expect(wrapperHas(page, "game-page-finished")).toBe(true);
        expect(page.querySelector(".game-next-button")).not.toBeNull();
        expect(page.querySelector(".game-play-again-button")).not.toBeNull();
    });

    test("a row's allowTries replaces the page's limit", async () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({ allowTriesPerTask: 3 }),
            "data-game-tasks": JSON.stringify([{ allowTries: 1 }]),
        });
        const script = makeScript(needsCheck, () => ({
            isPlayersAnswerRight: () => false,
        }));
        startPlay(page, script.module);

        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();

        expect(wrapperHas(page, "game-page-finished")).toBe(true);
    });

    test("the default Try Again starts the task again with the same values", async () => {
        const page = makePage({
            "data-game-tasks": JSON.stringify([{ values: { count: 6 } }]),
        });
        const stops = vi.fn();
        const script = makeScript(
            { ...needsCheck, expectTaskValues: { count: "number" } },
            () => ({ isPlayersAnswerRight: () => false, stopGame: stops }),
        );
        startPlay(page, script.module);
        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();

        click(button(page, "try-again-button"));

        expect(stops).toHaveBeenCalledTimes(1);
        expect(script.started).toEqual([{ count: 6 }, { count: 6 }]);
        expect(button(page, "check-button").disabled).toBe(true);
    });

    test("Try Again that keeps the work calls removeWhatCheckShowed and leaves the page alone", async () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({
                tryAgainKeepsPlayersWork: true,
            }),
        });
        const removed = vi.fn();
        const script = makeScript(needsCheck, (p) => ({
            isPlayersAnswerRight: () => {
                p.setAttribute("data-player-work", "3 beans");
                return false;
            },
            removeWhatCheckShowed: removed,
        }));
        startPlay(page, script.module);
        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();

        click(button(page, "try-again-button"));

        expect(removed).toHaveBeenCalledTimes(1);
        expect(script.started.length).toBe(1);
        expect(page.getAttribute("data-player-work")).toBe("3 beans");
        expect(button(page, "check-button").disabled).toBe(false);
    });

    test("Try Again on a page that keeps the work is a fresh start for a script that cannot keep it", async () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({
                tryAgainKeepsPlayersWork: true,
            }),
        });
        const stops = vi.fn();
        const script = makeScript(needsCheck, (p) => ({
            isPlayersAnswerRight: () => {
                p.setAttribute("data-player-work", "puppy's bed");
                return false;
            },
            stopGame: stops,
        }));
        startPlay(page, script.module);
        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();

        click(button(page, "try-again-button"));

        expect(stops).toHaveBeenCalledTimes(1);
        expect(script.started.length).toBe(2);
        expect(page.hasAttribute("data-player-work")).toBe(false);
    });

    test("Try Again on a page that keeps the work leaves the pieces where they are after Bloom's own check", async () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({
                tryAgainKeepsPlayersWork: true,
            }),
        });
        const stops = vi.fn();
        // No isPlayersAnswerRight: Bloom checks the pieces. Its target wants two beans, and the page
        // has only one, so the answer is wrong.
        const target = document.createElement("div");
        target.setAttribute("data-target-of", "bean");
        target.setAttribute("data-target-count", "2");
        Object.defineProperty(target, "offsetWidth", { value: 100 });
        const piece = document.createElement("div");
        piece.setAttribute("data-draggable-id", "bean");
        page.append(target, piece);
        const script = makeScript(needsCheck, () => ({ stopGame: stops }));
        startPlay(page, script.module);
        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();
        expect(wrapperHas(page, "drag-activity-wrong")).toBe(true);
        piece.setAttribute("data-player-work", "moved");

        click(button(page, "try-again-button"));

        expect(stops).not.toHaveBeenCalled();
        expect(script.started.length).toBe(1);
        expect(piece.getAttribute("data-player-work")).toBe("moved");
    });

    test("a move reported wrong uses no try", () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({ allowTriesPerTask: 1 }),
        });
        const noCheck: WhatGameNeeds = {
            expectTaskValues: {},
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: true,
        };
        const script = makeScript(noCheck);
        startPlay(page, script.module);

        script.host().playerMovedWrong();
        script.host().playerMovedWrong();

        expect(wrapperHas(page, "game-page-finished")).toBe(false);
        expect(play!.movesWrong).toBe(2);
        script.host().playerAnsweredWrong();
        expect(wrapperHas(page, "game-page-finished")).toBe(true);

        // The page is finished, so a late report of a move counts for nothing.
        script.host().playerMovedWrong();
        script.host().playerMovedRight();
        expect(play!.movesWrong).toBe(2);
        expect(play!.movesRight).toBe(0);
    });

    test("a page without Check shows none, and the script's report finishes the answer", () => {
        const page = makePage();
        const noCheck: WhatGameNeeds = {
            expectTaskValues: {},
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: true,
        };
        const script = makeScript(noCheck);
        startPlay(page, script.module);

        expect(wrapperHas(page, "game-page-hides-check")).toBe(true);
        expect(wrapperHas(page, "game-page-judges-nothing")).toBe(false);
        script.host().playerAnsweredRight();
        expect(wrapperHas(page, "drag-activity-correct")).toBe(true);
        expect(play!.tasksRight).toBe(1);
    });

    test("a page whose script judges nothing shows no button and no result screen", () => {
        const page = makePage();
        const script = makeScript({
            expectTaskValues: {},
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: false,
            judgesAnswers: false,
        });
        startPlay(page, script.module);

        expect(wrapperHas(page, "game-page-judges-nothing")).toBe(true);
        script.host().playerAnsweredRight();
        expect(wrapperHas(page, "drag-activity-correct")).toBe(false);

        // Nor does the script's finishPage add Next and Play again.
        script.host().finishPage();
        expect(page.querySelector(".game-finished-buttons")).toBeNull();

        play!.stop();
        expect(wrapperHas(page, "game-page-judges-nothing")).toBe(false);
    });

    test("Next on the finished page ends play, and Play again starts from the first task", async () => {
        const page = makePage({
            "data-game-tasks": JSON.stringify([
                { values: { n: 1 } },
                { values: { n: 2 } },
            ]),
        });
        const script = makeScript(
            { ...needsCheck, expectTaskValues: { n: "number" } },
            () => ({ isPlayersAnswerRight: () => true }),
        );
        const { endPlay } = startPlay(page, script.module);
        for (let i = 0; i < 2; i++) {
            script.host().enableCheckButton(true);
            click(button(page, "check-button"));
            await settle();
            if (i === 0) click(page.querySelector(".game-next-button"));
        }
        expect(play!.tasksRight).toBe(2);

        click(page.querySelector(".game-play-again-button"));
        expect(script.started.map((v) => v.n)).toEqual([1, 2, 1]);
        expect(play!.tasksRight).toBe(0);

        for (let i = 0; i < 2; i++) {
            script.host().enableCheckButton(true);
            click(button(page, "check-button"));
            await settle();
            if (i === 0) click(page.querySelector(".game-next-button"));
        }
        click(page.querySelector(".game-next-button"));
        expect(endPlay).toHaveBeenCalledTimes(1);
    });
});

describe("Bloom's dragging on a scripted page", () => {
    test("pieceWasDropped hears each drop, and false sends the piece back", () => {
        const page = makePage();
        const heard: [HTMLElement, HTMLElement | undefined][] = [];
        const script = makeScript(needsCheck, () => ({
            pieceWasDropped: (piece, target) => {
                heard.push([piece, target]);
                return false;
            },
        }));
        startPlay(page, script.module);
        const piece = document.createElement("div");
        const target = document.createElement("div");

        const answer = mocks.dropListener!(piece, target);

        expect(heard).toEqual([[piece, target]]);
        expect(answer).toBe(false);
    });

    test("Bloom's own check is used when the script gives no isPlayersAnswerRight", async () => {
        const page = makePage();
        const script = makeScript(needsCheck);
        startPlay(page, script.module);

        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();

        // No piece has a target, so every piece is where it belongs.
        expect(wrapperHas(page, "drag-activity-correct")).toBe(true);
        expect(isDragAnswerRight(page)).toBe(true);
    });
});

describe("isDragAnswerRight", () => {
    test("on targets that share an id, any piece with that id is right", () => {
        const page = makePage();
        const add = (attribute: string, id: string, left: number) => {
            const elt = document.createElement("div");
            elt.setAttribute(attribute, id);
            Object.defineProperties(elt, {
                offsetLeft: { value: left, writable: true },
                offsetWidth: { value: 20 },
                offsetHeight: { value: 20 },
            });
            page.appendChild(elt);
            return elt;
        };
        add("data-target-of", "capital", 0);
        add("data-target-of", "capital", 100);
        const first = add("data-draggable-id", "capital", 100);
        add("data-draggable-id", "capital", 0);
        expect(isDragAnswerRight(page)).toBe(true);

        // As on a target with an id of its own, the piece need not be in the middle.
        (first as any).offsetLeft = 105;
        expect(isDragAnswerRight(page)).toBe(true);

        // Both on one target leaves the other empty.
        (first as any).offsetLeft = 0;
        expect(isDragAnswerRight(page)).toBe(false);
    });
});

describe("blockPagePlay", () => {
    test("the page's buttons and pieces hear nothing until play is unblocked", () => {
        const page = makePage();
        const check = button(page, "check-button");
        const piece = document.createElement("div");
        page.appendChild(piece);
        const heard: string[] = [];
        check.addEventListener("click", () => heard.push("check"));
        piece.addEventListener("pointerdown", () => heard.push("drag"), {
            capture: true,
        });

        const unblock = blockPagePlay(page);
        click(check);
        piece.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        expect(heard).toEqual([]);

        unblock();
        click(check);
        piece.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        expect(heard).toEqual(["check", "drag"]);
    });
});

describe("videos", () => {
    test("each task plays the page's videos from their beginning", async () => {
        const page = makePage({
            "data-game-tasks": JSON.stringify([{}, {}]),
        });
        const video = document.createElement("video");
        page.appendChild(video);
        const played: number[] = [];
        video.pause = () => {};
        video.play = () => {
            played.push(video.currentTime);
            return Promise.resolve();
        };
        const script = makeScript(needsCheck, () => ({
            isPlayersAnswerRight: () => true,
        }));
        startPlay(page, script.module);
        await settle();
        expect(played).toEqual([0]);

        video.currentTime = 5;
        script.host().enableCheckButton(true);
        click(button(page, "check-button"));
        await settle();
        click(button(page, "game-next-button"));
        await settle();

        expect(played).toEqual([0, 0]);
    });

    test("a trimmed video starts at its clip's start, and a result video waits for its answer", async () => {
        const page = makePage();
        const makeVideo = (parent: HTMLElement, src: string) => {
            const video = document.createElement("video");
            const source = document.createElement("source");
            source.setAttribute("src", src);
            video.appendChild(source);
            parent.appendChild(video);
            return video;
        };
        const instruction = makeVideo(page, "video/abc.mp4#t=4.5,10");
        const wrongItem = document.createElement("div");
        wrongItem.classList.add("drag-item-wrong");
        page.appendChild(wrongItem);
        const hint = makeVideo(wrongItem, "video/def.mp4");
        const played: string[] = [];
        for (const [name, video] of [
            ["instruction", instruction],
            ["hint", hint],
        ] as const) {
            video.pause = () => {};
            video.play = () => {
                played.push(`${name} at ${video.currentTime}`);
                return Promise.resolve();
            };
        }
        startPlay(page, makeScript(needsCheck).module);
        await settle();

        expect(played).toEqual(["instruction at 4.5"]);
    });
});

describe("readTextOf", () => {
    test("returns the text of the language that the page shows", () => {
        const box = document.createElement("div");
        box.innerHTML = `<div class="bloom-editable" lang="fr">chat</div>
            <div class="bloom-editable bloom-visibility-code-on" lang="en"> cat </div>`;

        expect(readTextOf(box)).toBe("cat");
    });
});

describe("recordDomState", () => {
    test("puts back attributes, text and children", () => {
        const root = document.createElement("div");
        root.innerHTML = `<p class="a">one</p><p>two</p>`;
        const restore = recordDomState(root);
        const first = root.firstElementChild!;
        first.setAttribute("class", "b");
        first.firstChild!.nodeValue = "changed";
        root.appendChild(document.createElement("span"));
        root.lastElementChild!.previousElementSibling!.remove();

        restore();

        expect(root.innerHTML).toBe(`<p class="a">one</p><p>two</p>`);
        expect(root.firstElementChild).toBe(first);
    });
});

describe("reports that come too late", () => {
    test("an answer that the script works out after play ended changes nothing", async () => {
        const page = makePage();
        let answer: (isRight: boolean) => void = () => {};
        const script = makeScript(needsCheck, () => ({
            isPlayersAnswerRight: () =>
                new Promise<boolean>((resolve) => (answer = resolve)),
        }));
        startPlay(page, script.module);
        script.host().enableCheckButton(true);
        click(button(page, "check-button"));

        play!.stop();
        play = undefined;
        answer(true);
        await settle();

        expect(wrapperHas(page, "drag-activity-correct")).toBe(false);
        expect(page.querySelector(".game-finished-buttons")).toBeNull();
    });

    test("a report from the host after play ended changes nothing", () => {
        const page = makePage();
        const noCheck: WhatGameNeeds = {
            expectTaskValues: {},
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: true,
        };
        const script = makeScript(noCheck);
        startPlay(page, script.module);
        const host = script.host();

        play!.stop();
        play = undefined;
        host.playerAnsweredRight();
        host.finishPage();

        expect(wrapperHas(page, "drag-activity-correct")).toBe(false);
        expect(page.querySelector(".game-finished-buttons")).toBeNull();
    });

    test("a report from a task that Try Again replaced does not count for the new one", async () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({ allowTriesPerTask: 2 }),
        });
        const noCheck: WhatGameNeeds = {
            expectTaskValues: {},
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: true,
        };
        const script = makeScript(noCheck);
        startPlay(page, script.module);
        const firstHost = script.host();
        firstHost.playerAnsweredWrong();
        click(button(page, "try-again-button"));
        expect(script.host(), "test setup: a new task").not.toBe(firstHost);

        firstHost.playerAnsweredWrong();

        expect(wrapperHas(page, "drag-activity-wrong")).toBe(false);
        expect(wrapperHas(page, "game-page-finished")).toBe(false);
    });
});

describe("a page that shows no result screens", () => {
    test("goes on playing after a wrong answer with tries left", () => {
        const page = makePage({
            "data-game-settings": JSON.stringify({ showResultScreens: false }),
        });
        const noCheck: WhatGameNeeds = {
            expectTaskValues: {},
            canPlayWithCheckButton: false,
            canPlayWithoutCheckButton: true,
        };
        const script = makeScript(noCheck);
        startPlay(page, script.module);

        script.host().playerAnsweredWrong();
        expect(wrapperHas(page, "drag-activity-wrong")).toBe(false);

        script.host().playerAnsweredRight();
        expect(play!.tasksRight).toBe(1);
    });
});
