import { getOwnText, showValuesOnPage } from "./gameValues";
import { kGameExitButtonClass } from "./gameExitButton";
import { getLanguageOfTextIn } from "./gamePageDirection";
import {
    areInterchangeableTargetsRight,
    classSetter,
    findPiecesOn,
    getAudioSentencesOfVisibleEditables,
    getTarget,
    hasInterchangeableTargets,
    kTargetCountAttribute,
    playCorrectOrWrongSound,
    prepareDraggables,
    reportScoreToHost,
    setReportPieceDropped,
    showCorrectOrWrongItems,
    shuffle,
    stopVideosOfHost,
} from "./dragActivityRuntime";
import { setCheckButtonEnabled } from "./checkButton";
import { holdGameButtons } from "./doubleTap";
import { startGettingAttention } from "./getAttention";
import {
    goToPageOfBook,
    kGamePageHidesCheckClass,
    kGamePageHidesShowAnswerClass,
    markGamePageFinished,
    getPointsFor,
    getValuesOfScore,
    OwnValues,
    noteGameNotYetAnswered,
    recordScoreOfPage,
    removeWhatFinishingAdded,
    showNextAndPlayAgain,
    showNextButton,
    ScoreOfPage,
    startPlayingGamePage,
} from "./gamePagePlay";
import {
    markItemUsed,
    scrollDrawersToStart,
    setReportItemChosen,
} from "./gameDrawerPlay";
import { getLevelOfPage, kGameButtonAttribute } from "./gamesOfBook";
import {
    GamePageSettings,
    readGamePageSettings,
    readSettingsObject,
} from "./gamePageSettings";
import {
    cancelVideoFirstFramePriming,
    hideVideoAutoplayBlockedHint,
    isPrimingFirstFrame,
    isTransientVideoPlayFailure,
    playAllAudio,
    PlayCompleted,
    showVideoAutoplayBlockedHint,
    showVideoFirstFrameWhenReady,
    stopNarration,
    stopPlayAllVideoPlayback,
    urlPrefix,
} from "./narration";

// Playing a game page whose play comes from a script (data-game-script), in bloom-player and in the
// Play tab of Bloom's editor, by the API of design.md §3 and the states of play of §4
// (docs/scripted-games in BloomDesktop), limited to what is decided. gameScript.ts loads the script
// and starts and stops this.
//
// The page holds the table of tasks (data-game-tasks, §2.2) and the settings (data-game-settings,
// §2.1), or, when it is in a game of the book, the game holds the rounds and some of the settings (gamesOfBook.ts).
// Bloom imports the script, asks it what the page must supply (declareWhatGameNeeds), refuses a page that lacks it,
// and then runs the tasks in turn: it calls startGame for each with the row's values, counts the tries, and shows
// Bloom's Check, Try Again, Show Answer, Next and Play again buttons and the author's Correct and Wrong screens.
// gamePagePlay.ts adds the page's tasks to its score,
// carries out keepPlayerOnPageUntilFinished, and makes the Next and Play again buttons, as on every
// game page.

// The values of one task, by the names that the script declares.
export type TaskValues = Record<
    string,
    number | number[] | boolean | string | string[]
>;

// A value of the kind "text", as the page has it: its text in each language, by tag. The script gets the
// text in the language that is being shown.
type TextByLanguage = Record<string, string>;
type AuthoredValues = Record<string, TaskValues[string] | TextByLanguage>;

// The kinds of value that a task can hold (design §3.1).
export type ValueKind =
    | "number"
    | "numbers"
    | "boolean"
    | "elementId"
    | "elementIds"
    | "thingValue"
    // One of the choices that the script offers the author, or a list of them, such as the moves of a robot.
    | "choice"
    | "choices"
    // Text that the reader sees. A row that lacks it in the language being shown is not played.
    | "text";

// What a script's declareWhatGameNeeds returns (design §3.1), limited to what is decided.
export type WhatGameNeeds = {
    // The values that each row must give, by name.
    expectTaskValues: Record<string, ValueKind>;
    canPlayWithCheckButton: boolean;
    canPlayWithoutCheckButton: boolean;
    // false: the script judges no answers (design §4.17). Default true.
    judgesAnswers?: boolean;
    // true: a right answer gives no point by itself. The script gives them all, with addPoints, and says how many there
    // are to get with setValue("mostPoints", …).
    scoresItself?: boolean;
    // true: the script drags its own pieces, and no element of the page may be a piece of Bloom's
    // dragging. Default false.
    doesOwnDragging?: boolean;
};

type AnswerResult = boolean | { isRight: boolean; wrongAnswer?: string };

// What startGame returns (design §3.2).
export type PlayingTask = {
    isPlayersAnswerRight?: () => AnswerResult | Promise<AnswerResult>;
    removeWhatCheckShowed?: () => void;
    showRightAnswer?: () => void;
    stopGame?: () => void;
    pieceWasDropped?: (
        piece: HTMLElement,
        target: HTMLElement | undefined,
    ) => boolean | void;
    // The reader chose an item of a drawer that is no piece: by a tap, by dragging it out, or by the keyboard, as the drawer allows. A script that has this gets no
    // click for it.
    itemWasChosen?: (item: HTMLElement) => void;
};

// What a script gets from Bloom (design §3.3), limited to what is decided.
export type GameHost = {
    enableCheckButton(isEnabled: boolean): void;
    playerAnsweredRight(): void;
    // The answer, in a few words or a number, is for the record of the game.
    playerAnsweredWrong(answer?: string | number): void;
    playerMovedRight(): void;
    // A wrong move counts as a wrong try for the score, and leaves the tries that the page allows as they are.
    playerMovedWrong(answer?: string | number): void;
    addPoints(points: number): void;
    // A value of the script's own, such as coins, that the texts and repeated pictures of this page, and of a page
    // after the game, can show (gameValues.ts).
    setValue(name: string, value: string | number): void;
    finishPage(): void;
    goToNextPage(): void;
    goToContentsPage(): void;
    goToPage(pageId: string): void;
    prepareDraggables(): void;
    findPiecesOn(target: HTMLElement): HTMLElement[];
    // An item of a drawer has been used up. It stays in its place, faded, or leaves, as its drawer says, until the task ends.
    itemWasUsed(item: HTMLElement): void;
    urlOfBookFile(fileName: string): string;
    playRecordingOf(textBox: HTMLElement): Promise<void>;
    readTextOf(textBox: HTMLElement): string;
    keepAcrossTasks(): Record<string, unknown>;
    // The tag of the language of the task's texts, for the lang of the element that shows one.
    languageOfText(): string;
};

