import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
    recordRightAnswer,
    recordShowAnswer,
    recordWrongAnswer,
    showNextButton,
    startPlayingGamePage,
    stopPlayingGamePage,
} from "./gamePagePlay";
import { kSoundEffectAttribute } from "./nextButtonAnimation";

// When Next, or Play again, asks for attention. e2e/next-button-animation.spec.ts sees it move.

let page: HTMLElement;
// The buttons that move now.
let moving: Element[];
const realAnimate = Element.prototype.animate;

beforeEach(() => {
    vi.useFakeTimers();
    moving = [];
    Element.prototype.animate = function (this: Element) {
        moving.push(this);
        return {
            cancel: () => (moving = moving.filter((e) => e !== this)),
        } as unknown as Animation;
    };
});
afterEach(() => {
    stopPlayingGamePage(page);
    Element.prototype.animate = realAnimate;
    vi.useRealTimers();
    document.body.innerHTML = "";
});

function play({
    attention = 'data-next-button-animation="gentle-pulse"',
    settings = {},
    isLast = false,
} = {}) {
    document.body.innerHTML = `<div><div class="swiper-slide"><div class="drag-activity-play"><div class="bloom-page" ${attention}
        data-game-settings='${JSON.stringify({ allowTriesPerTask: 2, ...settings })}'><button class="check-button game-button"></button></div></div></div>${
            isLast ? "" : '<div class="swiper-slide"></div>'
        }</div>`;
    page = document.querySelector<HTMLElement>(".bloom-page")!;
    startPlayingGamePage(page, () => {});
}
const movingAfter = (ms: number) => {
    vi.advanceTimersByTime(ms);
    return moving.map((e) => e.className.replace("game-button ", ""));
};
const addSound = (isLooping = false) => {
    const sound = document.createElement("audio");
    let isPaused = false;
    Object.defineProperty(sound, "paused", { get: () => isPaused });
    sound.loop = isLooping;
    page.append(sound);
    return () => (isPaused = true);
};

test("Next moves soon after a right answer, also during its sound and music", () => {
    play();
    expect(movingAfter(5000)).toEqual([]);
    addSound(); // the sound of the answer
    page.querySelector("audio")!.setAttribute(kSoundEffectAttribute, "");
    addSound(true); // music
    recordRightAnswer(page);
    expect(movingAfter(200)).toEqual(["game-next-button"]);
});

test("Next rests while something speaks, and moves again a moment after", () => {
    play();
    recordRightAnswer(page);
    expect(movingAfter(200)).toEqual(["game-next-button"]);
    const endNarration = addSound();
    expect(movingAfter(200)).toEqual([]);
    expect(movingAfter(5000)).toEqual([]);
    endNarration();
    expect(movingAfter(600)).toEqual([]);
    expect(movingAfter(200)).toEqual(["game-next-button"]);
});

test("nothing moves while a try is left, and Next does when the last is used up, or the answer was shown", () => {
    play();
    recordWrongAnswer(page);
    expect(movingAfter(5000)).toEqual([]);
    recordWrongAnswer(page);
    expect(movingAfter(1000)).toEqual(["game-next-button"]);
    stopPlayingGamePage(page);
    moving = [];
    play();
    recordShowAnswer(page);
    expect(movingAfter(1000)).toEqual(["game-next-button"]);
});

test("Next moves between the rounds of a page too, and stops when the next round begins", () => {
    play();
    const next = () =>
        page.querySelector<HTMLElement>(".game-next-button")!.click();
    showNextButton(page, () => {});
    expect(movingAfter(3000)).toEqual(["game-next-button"]);
    next();
    expect(movingAfter(3000)).toEqual([]);
});

test("on the last page of the book Play again moves, unless the page names one to go to", () => {
    play({ isLast: true });
    recordRightAnswer(page);
    expect(movingAfter(1000)).toEqual(["game-play-again-button"]);
    stopPlayingGamePage(page);
    moving = [];
    play({ isLast: true, settings: { goToPageWhenFinished: "menu" } });
    recordRightAnswer(page);
    expect(movingAfter(1000)).toEqual(["game-next-button"]);
});

test("it stops when it is pressed, also when that was before it began", () => {
    play();
    recordRightAnswer(page);
    vi.advanceTimersByTime(1000);
    page.querySelector<HTMLElement>(".game-next-button")!.click();
    expect(movingAfter(0)).toEqual([]);
    stopPlayingGamePage(page);

    play();
    recordRightAnswer(page);
    page.querySelector<HTMLElement>(".game-next-button")!.click();
    expect(movingAfter(5000)).toEqual([]);
});

test.each(["", 'data-next-button-animation="tapping-hand"'])(
    "a page with %s has buttons that stand still",
    (attention) => {
        play({ attention });
        recordRightAnswer(page);
        expect(movingAfter(5000)).toEqual([]);
        expect(page.querySelector(".game-hand")).toBeNull();
    },
);
