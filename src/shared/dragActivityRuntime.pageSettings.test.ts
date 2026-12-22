import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    test,
    vi,
} from "vitest";

// Playing media is mocked; the functions that only add or remove markup are the real ones.
vi.mock("./narration", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./narration")>()),
    cancelVideoFirstFramePriming: vi.fn(),
    playAllAudio: vi.fn(),
    playAllVideo: vi.fn(),
    showVideoFirstFrameWhenReady: vi.fn(),
    stopPlayAllVideoPlayback: vi.fn(),
    urlPrefix: () => "",
}));

import { prepareActivity, undoPrepareActivity } from "./dragActivityRuntime";
import {
    setGameButtonWords,
    setGoToPage,
    startPlayingGamePage,
} from "./gamePagePlay";

// jsdom does no layout, so every offset is 0 and every piece would be "on" its target. These tests
// take an element's offsets from its inline style instead, which is where the drag code puts them.
const layoutProperties = [
    ["offsetLeft", "left"],
    ["offsetTop", "top"],
    ["offsetWidth", "width"],
    ["offsetHeight", "height"],
] as const;
const originalDescriptors = new Map<string, PropertyDescriptor | undefined>();
beforeAll(() => {
    for (const [property, styleName] of layoutProperties) {
        originalDescriptors.set(
            property,
            Object.getOwnPropertyDescriptor(HTMLElement.prototype, property),
        );
        Object.defineProperty(HTMLElement.prototype, property, {
            configurable: true,
            get(this: HTMLElement) {
                return parseFloat(this.style[styleName]) || 0;
            },
        });
    }
});
afterAll(() => {
    for (const [property] of layoutProperties) {
        const descriptor = originalDescriptors.get(property);
        if (descriptor) {
            Object.defineProperty(HTMLElement.prototype, property, descriptor);
        }
    }
});

type DragPage = {
    wrapper: HTMLElement;
    page: HTMLElement;
    piece: HTMLElement;
    checkButton: HTMLElement;
    tryAgainButton: HTMLElement;
    showAnswerButton: HTMLElement;
};

// A drag page like the Games template's: one piece, its target, a piece that belongs nowhere, and the
// three fixed buttons. The first piece starts 90px away from its target, so a Check without moving it is a wrong answer.
function makeDragPage(settings?: object): DragPage {
    document.body.innerHTML = "";
    const wrapper = document.createElement("div");
    const page = document.createElement("div");
    page.classList.add("bloom-page");
    page.id = "game-page";
    page.setAttribute("data-activity", "drag-image-to-target");
    page.setAttribute("data-correct-sound", "none");
    page.setAttribute("data-wrong-sound", "none");
    if (settings) {
        page.setAttribute("data-game-settings", JSON.stringify(settings));
    }
    wrapper.appendChild(page);
    document.body.appendChild(wrapper);

    const target = document.createElement("div");
    target.setAttribute("data-target-of", "d1");
    target.style.left = "100px";
    target.style.top = "100px";
    target.style.width = "20px";
    target.style.height = "20px";
    page.appendChild(target);
    const piece = document.createElement("div");
    piece.setAttribute("data-draggable-id", "d1");
    piece.style.left = "10px";
    piece.style.top = "10px";
    piece.style.width = "20px";
    piece.style.height = "20px";
    page.appendChild(piece);
    const wrongPiece = piece.cloneNode() as HTMLElement;
    wrongPiece.setAttribute("data-draggable-id", "wrong");
    wrongPiece.style.top = "200px";
    page.appendChild(wrongPiece);

    const makeButton = (className: string, style: string) => {
        const button = document.createElement("button");
        button.classList.add(className, "page-content", "game-button");
        button.setAttribute("style", style);
        page.appendChild(button);
        return button;
    };
    const checkButton = makeButton("check-button", "right: 10px; bottom: 10px");
    const tryAgainButton = makeButton(
        "try-again-button",
        "right: 130px; bottom: 10px",
    );
    const showAnswerButton = makeButton(
        "show-correct-button",
        "right: 70px; bottom: 10px",
    );

    prepareActivity(page, () => {});
    return {
        wrapper,
        page,
        piece,
        checkButton,
        tryAgainButton,
        showAnswerButton,
    };
}

const click = (element: HTMLElement) =>
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));

const nextButtonOf = (page: HTMLElement) =>
    page.querySelector<HTMLElement>(".game-next-button");