// What the module named by data-game-script exports (design §3.1).
export type GameScriptModule = {
    declareWhatGameNeeds(): WhatGameNeeds;
    startGame(page: HTMLElement, host: GameHost, task: TaskValues): PlayingTask;
};

// One row of the page's table of tasks (design §2.2).
export type TaskRow = {
    // Stays with the row when the author changes it or moves it, so that a record can say which row was played.
    id?: string;
    values?: AuthoredValues;
    // Replaces the page's allowTriesPerTask for this row.
    allowTries?: number;
    // true: the row stays in the author's table, but is not played.
    skip?: boolean;
};

// What the player did in one task, with no opinion on it: the page's scoring makes the score from this, and a
// report to somebody else can count in another way.
export type TaskRecord = {
    id?: string;
    values?: AuthoredValues;
    // Counts wrong moves too.
    wrongTries: number;
    // Those that the script told.
    wrongAnswers: (string | number)[];
    isRight: boolean;
    milliseconds: number;
};

export const kGameTasksAttribute = "data-game-tasks";

// Classes put on the element just outside the page, like those of gamePagePlay.ts: a scripted page
// that shows no Check button, and one whose script judges no answers, so shows no game button. The
// stylesheets of bloom-player and of Bloom's Games template honor them.
export const kGamePageJudgesNothingClass = "game-page-judges-nothing";

// The page's rows. A page with no table has one task with no values (design §2.2). Throws when the
// attribute is not a JSON array.
export function readTaskRows(page: HTMLElement): TaskRow[] {
    // A page of a game has none of its own. A page from before there were games does.
    const level = getLevelOfPage(page);
    if (level) return level.rounds.length ? level.rounds : [{}];
    const json = page.getAttribute(kGameTasksAttribute);
    if (!json) {
        return [{}];
    }
    const rows = JSON.parse(json);
    if (!Array.isArray(rows) || rows.length === 0) {
        throw new Error(
            `${kGameTasksAttribute} must be a JSON array of at least one task: ${json}`,
        );
    }
    return rows;
}

// Whether a task's value is of the kind that the script declared for it (design §3.1).
function isValueOfKind(value: unknown, kind: ValueKind): boolean {
    const isList = (isItem: (item: unknown) => boolean) =>
        Array.isArray(value) && value.every(isItem);
    const isNumber = (item: unknown) =>
        typeof item === "number" && Number.isFinite(item);
    const isString = (item: unknown) => typeof item === "string";
    switch (kind) {
        case "number":
            return isNumber(value);
        case "numbers":
            return isList(isNumber);
        case "boolean":
            return typeof value === "boolean";
        case "elementId":
        case "choice":
            return isString(value);
        case "text":
            return (
                typeof value === "object" &&
                value !== null &&
                !Array.isArray(value) &&
                Object.keys(value).every((tag) =>
                    isString((value as TextByLanguage)[tag]),
                )
            );
        case "elementIds":
        case "choices":
            return isList(isString);
        default:
            // A thing's value may be any single value.
            return isNumber(value) || isString(value);
    }
}

// Why Bloom cannot play the page with this script, or undefined when it can (design §3.1, §2.7
// item 4). Each reason is the l10n id and English words of a message, with its one parameter.
// detail fills the message's {0}, for a message that has one.
export type ReasonToRefuse = { id: string; english: string; detail?: string };

export function findReasonToRefuse(
    page: HTMLElement,
    needs: WhatGameNeeds,
    rows: TaskRow[],
): ReasonToRefuse | undefined {
    for (const [name, kind] of Object.entries(needs.expectTaskValues ?? {})) {
        const missing = rows.findIndex(
            (row) => !row.skip && !(name in (row.values ?? {})),
        );
        if (missing >= 0) {
            return {
                id: "EditTab.Toolbox.DragActivity.RefuseMissingValue",
                english:
                    "Task {0} of this page does not give a value that its game needs.",
                detail: `${missing + 1} (${name})`,
            };
        }
        const wrongKind = rows.findIndex(
            (row) => !row.skip && !isValueOfKind(row.values![name], kind),
        );
        if (wrongKind >= 0) {
            return {
                id: "EditTab.Toolbox.DragActivity.RefuseWrongKindOfValue",
                english:
                    "Task {0} of this page gives a value of the wrong kind for its game.",
                detail: `${wrongKind + 1} (${name}: ${kind})`,
            };
        }
    }
    if (needs.judgesAnswers !== false) {
        const showCheckButton = doesPageShowCheckButton(page, needs);
        if (showCheckButton && !needs.canPlayWithCheckButton) {
            return {
                id: "EditTab.Toolbox.DragActivity.RefuseCheckButton",
                english:
                    "This page has a Check button, but its game cannot be played with one.",
            };
        }
        if (!showCheckButton && !needs.canPlayWithoutCheckButton) {
            return {
                id: "EditTab.Toolbox.DragActivity.RefuseNoCheckButton",
                english:
                    "This page has no Check button, but its game needs one.",
            };
        }
    }
    if (needs.doesOwnDragging && page.querySelector("[data-draggable-id]")) {
        return {
            id: "EditTab.Toolbox.DragActivity.RefuseDraggableWithOwnDragging",
            english:
                "This page's game moves its own pieces, so no element of the page may be Draggable.",
        };
    }
    return undefined;
}

// Whether the page shows a Check button: its showCheckButton setting, or, when it names none,
// whether the script can play with one (design §2.1 gives true as the default; a script that cannot
// play with Check, such as the Mouse game, would otherwise be refused on every page that leaves the
// setting out).
function doesPageShowCheckButton(
    page: HTMLElement,
    needs: WhatGameNeeds,
): boolean {
    const setting = readSettingsObject(page).showCheckButton;
    return typeof setting === "boolean"
        ? setting
        : needs.canPlayWithCheckButton;
}

// Bloom's own check, for a page with Check whose script gives no isPlayersAnswerRight (design §2.7
// item 2): every piece that has a target is on it, except that a target whose answer is a count
// holds that many of its own pieces, and each of several targets that share an id holds any piece with
// that id. A target that the page's language hides asks nothing.
export function isDragAnswerRight(page: HTMLElement): boolean {
    const countTargets = Array.from(
        page.querySelectorAll<HTMLElement>(`[${kTargetCountAttribute}]`),
    );
    const piecesRight = Array.from(
        page.querySelectorAll<HTMLElement>("[data-draggable-id]"),
    ).every((piece) => {
        if (hasInterchangeableTargets(piece)) {
            return true; // areInterchangeableTargetsRight judges its targets.
        }
        const target = getTarget(piece);
        if (!target || isHidden(target) || countTargets.includes(target)) {
            return true;
        }
        return findPiecesOn(target).includes(piece);
    });
    const countsRight = countTargets.every((target) => {
        if (isHidden(target)) return true;
        const ownId = target.getAttribute("data-target-of");
        const wanted = parseInt(
            target.getAttribute(kTargetCountAttribute)!,
            10,
        );
        return (
            findPiecesOn(target).filter(
                (piece) => piece.getAttribute("data-draggable-id") === ownId,
            ).length === wanted
        );
    });
    return (
        piecesRight &&
        countsRight &&
        areInterchangeableTargetsRight(
            page,
            (piece, target) => findPiecesOn(target).includes(piece),
            false,
        )
    );
}

const isHidden = (elt: HTMLElement) =>
    elt.offsetWidth === 0 && elt.offsetHeight === 0;

// What the code that starts a scripted page gives its play. The words of Next and Play again, and what
// going to a page does, come from the host as for every game page (setGameButtonWords and setGoToPage
// in gamePagePlay.ts).
export type ScriptedPageOptions = {
    goToContentsPage: () => void;
    // The language that the reader chose. Without it, or when no round has its texts in that language, the
    // rounds are in the language of the text that shows on the page.
    getLanguage?: () => string | undefined;
    // The script threw an error, so the page cannot be played on.
    scriptFailed: (error: unknown) => void;
};

// The state of play of one task (design §4.16). "result" shows a wrong answer that can be tried again;
// "taskOver" waits for Next, after any task but the last.
type PlayState = "playing" | "checking" | "result" | "taskOver" | "finished";

// Keeps the player's taps, clicks and drags from reaching anything on the page, such as the
// ordinary game that bloom-player set up there, until the function it returns is called. Its
// listeners capture at the page, so they run before those of the page's buttons and pieces.
export function blockPagePlay(page: HTMLElement): () => void {
    const block = (e: Event) => {
        e.stopImmediatePropagation();
        e.preventDefault();
    };
    moveEventTypes.forEach((type) =>
        page.addEventListener(type, block, { capture: true }),
    );
    return () =>
        moveEventTypes.forEach((type) =>
            page.removeEventListener(type, block, { capture: true }),
        );
}

// The play of a scripted page, ready to start, or why Bloom refuses to play the page: it lacks
// what the script needs, or its table of tasks or its settings cannot be read.
export function makeScriptedPagePlay(
    page: HTMLElement,
    module: GameScriptModule,
    needs: WhatGameNeeds,
    restoreAuthoredState: () => void,
    options: ScriptedPageOptions,
): ScriptedPagePlay | ReasonToRefuse {
    try {
        const rows = readTaskRows(page);
        if (rows.every((row) => row.skip)) {
            throw new Error("every task is skipped");
        }
        const limit = readSettingsObject(page).stopAfterTasks;
        if (
            limit !== undefined &&
            !(Number.isInteger(limit) && (limit as number) >= 1)
        ) {
            throw new Error(
                `stopAfterTasks must be a whole number of 1 or more, not ${JSON.stringify(limit)}`,
            );
        }
        return (
            findReasonToRefuse(page, needs, rows) ??
            new ScriptedPagePlay(
                page,
                module,
                needs,
                rows,
                restoreAuthoredState,
                options,
            )
        );
    } catch (e) {
        return {
            id: "EditTab.Toolbox.DragActivity.RefuseUnreadable",
            english:
                "Bloom cannot read this page's game settings or tasks: {0}",
            detail: (e as Error).message,
        };
    }
}

// Whether the player has paused the book, which holds back the videos and the recording that a task
// starts. bloom-player says so; Bloom's Play tab has no Pause.
let isMediaPaused = false;
let playingPagePlay: ScriptedPagePlay | undefined;

export function setScriptedPageMediaPaused(isPaused: boolean): void {
    if (isPaused === isMediaPaused) {
        return;
    }
    isMediaPaused = isPaused;
    playingPagePlay?.pausedOrResumed();
}

// Playing one scripted page from its first task to its finish, and again with Play again.
export class ScriptedPagePlay {
    private readonly settings: GamePageSettings;
    private readonly rawSettings: Record<string, unknown>;
    private readonly judgesAnswers: boolean;
    private readonly showCheckButton: boolean;
    // The rows that play, by their numbers in the table, in the order in which they do.
    private order: number[] = [];
    // The language of the texts of those rows.
    private language = "";
    private taskNumber = 0;
    private triesUsed = 0;
    private task: PlayingTask = {};
    private state: PlayState = "playing";
    private checkEnabled = false;
    // What the script keeps across the page's tasks (host.keepAcrossTasks).
    private readonly kept: Record<string, unknown> = {};
    // The tasks that have ended.
    public readonly records: TaskRecord[] = [];
    // The page's score while it is open: the tasks that count as right, and the points, by the page's scoring, plus
    // what the script added with addPoints.
    public tasksRight = 0;
    public points = 0;
    private wrongTries = 0;
    private wrongAnswers: (string | number)[] = [];
    private taskStarted = 0;
    private ownValues: OwnValues = {};
    public movesRight = 0;
    public movesWrong = 0;
    // Counts the tasks started (and play ending), so that a report from a task that has ended, or
    // from after play ended, is ignored: each task gets a host of its own.
    private generation = 0;
    // The videos that the task plays one after the other: the one that is playing, and those that wait.
    private taskVideos: HTMLVideoElement[] = [];
    // What goes on when the player resumes: the video that was playing or about to play when the book was
    // paused, and the recording of a task that started while it was.
    private resumeVideo: () => void = () => {};
    private recordingToStart: HTMLElement | undefined;
    // Settles the promise of the recording that is playing (host.playRecordingOf).
    private endRecording: () => void = () => {};