const playAgainButtonOf = (page: HTMLElement) =>
    page.querySelector<HTMLElement>(".game-play-again-button");

// Drags the piece, by its top left corner, onto the target.
function putPieceOnItsTarget(piece: HTMLElement) {
    const page = piece.closest<HTMLElement>(".bloom-page")!;
    page.style.width = "500px";
    page.getBoundingClientRect = () => ({ width: 500 }) as DOMRect;
    piece.setPointerCapture = () => {};
    const send = (type: string, x: number, y: number) =>
        piece.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y }));
    send("pointerdown", piece.offsetLeft, piece.offsetTop);
    send("pointermove", 100, 100);
    send("pointerup", 100, 100);
}

// Puts the piece that belongs nowhere on the target, and presses Check.
function giveWrongAnswer(checkButton: HTMLElement) {
    const page = checkButton.closest(".bloom-page")!;
    putPieceOnItsTarget(page.querySelector('[data-draggable-id="wrong"]')!);
    click(checkButton);
}

describe("a drag page's settings", () => {
    const goToPage = vi.fn();

    beforeEach(() => {
        goToPage.mockReset();
        setGoToPage(goToPage);
        setGameButtonWords(() => ({ next: "Next", playAgain: "Play again" }));
    });

    describe("a page that sets none plays as before", () => {
        test("Try Again puts every piece back where the author put it", () => {
            const { wrapper, piece, checkButton, tryAgainButton } =
                makeDragPage();
            piece.style.left = "50px";
            click(checkButton);
            expect(wrapper.classList.contains("drag-activity-wrong")).toBe(
                true,
            );

            click(tryAgainButton);

            expect(wrapper.classList.contains("drag-activity-wrong")).toBe(
                false,
            );
            expect(piece.style.left).toBe("10px");
        });

        test("no answer, however often wrong, brings Next or Play again", () => {
            const { page, wrapper, checkButton, tryAgainButton } =
                makeDragPage();
            for (let i = 0; i < 5; i++) {
                click(checkButton);
                click(tryAgainButton);
            }
            click(checkButton);
            expect(nextButtonOf(page)).toBeNull();
            expect(playAgainButtonOf(page)).toBeNull();
            expect(wrapper.classList.contains("game-page-finished")).toBe(
                false,
            );
        });

        test("a right answer, or Show Answer, brings neither Next nor Play again", () => {
            const right = makeDragPage();
            putPieceOnItsTarget(right.piece);
            click(right.checkButton);
            expect(
                right.wrapper.classList.contains("drag-activity-correct"),
            ).toBe(true);
            expect(nextButtonOf(right.page)).toBeNull();
            expect(playAgainButtonOf(right.page)).toBeNull();

            const shown = makeDragPage();
            click(shown.checkButton);
            click(shown.showAnswerButton);
            expect(
                shown.wrapper.classList.contains("drag-activity-solution"),
            ).toBe(true);
            expect(nextButtonOf(shown.page)).toBeNull();
            expect(playAgainButtonOf(shown.page)).toBeNull();
        });

        test("Show Answer is offered", () => {
            const { wrapper } = makeDragPage();
            expect(
                wrapper.classList.contains("game-page-hides-show-answer"),
            ).toBe(false);
        });
    });

    test("tryAgainKeepsPlayersWork: Try Again takes the Wrong screen away and leaves the pieces", () => {
        const { wrapper, piece, checkButton, tryAgainButton } = makeDragPage({
            tryAgainKeepsPlayersWork: true,
        });
        piece.style.left = "50px";
        piece.style.top = "60px";
        click(checkButton);
        expect(wrapper.classList.contains("drag-activity-wrong")).toBe(true);

        click(tryAgainButton);

        expect(wrapper.classList.contains("drag-activity-wrong")).toBe(false);
        expect(piece.style.left).toBe("50px");
        expect(piece.style.top).toBe("60px");
    });

    test("offerShowAnswer false marks the page so that Show Answer is hidden", () => {
        const { wrapper } = makeDragPage({ offerShowAnswer: false });
        expect(wrapper.classList.contains("game-page-hides-show-answer")).toBe(
            true,
        );
    });

    describe("allowTriesPerTask", () => {
        test("with 2, the first wrong answer offers Try Again and the second offers Next in its place", () => {
            const { page, wrapper, checkButton, tryAgainButton } = makeDragPage(
                { allowTriesPerTask: 2 },
            );
            giveWrongAnswer(checkButton);
            expect(wrapper.classList.contains("drag-activity-wrong")).toBe(
                true,
            );
            expect(wrapper.classList.contains("game-page-finished")).toBe(
                false,
            );
            expect(nextButtonOf(page)).toBeNull();

            click(tryAgainButton);
            giveWrongAnswer(checkButton);

            // The one Wrong screen, without Try Again and Show Answer (the finished class hides
            // them), and with Next.
            expect(wrapper.classList.contains("drag-activity-wrong")).toBe(
                true,
            );
            expect(wrapper.classList.contains("game-page-finished")).toBe(true);
            expect(nextButtonOf(page)).not.toBeNull();
        });

        test("with no limit, Next never shows on a wrong answer", () => {
            const { page, checkButton, tryAgainButton } = makeDragPage({
                offerShowAnswer: true,
            });
            for (let i = 0; i < 5; i++) {
                click(checkButton);
                click(tryAgainButton);
            }
            click(checkButton);
            expect(nextButtonOf(page)).toBeNull();
        });
    });

    describe("Check with nothing placed", () => {
        test("does nothing on a page that limits the tries, until a piece is on a target", () => {
            const { wrapper, page, piece, checkButton } = makeDragPage({
                allowTriesPerTask: 1,
            });
            const check = checkButton as HTMLButtonElement;
            expect(check.disabled).toBe(true);
            click(check);
            expect(wrapper.className).toBe("");
            expect(nextButtonOf(page)).toBeNull();

            putPieceOnItsTarget(piece);
            expect(check.disabled).toBe(false);
            click(check);
            expect(wrapper.classList.contains("drag-activity-correct")).toBe(
                true,
            );
            click(playAgainButtonOf(page)!);
            expect(check.disabled, "after Play again").toBe(true);
        });

        test.each([
            [{ allowTriesPerTask: 3 }, true],
            [{ allowTriesPerTask: 3, tryAgainKeepsPlayersWork: true }, false],
        ])(
            "is off again after a Try Again that gives a fresh start: %j",
            (settings, isOff) => {
                const p = makeDragPage(settings);
                giveWrongAnswer(p.checkButton);
                click(p.tryAgainButton);
                expect((p.checkButton as HTMLButtonElement).disabled).toBe(
                    isOff,
                );
            },
        );

        test("is a wrong answer, as before, on a page that does not limit the tries", () => {
            const p = makeDragPage({ offerShowAnswer: false });
            expect((p.checkButton as HTMLButtonElement).disabled).toBe(false);
            click(p.checkButton);
            expect(p.wrapper.classList.contains("drag-activity-wrong")).toBe(
                true,
            );
        });

        test("leaves no trace on the page or a copy of it when play ends", () => {
            const p = makeDragPage({ allowTriesPerTask: 1 });
            const copy = p.page.cloneNode(true) as HTMLElement;
            for (const page of [copy, p.page]) {
                undoPrepareActivity(page);
                const check =
                    page.querySelector<HTMLButtonElement>(".check-button")!;
                expect(check.disabled).toBe(false);
                expect(check.style.opacity).toBe("");
            }
        });

        test("is not turned on by a tap on a piece, which leaves the piece where it is", () => {
            const p = makeDragPage({ allowTriesPerTask: 3 });
            const check = p.checkButton as HTMLButtonElement;
            const tap = (piece: HTMLElement) => {
                piece.setPointerCapture = () => {};
                piece.dispatchEvent(new MouseEvent("pointerdown"));
                piece.dispatchEvent(new MouseEvent("pointerup"));
            };
            // The drop before the taps landed on a target.
            giveWrongAnswer(check);
            click(p.tryAgainButton);
            tap(p.piece);
            expect(check.disabled).toBe(true);
            expect(p.piece.classList.contains("bloom-draggedToTarget")).toBe(
                false,
            );

            putPieceOnItsTarget(p.piece);
            tap(p.piece);
            expect(check.disabled).toBe(false);
            expect(p.piece.classList.contains("bloom-draggedToTarget")).toBe(
                true,
            );
            expect(p.piece.style.left).toBe("100px");
        });

        test("goes on as soon as a piece is taken away, whether or not that is right", () => {
            const p = makeDragPage({ allowTriesPerTask: 3 });
            undoPrepareActivity(p.page);
            // Both pieces start on the target, stay wherever they are dropped, and none should be left.
            const target =
                p.page.querySelector<HTMLElement>("[data-target-of]")!;
            target.setAttribute("data-target-holds", "any");
            target.setAttribute("data-target-count", "0");
            const pieces = Array.from(
                p.page.querySelectorAll<HTMLElement>("[data-draggable-id]"),
            );
            pieces.forEach((piece) => {
                piece.setAttribute("data-draggable-id", "d1");
                piece.setAttribute("data-drop-anywhere", "");
                piece.style.left = piece.style.top = "100px";
            });
            prepareActivity(p.page, () => {});
            const check = p.checkButton as HTMLButtonElement;
            expect(check.disabled).toBe(true);

            const [first, second] = pieces;
            const takeAway = (piece: HTMLElement) => {
                p.page.style.width = "500px";
                p.page.getBoundingClientRect = () =>
                    ({ width: 500 }) as DOMRect;
                piece.setPointerCapture = () => {};
                for (const [type, x] of [
                    ["pointerdown", 100],
                    ["pointermove", 300],
                    ["pointerup", 300],
                ] as const) {
                    piece.dispatchEvent(
                        new MouseEvent(type, { clientX: x, clientY: x }),
                    );
                }
            };
            takeAway(first);
            expect(check.disabled, "with a wrong answer").toBe(false);
            takeAway(second);
            expect(check.disabled, "with the right answer").toBe(false);
        });

        test("is left to the script on a page that has one", () => {
            const p = makeDragPage({ allowTriesPerTask: 3 });
            undoPrepareActivity(p.page);
            p.page.setAttribute("data-game-script", "beans.js");
            prepareActivity(p.page, () => {});
            const check = p.checkButton as HTMLButtonElement;
            expect(check.disabled).toBe(false);
            check.disabled = true; // as the script's play does
            putPieceOnItsTarget(p.piece);
            expect(check.disabled).toBe(true);
        });

        test("stays on where giving no answer is right", () => {
            const p = makeDragPage({ allowTriesPerTask: 1 });
            undoPrepareActivity(p.page);
            // The target should hold no pieces.
            const target = p.page.querySelector("[data-target-of]")!;
            target.setAttribute("data-target-holds", "any");
            target.setAttribute("data-target-count", "0");
            prepareActivity(p.page, () => {});
            click(p.checkButton);
            expect(p.wrapper.classList.contains("drag-activity-correct")).toBe(
                true,
            );
        });

        test("stays on for Order Words, which always has an answer", () => {
            const p = makeDragPage({ allowTriesPerTask: 1 });
            undoPrepareActivity(p.page);
            const sentence = document.createElement("div");
            sentence.classList.add("drag-item-order-sentence");
            sentence.innerHTML = `<div class="bloom-content1 bloom-visibility-code-on">the cat sat</div>`;
            p.page.appendChild(sentence);
            prepareActivity(p.page, () => {});
            expect((p.checkButton as HTMLButtonElement).disabled).toBe(false);
        });
    });

    describe("Next", () => {
        test("goes to the page that goToPageWhenFinished names", () => {
            const { page, piece, checkButton } = makeDragPage({
                goToPageWhenFinished: "level-menu",
            });
            putPieceOnItsTarget(piece);
            click(checkButton);

            click(nextButtonOf(page)!);

            expect(goToPage).toHaveBeenCalledTimes(1);
            expect(goToPage).toHaveBeenCalledWith("level-menu");
        });

        test("goes to the next page when no page is named", () => {
            const { page, checkButton } = makeDragPage({
                allowTriesPerTask: 1,
            });
            giveWrongAnswer(checkButton);

            click(nextButtonOf(page)!);

            expect(goToPage).toHaveBeenCalledWith(undefined);
        });

        test("its click goes no further than the button", () => {
            const { page, wrapper, checkButton } = makeDragPage({
                allowTriesPerTask: 1,
            });
            giveWrongAnswer(checkButton);
            const reachedWrapper = vi.fn();
            wrapper.addEventListener("click", reachedWrapper);

            click(nextButtonOf(page)!);

            expect(reachedWrapper).not.toHaveBeenCalled();
        });
    });

    describe("the finished page offers Next and Play again", () => {
        test.each([
            [
                "after a right answer",
                (p: DragPage) => {
                    putPieceOnItsTarget(p.piece);
                    click(p.checkButton);
                },
            ],
            [
                "after Show Answer",
                (p: DragPage) => {
                    giveWrongAnswer(p.checkButton);
                    click(p.showAnswerButton);
                },
            ],
            [
                "after the last try",
                (p: DragPage) => {
                    giveWrongAnswer(p.checkButton);
                },
            ],
        ])("%s", (_, finish) => {
            const p = makeDragPage({ allowTriesPerTask: 1 });
            finish(p);
            expect(p.wrapper.classList.contains("game-page-finished")).toBe(
                true,
            );
            expect(nextButtonOf(p.page)?.textContent).toBe("Next");
            expect(playAgainButtonOf(p.page)?.textContent).toBe("Play again");
        });

        test("side by side where Check was, with the host's words", () => {
            setGameButtonWords(() => ({
                next: "Siguiente",
                playAgain: "Otra vez",
            }));
            const p = makeDragPage({ allowTriesPerTask: 1 });
            giveWrongAnswer(p.checkButton);

            const row = p.page.querySelector<HTMLElement>(
                ".game-finished-buttons",
            )!;
            expect(row.getAttribute("style")).toBe(
                p.checkButton.getAttribute("style"),
            );
            expect(row.classList.contains("bloom-ui")).toBe(true);
            expect(
                Array.from(row.children).map((button) => button.textContent),
            ).toEqual(["Otra vez", "Siguiente"]);
            expect(
                nextButtonOf(p.page)!.classList.contains("game-button"),
            ).toBe(true);
        });

        test("only once, however the finished page is pressed", () => {
            const p = makeDragPage({ allowTriesPerTask: 1 });
            giveWrongAnswer(p.checkButton);
            click(p.showAnswerButton);
            expect(p.page.querySelectorAll(".game-next-button").length).toBe(1);
            expect(
                p.page.querySelectorAll(".game-play-again-button").length,
            ).toBe(1);
        });
    });

    describe("Play again", () => {
        test("puts the page back as at the start", () => {
            const p = makeDragPage({ offerShowAnswer: true });
            p.piece.style.left = "50px";
            click(p.checkButton);
            click(p.showAnswerButton);
            expect(p.piece.style.left).toBe("100px"); // sanity: Show Answer moved it

            click(playAgainButtonOf(p.page)!);

            expect(p.piece.style.left).toBe("10px");
            expect(p.piece.style.top).toBe("10px");
            for (const className of [
                "drag-activity-correct",
                "drag-activity-wrong",
                "drag-activity-solution",
                "game-page-finished",
            ]) {
                expect(p.wrapper.classList.contains(className), className).toBe(
                    false,
                );
            }
            expect(nextButtonOf(p.page)).toBeNull();
            expect(playAgainButtonOf(p.page)).toBeNull();
        });

        test("starts with no tries used", () => {
            const p = makeDragPage({ allowTriesPerTask: 2 });
            giveWrongAnswer(p.checkButton);
            click(p.tryAgainButton);
            giveWrongAnswer(p.checkButton);
            expect(nextButtonOf(p.page)).not.toBeNull(); // sanity: tries ran out

            click(playAgainButtonOf(p.page)!);
            giveWrongAnswer(p.checkButton);

            expect(p.wrapper.classList.contains("drag-activity-wrong")).toBe(
                true,
            );
            expect(nextButtonOf(p.page)).toBeNull();
        });

        test("rewinds a video piece that the player played", () => {
            const p = makeDragPage({ allowTriesPerTask: 1 });
            const video = document.createElement("video");
            p.piece.appendChild(video);
            const pause = vi
                .spyOn(HTMLMediaElement.prototype, "pause")
                .mockImplementation(() => {});
            try {
                // The player tapped the piece and its clip played to the end.
                video.currentTime = 4;
                giveWrongAnswer(p.checkButton);

                click(playAgainButtonOf(p.page)!);

                expect(pause.mock.contexts).toContain(video);
                expect(video.currentTime).toBe(0);
            } finally {
                pause.mockRestore();
            }
        });

        test("keeps Show Answer hidden on a page that does not offer it", () => {
            const p = makeDragPage({ offerShowAnswer: false });
            putPieceOnItsTarget(p.piece);
            click(p.checkButton);

            click(playAgainButtonOf(p.page)!);

            expect(
                p.wrapper.classList.contains("game-page-hides-show-answer"),
            ).toBe(true);
        });

        test("shuffles an Order Words sentence again after Show Answer put it in order", () => {
            document.body.innerHTML = "";
            const wrapper = document.createElement("div");
            const page = document.createElement("div");
            page.classList.add("bloom-page");
            page.setAttribute("data-activity", "drag-sort-sentence");
            page.setAttribute("data-correct-sound", "none");
            page.setAttribute("data-wrong-sound", "none");
            page.setAttribute(
                "data-game-settings",
                JSON.stringify({ offerShowAnswer: true }),
            );
            wrapper.appendChild(page);
            document.body.appendChild(wrapper);
            const sentence = document.createElement("div");
            sentence.classList.add("drag-item-order-sentence");
            const content = document.createElement("div");
            content.classList.add("bloom-content1", "bloom-visibility-code-on");
            content.textContent = "the cat sat";
            sentence.appendChild(content);
            page.appendChild(sentence);
            const showAnswerButton = document.createElement("button");
            showAnswerButton.classList.add("show-correct-button");
            page.appendChild(showAnswerButton);
            prepareActivity(page, () => {});

            click(showAnswerButton);
            const answered = page.querySelector(".drag-item-random-sentence")!;
            expect(answered.textContent).toBe("thecatsat"); // sanity: in order

            click(playAgainButtonOf(page)!);

            const sentences = page.querySelectorAll(
                ".drag-item-random-sentence",
            );
            expect(sentences.length).toBe(1);
            expect(sentences[0]).not.toBe(answered);
            expect(
                sentences[0].querySelectorAll(".drag-item-order-word").length,
            ).toBe(3);
        });
    });

    test("a page whose settings cannot be read is reported and plays as one that sets none", () => {
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});
        try {
            const p = makeDragPage({ allowTriesPerTask: "two" });
            expect(consoleError).toHaveBeenCalled();
            putPieceOnItsTarget(p.piece);
            click(p.checkButton);
            expect(p.wrapper.classList.contains("drag-activity-correct")).toBe(
                true,
            );
            expect(nextButtonOf(p.page)).toBeNull();
        } finally {
            consoleError.mockRestore();
        }
    });

    test("starting play of a page again resets its tries and gives Play again the new action", () => {
        // As code for a kind of page that prepareActivity does not fully reset will do.
        const p = makeDragPage({ allowTriesPerTask: 2 });
        giveWrongAnswer(p.checkButton);
        click(p.tryAgainButton);
        const putPageBackItsOwnWay = vi.fn();

        startPlayingGamePage(p.page, putPageBackItsOwnWay);
        giveWrongAnswer(p.checkButton);
        expect(nextButtonOf(p.page)).toBeNull(); // the earlier try no longer counts
        click(p.tryAgainButton);
        giveWrongAnswer(p.checkButton);
        click(playAgainButtonOf(p.page)!);

        expect(putPageBackItsOwnWay).toHaveBeenCalledTimes(1);
    });

    describe("undoPrepareActivity takes off what the settings added", () => {
        test("from a detached copy, leaving the live page as it is", () => {
            const p = makeDragPage({
                allowTriesPerTask: 1,
                offerShowAnswer: false,
            });
            giveWrongAnswer(p.checkButton);
            const copyWrapper = p.wrapper.cloneNode(true) as HTMLElement;
            const copy = copyWrapper.firstElementChild as HTMLElement;

            undoPrepareActivity(copy);

            expect(nextButtonOf(copy)).toBeNull();
            expect(playAgainButtonOf(copy)).toBeNull();
            expect(copyWrapper.classList.contains("game-page-finished")).toBe(
                false,
            );
            expect(
                copyWrapper.classList.contains("game-page-hides-show-answer"),
            ).toBe(false);
            expect(nextButtonOf(p.page)).not.toBeNull();
            expect(p.wrapper.classList.contains("game-page-finished")).toBe(
                true,
            );
        });

        test("from the live page when play ends", () => {
            const p = makeDragPage({
                allowTriesPerTask: 1,
                offerShowAnswer: false,
            });
            giveWrongAnswer(p.checkButton);

            undoPrepareActivity(p.page);

            expect(nextButtonOf(p.page)).toBeNull();
            expect(playAgainButtonOf(p.page)).toBeNull();
            expect(p.wrapper.classList.contains("game-page-finished")).toBe(
                false,
            );
            expect(
                p.wrapper.classList.contains("game-page-hides-show-answer"),
            ).toBe(false);
        });
    });
});