    // restoreAuthoredState puts the page back as it was recorded before the first task (design
    // §4.1), which the caller did.
    public constructor(
        private readonly page: HTMLElement,
        private readonly module: GameScriptModule,
        private readonly needs: WhatGameNeeds,
        private readonly rows: TaskRow[],
        private readonly restoreAuthoredState: () => void,
        private readonly options: ScriptedPageOptions,
    ) {
        this.settings = readGamePageSettings(page);
        this.rawSettings = readSettingsObject(page);
        this.judgesAnswers = needs.judgesAnswers !== false;
        this.showCheckButton =
            this.judgesAnswers && doesPageShowCheckButton(page, needs);
    }

    public start(): void {
        playingPagePlay = this;
        moveEventTypes.forEach((type) =>
            this.page.addEventListener(type, this.ignoreMove, {
                capture: true,
            }),
        );
        this.page.addEventListener("click", this.handleButtonClick, {
            capture: true,
        });
        // These events do not bubble.
        this.page.addEventListener("play", this.videoStarted, {
            capture: true,
        });
        this.page.addEventListener("ended", this.videoEnded, {
            capture: true,
        });
        // This replaces what prepareActivity gave for Play again, which knows nothing of the script.
        startPlayingGamePage(this.page, () => this.playAgain());
        // A page that judges nothing never keeps the player (design §4.17).
        if (!this.judgesAnswers) {
            markGamePageFinished(this.page);
        }
        this.orderRows();
        if (this.judgesAnswers) {
            noteGameNotYetAnswered(this.page, this.getScore());
        }
        if (this.order.length === 0) {
            this.options.scriptFailed(
                new Error(`No round has its text in "${this.language}".`),
            );
            return;
        }
        this.startTask(0);
    }

    private findLanguage(): string {
        const languages = [
            this.options.getLanguage?.(),
            // The reader may have chosen a language that this game lacks. Then the page shows its text in another.
            getLanguageOfTextIn(this.page),
            // All the words of this page may be in its rounds. Another page of the book tells.
            getLanguageOfTextIn(this.page.ownerDocument.body),
        ].filter((language): language is string => !!language);
        return (
            languages.find((language) =>
                this.rows.some((row) => this.canPlay(row, language)),
            ) ??
            languages[0] ??
            ""
        );
    }

    // Whether the row is one to play in this language: the author does not skip it, and it has all its texts.
    private canPlay(row: TaskRow, language = this.language): boolean {
        return (
            !row.skip &&
            this.textNames().every((name) => this.textOf(row, name, language))
        );
    }

    private textNames(): string[] {
        const kinds = this.needs.expectTaskValues ?? {};
        return Object.keys(kinds).filter((name) => kinds[name] === "text");
    }

    private textOf(
        row: TaskRow,
        name: string,
        language = this.language,
    ): string {
        const texts = row.values![name] as TextByLanguage;
        return (texts[language] ?? "").trim();
    }

    // Ends play: the script stops, and the page is as the author made it.
    public stop(): void {
        this.generation++;
        this.state = "finished";
        this.page.removeEventListener("click", this.handleButtonClick, {
            capture: true,
        });
        moveEventTypes.forEach((type) =>
            this.page.removeEventListener(type, this.ignoreMove, {
                capture: true,
            }),
        );
        this.page.removeEventListener("play", this.videoStarted, {
            capture: true,
        });
        this.page.removeEventListener("ended", this.videoEnded, {
            capture: true,
        });
        if (playingPagePlay === this) {
            playingPagePlay = undefined;
        }
        setReportPieceDropped(() => {});
        setReportItemChosen(() => false);
        this.stopTask();
        this.stopVideos();
        this.restoreAuthoredState();
        classSetter(this.page, kGamePageHidesCheckClass, false);
        classSetter(this.page, kGamePageJudgesNothingClass, false);
    }

    private stopTask(): void {
        this.callScript(this.task.stopGame);
        this.taskVideos = [];
        this.resumeVideo = () => {};
        this.recordingToStart = undefined;
        this.stopRecording();
        this.task = {};
    }

    private stopRecording(): void {
        stopNarration();
        this.endRecording();
    }

    // The player has paused the book, or gone on with it. bloom-player itself pauses and resumes a
    // recording that is playing.
    public pausedOrResumed(): void {
        if (isMediaPaused) {
            this.videosOfPage()
                .filter((video) => !video.paused && !video.ended)
                .forEach((video) => {
                    video.pause();
                    this.resumeVideo = () => playVideo(video);
                });
            return;
        }
        this.resumeVideo();
        this.resumeVideo = () => {};
        if (this.recordingToStart) {
            void this.playRecordingOf(this.recordingToStart);
            this.recordingToStart = undefined;
        }
    }

    private playRecordingOf(textBox: HTMLElement): Promise<void> {
        const sentences = getAudioSentencesOfVisibleEditables(textBox);
        // Only one recording plays at a time.
        this.stopRecording();
        if (sentences.length === 0) {
            return Promise.resolve();
        }
        return new Promise((resolve) => {
            const end = () => {
                PlayCompleted.unsubscribe(end);
                this.endRecording = () => {};
                resolve();
            };
            this.endRecording = end;
            playAllAudio(sentences, this.page);
            PlayCompleted.subscribe(end);
        });
    }

    // The player's moves reach the page only while a task is being played (design §4.16): not while a
    // result or the answer shows, nor on a finished page. What answers a tap there still does: the
    // game's buttons, its X, links, sounds, videos, and the text of the result screen.
    private ignoreMove = (e: Event): void => {
        if (this.state === "playing" || !this.judgesAnswers) {
            return;
        }
        const target = e.target as Element;
        if (
            !target.closest(
                `.game-button, .${kGameExitButtonClass}, a, [data-href], [${kGameButtonAttribute}], ` +
                    "[data-sound], .bloom-videoContainer, .drag-item-correct, .drag-item-wrong",
            )
        ) {
            e.stopImmediatePropagation();
        }
    };

    // Calls a function that the script may have returned from startGame, after which play goes on
    // whatever the function does.
    private callScript(action: (() => void) | undefined): void {
        try {
            action?.();
        } catch (e) {
            console.error(e);
        }
    }

    // Settles the language, and leaves out the rows that cannot be played in it. With both a shuffle and a limit, each time the page
    // is played draws other rows.
    private orderRows(): void {
        this.language = this.findLanguage();
        const played = this.rows
            .map((_, i) => i)
            .filter((i) => this.canPlay(this.rows[i]));
        const order =
            this.rawSettings.shuffleTasks === true ? shuffle(played) : played;
        this.order = order.slice(
            0,
            this.rawSettings.stopAfterTasks as number | undefined,
        );
    }

    private get row(): TaskRow {
        return this.rows[this.order[this.taskNumber]];
    }

    // Design §4.2.
    private startTask(taskNumber: number): void {
        this.taskNumber = taskNumber;
        this.triesUsed = 0;
        this.wrongTries = 0;
        this.wrongAnswers = [];
        this.taskStarted = Date.now();
        this.startGameOfTask();
    }

    // What all the tasks of this play can give, not just those that are over.
    private getMostPoints(): number {
        return this.needs.scoresItself === true
            ? Number(this.ownValues.mostPoints) || 0
            : this.order.length * getPointsFor(this.settings.scoring, 0).most;
    }

    // The values that the texts and repeated pictures of the page show during this task.
    private showValues(): void {
        const values: OwnValues = {
            round: this.taskNumber + 1,
            rounds: this.order.length,
            ...getValuesOfScore(this.getScore(), this.ownValues),
        };
        const row = this.row.values ?? {};
        const texts = this.textNames();
        showValuesOnPage(this.page, {
            getText: (name, language) => {
                if (texts.includes(name)) {
                    const inLanguage = (row[name] as TextByLanguage)[language];
                    return inLanguage?.trim() || this.textOf(this.row, name);
                }
                return getOwnText(values, name) ?? getOwnText(row, name);
            },
            getLargest: (name) => {
                const numbers = this.rows
                    .filter((r) => this.canPlay(r))
                    .map((r) => Number(r.values?.[name]))
                    .filter((n) => !isNaN(n));
                return numbers.length ? Math.max(...numbers) : undefined;
            },
        });
    }

    private startGameOfTask(): void {
        this.state = "playing";
        this.showValues();
        this.setUpButtonsForPlaying();
        this.restartVideos();
        const values = { ...this.row.values } as TaskValues;
        this.textNames().forEach((name) => {
            values[name] = this.textOf(this.row, name);
        });
        const generation = ++this.generation;
        const host = this.makeHost(generation);
        let task: PlayingTask;
        try {
            task = this.module.startGame(this.page, host, values) ?? {};
        } catch (e) {
            this.options.scriptFailed(e);
            return;
        }
        // The script may have left the page already (host.goToPage, which ends play at once in Bloom).
        if (generation !== this.generation) {
            this.callScript(task.stopGame);
            return;
        }
        this.task = task;
        setReportPieceDropped((piece, target) =>
            this.state === "playing"
                ? this.task.pieceWasDropped?.(piece, target)
                : false,
        );
        setReportItemChosen((item) => {
            if (!this.task.itemWasChosen) return false;
            if (this.state === "playing") {
                this.callScript(() => this.task.itemWasChosen!(item));
            }
            return true;
        });
        const role = this.rawSettings.playRecordingAtTaskStart;
        if (typeof role === "string") {
            const textBox = this.page.querySelector<HTMLElement>(
                `[data-game-role="${role}"]`,
            );
            if (textBox && isMediaPaused) {
                this.recordingToStart = textBox;
            } else if (textBox) {
                void this.playRecordingOf(textBox);
            }
        }
    }

    // Each task plays the page's videos from their beginning (design §2.3 and §4.2), which is the start
    // of the clip that the author trimmed, one after the other, as on any other page. The videos of the
    // Correct and Wrong screens wait for their answer (showCorrectOrWrongItems plays them), and a piece's
    // video waits for a tap.
    private restartVideos(): void {
        this.stopVideos();
        this.taskVideos = this.videosOfPage().filter(
            (video) =>
                !video.closest(
                    ".drag-item-correct, .drag-item-wrong, [data-draggable-id]",
                ),
        );
        // The script may first hide or show some of them.
        void Promise.resolve().then(() => {
            this.playTaskVideo();
            this.taskVideos.slice(1).forEach((video) => {
                // bloom-player gives each video a transparent poster, which hides it until it plays.
                if (video.hasAttribute("poster") && isShown(video)) {
                    showVideoFirstFrameWhenReady(
                        video,
                        () => video !== this.taskVideos[0],
                        () => {},
                    );
                }
            });
        });
    }

    // Plays the first of taskVideos that shows. One that the browser will not play now, because the
    // player has not touched the page yet, stays the first, and shows the hint to tap it.
    private playTaskVideo(): void {
        while (this.taskVideos.length > 0 && !isShown(this.taskVideos[0])) {
            this.taskVideos.shift();
        }
        const video = this.taskVideos[0];
        if (!video) {
            showPlayButtons(this.page);
        } else if (isMediaPaused) {
            showPlayButtons(this.page);
            this.resumeVideo = () => this.playTaskVideo();
        } else {
            playVideo(video, () => this.endTaskVideo(video));
        }
    }

    private endTaskVideo(video: HTMLVideoElement): void {
        if (video === this.taskVideos[0]) {
            this.taskVideos.shift();
            this.playTaskVideo();
        }
    }

    private videoEnded = (e: Event): void =>
        this.endTaskVideo(e.target as HTMLVideoElement);

    // Only one video plays at a time. When the player, or the script, plays another than the task was
    // playing, those that waited for their turn do not get it.
    private videoStarted = (e: Event): void => {
        const started = e.target as HTMLVideoElement;
        if (
            started.tagName !== "VIDEO" || // a sound of the game
            started.paused ||
            isPrimingFirstFrame(started)
        ) {
            return;
        }
        this.videosOfPage()
            .filter(
                (video) =>
                    video !== started &&
                    !video.paused &&
                    !isPrimingFirstFrame(video),
            )
            .forEach((video) => video.pause());
        if (started !== this.taskVideos[0]) {
            this.taskVideos = [];
        }
    };

    // Stops whatever video plays on the page, and puts each back at its beginning, where the player can
    // still play it.
    private stopVideos(): void {
        this.taskVideos = [];
        this.resumeVideo = () => {};
        stopVideosOfHost(this.page);
        stopPlayAllVideoPlayback();
        this.videosOfPage().forEach((video) => {
            video.pause();
            video.currentTime = readClipStart(video);
        });
        showPlayButtons(this.page);
    }

    private videosOfPage(): HTMLVideoElement[] {
        return Array.from(this.page.querySelectorAll("video"));
    }

    // Check disabled (if the page has it), and no other button.
    private setUpButtonsForPlaying(): void {
        this.removeResultScreen();
        removeWhatFinishingAdded(this.page);
        // Check comes where Next was.
        holdGameButtons(this.page);
        classSetter(this.page, kGamePageHidesCheckClass, !this.showCheckButton);
        classSetter(
            this.page,
            kGamePageJudgesNothingClass,
            !this.judgesAnswers,
        );
        classSetter(
            this.page,
            kGamePageHidesShowAnswerClass,
            !this.settings.offerShowAnswer,
        );
        this.setCheckEnabled(false);
    }

    private setCheckEnabled(isEnabled: boolean): void {
        this.checkEnabled = isEnabled;
        setCheckButtonEnabled(this.page, isEnabled);
    }

    private removeResultScreen(): void {
        classSetter(this.page, "drag-activity-correct", false);
        classSetter(this.page, "drag-activity-wrong", false);
        classSetter(this.page, "drag-activity-solution", false);
    }

    private handleButtonClick = (e: MouseEvent): void => {
        const button = (e.target as Element).closest(
            ".check-button, .try-again-button, .show-correct-button",
        );
        if (!button) {
            return;
        }
        // The drag games' own listeners on these buttons must not run.
        e.stopImmediatePropagation();
        e.preventDefault();
        if (button.classList.contains("check-button")) {
            this.check();
        } else if (button.classList.contains("try-again-button")) {
            this.tryAgain();
        } else {
            this.showAnswer();
        }
    };

    // Design §4.4.
    private check(): void {
        if (this.state !== "playing" || !this.checkEnabled) {
            return;
        }
        this.state = "checking";
        this.stopVideos();
        const cover = this.coverPage();
        const generation = this.generation;
        // Play may have ended, or moved on, while the script worked out its answer.
        const isStillChecking = () =>
            generation === this.generation && this.state === "checking";
        // An error that the script throws makes the promise fail, as one in its own promise does.
        new Promise<AnswerResult>((resolve) =>
            resolve(
                this.task.isPlayersAnswerRight
                    ? this.task.isPlayersAnswerRight()
                    : isDragAnswerRight(this.page),
            ),
        )
            .then((result) => {
                cover.remove();
                if (!isStillChecking()) {
                    return;
                }
                const isRight =
                    typeof result === "boolean" ? result : result.isRight;
                if (isRight) {
                    this.answeredRight();
                } else {
                    this.answeredWrong(
                        typeof result === "boolean"
                            ? undefined
                            : result.wrongAnswer,
                    );
                }
            })
            // The script's judging failed, or gave something that is no answer.
            .catch((error) => {
                cover.remove();
                if (isStillChecking()) {
                    this.options.scriptFailed(error);
                }
            });
    }

    // A clear layer over the page, so that the player's moves do not reach the page while the
    // script works out its answer.
    private coverPage(): HTMLElement {
        const cover = this.page.ownerDocument.createElement("div");
        cover.classList.add("bloom-ui", "game-check-cover");
        cover.style.cssText =
            "position:absolute;top:0;right:0;bottom:0;left:0;z-index:100000";
        this.page.appendChild(cover);
        return cover;
    }

    // Design §4.5.
    private answeredRight(): void {
        if (!this.judgesAnswers || !this.isAnswerAwaited()) {
            return;
        }
        this.stopVideosUnlessChecked();
        this.showResultScreen(true);
        this.endTask(true);
    }

    // Design §4.6 and §4.9.
    private answeredWrong(answer?: string | number): void {
        if (!this.judgesAnswers || !this.isAnswerAwaited()) {
            return;
        }
        this.recordWrongTry(answer);
        this.stopVideosUnlessChecked();
        this.state = "result";
        this.triesUsed++;
        const limit = this.row.allowTries ?? this.settings.allowTriesPerTask;
        this.showResultScreen(false);
        if (limit !== undefined && this.triesUsed >= limit) {
            if (this.rawSettings.showAnswerWhenTriesRunOut === true) {
                this.callScript(this.task.showRightAnswer);
            }
            this.endTask(false);
        } else if (this.rawSettings.showResultScreens === false) {
            // The game shows its own feedback, and no Wrong screen offers Try Again, so play goes on.
            this.state = "playing";
        }
    }

    // A finished answer counts while the task is being played (on a page without Check, the script
    // reports it then) or while Check waits for the script.
    private isAnswerAwaited(): boolean {
        return this.state === "playing" || this.state === "checking";
    }

    // Check has stopped the videos already, and one that plays after it is one that the script started. On
    // a page whose script reports the answer itself, the Correct or Wrong screen stops them.
    private stopVideosUnlessChecked(): void {
        if (
            this.state === "playing" &&
            this.rawSettings.showResultScreens !== false
        ) {
            this.stopVideos();
        }
    }

    private showResultScreen(isRight: boolean): void {
        if (this.rawSettings.showResultScreens === false) {
            return;
        }
        showCorrectOrWrongItems(this.page, isRight);
    }

    // Design §4.7.
    private tryAgain(): void {
        if (this.state !== "result") {
            return;
        }
        classSetter(this.page, "drag-activity-wrong", false);
        startGettingAttention(this.page);
        // The Wrong screen's videos may still be playing.
        this.stopVideos();
        this.stopRecording();
        // Play goes on from the player's work only when nothing that the check showed is left on
        // the page: Bloom's own check shows nothing there, and a script that judges takes away
        // what it showed with removeWhatCheckShowed. For any other script (one that reports its
        // own answers, like the Mouse game), Try Again is a fresh start, whatever the page's
        // setting.
        const bloomChecked =
            this.showCheckButton && !this.task.isPlayersAnswerRight;
        if (
            this.settings.tryAgainKeepsPlayersWork &&
            (bloomChecked || this.task.removeWhatCheckShowed)
        ) {
            this.callScript(this.task.removeWhatCheckShowed);
            // Check stays enabled, as it was when the player pressed it.
            this.state = "playing";
            return;
        }
        this.stopTask();
        // Every task starts from the page as the author made it (design §4.1).
        this.restoreAuthoredState();
        this.startGameOfTask();
    }

    // Design §4.8.
    private showAnswer(): void {
        if (this.state !== "result") {
            return;
        }
        classSetter(this.page, "drag-activity-wrong", false);
        classSetter(this.page, "drag-activity-solution", true);
        this.stopVideos();
        this.callScript(this.task.showRightAnswer);
        this.endTask(false);
    }

    // The task has been answered right, or counts as wrong: it adds to the score, and Next goes to the
    // next task, or, after the last one, the page is finished.
    private endTask(isRight: boolean): void {
        const { points } = getPointsFor(this.settings.scoring, this.wrongTries);
        if (isRight && points > 0) {
            this.tasksRight++;
        }
        if (isRight && this.needs.scoresItself !== true) {
            this.points += points;
        }
        this.records.push({
            id: this.row.id,
            values: this.row.values,
            wrongTries: this.wrongTries,
            wrongAnswers: this.wrongAnswers,
            isRight,
            milliseconds: Date.now() - this.taskStarted,
        });
        this.showValues();
        this.recordScore();
        if (this.taskNumber + 1 >= this.order.length) {
            this.finishPage();
            return;
        }
        this.state = "taskOver";
        this.hideCheckButton();
        showNextButton(this.page, () => this.nextTask());
    }

    // Next goes where Check is. The Correct and Wrong screens hide Check, but not every task ends with
    // one (showResultScreens, host.finishPage).
    private hideCheckButton(): void {
        classSetter(this.page, kGamePageHidesCheckClass, true);
    }

    private getScore(): ScoreOfPage {
        return {
            tasksPlayed: this.records.length,
            total: this.order.length,
            tasksRight: this.tasksRight,
            points: this.points,
            mostPoints: this.getMostPoints(),
        };
    }

    private recordScore(): void {
        recordScoreOfPage(this.page, this.getScore(), this.ownValues);
    }

    private recordWrongTry(answer: string | number | undefined): void {
        this.wrongTries++;
        if (answer !== undefined) {
            this.wrongAnswers.push(answer);
        }
        // The player may leave before they get this one right.
        if (this.judgesAnswers) this.recordScore();
    }

    // Design §4.10.
    private nextTask(): void {
        this.stopTask();
        this.restoreAuthoredState();
        this.startTask(this.taskNumber + 1);
    }

    // Design §4.11.
    private finishPage(): void {
        this.state = "finished";
        // A page that judges nothing shows no game button, even when its script finishes it
        // (design §4.17).
        if (!this.judgesAnswers) {
            return;
        }
        this.hideCheckButton();
        markGamePageFinished(this.page);
        // The host's statistics hear of the page once, with its tasks (design §4.20): the host keeps
        // only the first report from each page.
        if (this.records.length > 0) {
            // Right on any try, whatever the page's scoring gives the player for it.
            reportScoreToHost(
                this.records.length,
                this.records.filter((record) => record.isRight).length,
            );
        }
        showNextAndPlayAgain(this.page);
    }

    // gamePagePlay.ts calls this when the player presses Play again, here or on another page of the
    // same score that is being played, after it has started the score afresh.
    private playAgain(): void {
        this.stopTask();
        this.restoreAuthoredState();
        this.tasksRight = 0;
        this.points = 0;
        this.records.length = 0;
        this.ownValues = {};
        scrollDrawersToStart();
        this.orderRows();
        this.startTask(0);
    }

    // The host for one task. Its reports count only while that task is the one being played.
    private makeHost(generation: number): GameHost {
        const page = this.page;
        const live = () => generation === this.generation;
        return {
            enableCheckButton: (isEnabled) => {
                if (live() && this.state === "playing") {
                    this.setCheckEnabled(isEnabled);
                }
            },
            playerAnsweredRight: () => live() && this.answeredRight(),
            playerAnsweredWrong: (answer) =>
                live() && this.answeredWrong(answer),
            playerMovedRight: () => live() && this.reportMove(true),
            playerMovedWrong: (answer) =>
                live() && this.reportMove(false, answer),
            addPoints: (points) => {
                if (live()) {
                    this.points += points;
                    this.recordScore();
                }
            },
            setValue: (name, value) => {
                if (!live()) return;
                this.ownValues[name] = value;
                this.showValues();
                this.recordScore();
            },
            finishPage: () => {
                if (live() && this.state !== "finished") {
                    this.finishPage();
                }
            },
            goToNextPage: () => live() && goToPageOfBook(undefined),
            goToContentsPage: () => live() && this.options.goToContentsPage(),
            goToPage: (pageId) => live() && goToPageOfBook(pageId),
            prepareDraggables: () => {
                if (live()) {
                    prepareDraggables(page);
                }
            },
            findPiecesOn: (target) => findPiecesOn(target),
            itemWasUsed: (item) => live() && markItemUsed(item),
            urlOfBookFile: (fileName) => urlOfBookFile(page, fileName),
            playRecordingOf: (textBox) =>
                live() ? this.playRecordingOf(textBox) : Promise.resolve(),
            readTextOf: (textBox) => readTextOf(textBox),
            keepAcrossTasks: () => this.kept,
            languageOfText: () => this.language,
        };
    }

    // Design §4.3: a short sound, and no try used.
    // A move counts only while the player is playing, not while a result shows or after the page
    // is finished.
    private reportMove(isRight: boolean, answer?: string | number): void {
        if (this.state !== "playing") {
            return;
        }
        if (isRight) {
            this.movesRight++;
        } else {
            this.movesWrong++;
            this.recordWrongTry(answer);
        }
        if (this.judgesAnswers) {
            playCorrectOrWrongSound(this.page, isRight, () => {});
        }
    }
}

// The url of a file in the folder of the page's book. path is a relative url, such as
// "audio/tick.mp3", so a caller whose file name may hold a "#", "?" or "%" encodes the name first.
export function urlOfBookFile(page: HTMLElement, path: string): string {
    const bookFolder = new URL(`${urlPrefix()}/`, page.ownerDocument.baseURI);
    return new URL(path, bookFolder).href;
}

// The events by which a player touches the page.
const moveEventTypes = ["pointerdown", "mousedown", "touchstart", "click"];

// A video that the browser will not play now stays where it is. When that is because the player has
// not touched the page yet, the video shows the hint to tap it, as on other pages. cannotPlay is called
// when the browser cannot play it at all.
function playVideo(
    video: HTMLVideoElement,
    cannotPlay: () => void = () => {},
): void {
    hideVideoAutoplayBlockedHint(video);
    void Promise.resolve()
        .then(() => {
            cancelVideoFirstFramePriming(video);
            return video.play();
        })
        .catch((reason) => {
            if (reason?.name === "NotAllowedError") {
                showVideoAutoplayBlockedHint(video);
            } else if (!isTransientVideoPlayFailure(reason)) {
                cannotPlay();
            }
        });
}

// Marks the page's videos as stopped, for which the host shows Play and Replay over them. A piece has
// no such buttons.
function showPlayButtons(page: HTMLElement): void {
    page.querySelectorAll(".bloom-videoContainer").forEach((container) => {
        if (!container.closest("[data-draggable-id]")) {
            container.classList.remove("playing"); // Bloom's Play tab leaves it on a video stopped here
            container.classList.add("paused");
        }
    });
}

function isShown(element: HTMLElement): boolean {
    const view = element.ownerDocument.defaultView;
    for (let elt: HTMLElement | null = element; elt; elt = elt.parentElement) {
        const style = view?.getComputedStyle(elt);
        // The visibility of the element itself includes what it inherits.
        if (
            style?.display === "none" ||
            (elt === element && style?.visibility === "hidden")
        ) {
            return false;
        }
    }
    return true;
}

// Where a video's clip starts, in seconds: the start of the media fragment (#t=start,end) that the
// Sign Language tool's Trim writes into the video's source, or 0 for a video that is not trimmed.
export function readClipStart(video: HTMLVideoElement): number {
    const src =
        video.querySelector("source")?.getAttribute("src") ??
        video.getAttribute("src") ??
        "";
    const start = /#t=([\d.]+)/.exec(src)?.[1];
    return start ? parseFloat(start) : 0;
}

// The text of a text box in the language that the page shows, as plain text (design §2.8): the
// text of its editable that is showing, or of the text box itself when it is one.
export function readTextOf(textBox: HTMLElement): string {
    const showing =
        textBox.querySelector<HTMLElement>(
            ".bloom-editable.bloom-visibility-code-on",
        ) ?? textBox;
    return (showing.textContent ?? "").trim();
}

// Record every node under `root`: each element's attributes and children, and each text node's
// text. Returns a function that puts all of them back in place, so that elements the script added
// are removed, elements it removed or moved return, and changed attributes and text revert, while
// every recorded node keeps its identity (CKEditor and the canvas element code hold references to
// them). Uses nodeType, not instanceof, because the page is in another frame.
export function recordDomState(root: HTMLElement): () => void {
    const records: {
        node: Node;
        attributes?: Map<string, string>;
        children?: Node[];
        text?: string;
    }[] = [];
    const walk = (node: Node) => {
        if (node.nodeType === Node.ELEMENT_NODE) {
            const element = node as Element;
            records.push({
                node,
                attributes: new Map(
                    Array.from(element.attributes).map((a) => [
                        a.name,
                        a.value,
                    ]),
                ),
                children: Array.from(node.childNodes),
            });
        } else if (
            node.nodeType === Node.TEXT_NODE ||
            node.nodeType === Node.COMMENT_NODE
        ) {
            records.push({ node, text: node.nodeValue ?? "" });
        }
        node.childNodes.forEach(walk);
    };
    walk(root);
    return () => {
        for (const record of records) {
            if (record.attributes) {
                const element = record.node as Element;
                Array.from(element.attributes).forEach((a) => {
                    if (!record.attributes!.has(a.name)) {
                        element.removeAttribute(a.name);
                    }
                });
                record.attributes.forEach((value, name) => {
                    if (element.getAttribute(name) !== value) {
                        element.setAttribute(name, value);
                    }
                });
                const current = element.childNodes;
                const wanted = record.children!;
                const isSame =
                    current.length === wanted.length &&
                    wanted.every((child, i) => current[i] === child);
                if (!isSame) {
                    // Not replaceChildren, which needs Chrome 86.
                    while (element.lastChild) {
                        element.removeChild(element.lastChild);
                    }
                    wanted.forEach((child) => element.appendChild(child));
                }
            } else if (record.node.nodeValue !== record.text) {
                record.node.nodeValue = record.text!;
            }
        }
    };
}
