import { describe, expect, test } from "vitest";
import {
    decideGesture,
    GestureMeaning,
    GesturePoint,
    GestureRules,
    getSpeedAlong,
    Motion,
    moveOn,
    stretch,
    unstretch,
} from "./drawerGesture";

const kPiece: GestureRules = {
    canPickUp: true,
    swipeScrolls: true,
    slop: 8,
    edges: { from: 0, to: 100 },
};
const kChoice = { ...kPiece, canPickUp: false };
const kNoSwipe = { ...kPiece, swipeScrolls: false };

// The points of a pointer that goes down at (0, 50) and then is at each of these places, one every 16 ms unless it says when.
const go = (...places: [along: number, across: number, time?: number][]) =>
    [[0, 0, 0] as [number, number, number], ...places].map(
        ([along, across, time], i): GesturePoint => ({
            along,
            across: 50 + across,
            time: time ?? i * 16,
        }),
    );

// A straight way of 20 pixels at this angle from the row.
const at = (degrees: number) => {
    const angle = (degrees * Math.PI) / 180;
    return go([20 * Math.cos(angle), 20 * Math.sin(angle)]);
};

describe("what a pointer in a drawer means", () => {
    test.each<[string, GesturePoint[], GestureRules, GestureMeaning]>([
        ["hardly moved", go([3, 2]), kPiece, "none"],
        ["along the row", at(0), kPiece, "scroll"],
        ["back along the row", at(180), kPiece, "scroll"],
        ["nearly along the row", at(25), kPiece, "scroll"],
        ["on a diagonal", at(45), kPiece, "pickUp"],
        ["a bit less than a diagonal", at(38), kPiece, "pickUp"],
        ["up and back", at(-140), kPiece, "pickUp"],
        ["across", at(90), kPiece, "pickUp"],
        [
            "along, then across inside the drawer",
            go([20, 0], [20, 40]),
            kPiece,
            "scroll",
        ],
        [
            "along, then out of the drawer",
            go([20, 0], [60, 30], [80, 55]),
            kPiece,
            "pickUp",
        ],
        [
            "along, then out at the other side",
            go([20, 0], [60, -30], [80, -55]),
            kPiece,
            "pickUp",
        ],
        ["still for a while", go([2, 1, 300]), kPiece, "pickUp"],
        [
            "still for a while, and then along",
            go([1, 1, 310], [30, 0, 330]),
            kPiece,
            "pickUp",
        ],
        [
            "along at once, and slowly on",
            go([10, 0, 50], [14, 0, 900]),
            kPiece,
            "scroll",
        ],
        // Something that only takes taps.
        ["across, on a choice", at(90), kChoice, "scroll"],
        [
            "out of the drawer, on a choice",
            go([20, 0], [60, 90]),
            kChoice,
            "scroll",
        ],
        ["still for a while, on a choice", go([2, 1, 900]), kChoice, "none"],
        // The author wants no scrolling by swipes.
        ["along, with no swipes", at(0), kNoSwipe, "pickUp"],
        [
            "along on a choice, with no swipes",
            at(0),
            { ...kChoice, swipeScrolls: false },
            "none",
        ],
    ])("%s", (_, points, rules, expected) => {
        expect(decideGesture(points, rules)).toBe(expected);
    });

    test.each<[string, GesturePoint[], GestureRules, GestureMeaning]>([
        ["a piece", go([3, 2]), kPiece, "tap"],
        ["a choice, however long", go([3, 2, 900]), kChoice, "tap"],
        ["a swipe", at(0), kPiece, "scroll"],
        [
            "a swipe where they do nothing",
            at(0),
            { ...kChoice, swipeScrolls: false },
            "none",
        ],
    ])("and when it has gone up: %s", (_, points, rules, expected) => {
        expect(decideGesture(points, rules, true)).toBe(expected);
    });
});

test("the speed of a flick is that of its end, and a finger that came to rest has none", () => {
    const flick = go([10, 0, 100], [30, 0, 200], [70, 0, 220], [110, 0, 240]);
    expect(getSpeedAlong(flick)).toBeCloseTo(2);
    expect(
        getSpeedAlong([
            ...flick,
            ...go([0, 0]).map((p) => ({ ...p, along: 110, time: 500 })),
        ]),
    ).toBe(0);
});

test("past its end the row follows the finger less and less", () => {
    const shown = [0, 50, 100, 200, 1000].map((pulled) => stretch(pulled, 300));
    expect(shown[0]).toBe(0);
    expect(shown[1]).toBeGreaterThan(20);
    expect(shown[1]).toBeLessThan(28);
    expect(shown[2] - shown[1]).toBeLessThan(shown[1]);
    expect(shown[4]).toBeLessThan(300);
    expect(stretch(-50, 300)).toBe(-shown[1]);
    // A finger that takes hold of the row there finds it where it is.
    for (const pulled of [-120, 0, 40, 260]) {
        expect(unstretch(stretch(pulled, 300), 300)).toBeCloseTo(pulled);
    }
});

describe("a row that moves by itself", () => {
    // Where it is every 16 ms until it rests.
    function play(motion: Motion, maxScroll: number): number[] {
        const positions = [motion.position];
        let next: Motion | undefined = motion;
        while (next && positions.length < 500) {
            next = moveOn(next, maxScroll, 16);
            if (next) positions.push(next.position);
        }
        expect(positions.length).toBeLessThan(500);
        return positions;
    }

    test("glides on after a flick, and slows down", () => {
        const positions = play({ position: 100, speed: 1 }, 2000);
        const end = positions[positions.length - 1];
        expect(end).toBeGreaterThan(300);
        expect(end).toBeLessThan(500);
        expect(positions).toEqual([...positions].sort((a, b) => a - b));
    });

    test.each([
        [1, 200],
        [-1, 0],
    ])(
        "flicked at %d past its end, goes a little past it and settles there",
        (speed, end) => {
            const positions = play({ position: 100, speed }, 200);
            const furthest =
                Math.max(...positions.map((p) => Math.abs(p - 100))) - 100;
            expect(furthest).toBeGreaterThan(3);
            expect(furthest).toBeLessThan(40);
            expect(
                Math.abs(positions[positions.length - 1] - end),
            ).toBeLessThan(1);
            // It does not swing back into the row.
            const firstPast = positions.findIndex((p) => p > 200 || p < 0);
            positions
                .slice(firstPast)
                .forEach((p) => expect(p >= 200 || p <= 0).toBe(true));
        },
    );

    test("let go past its end, springs back in about a quarter of a second, also when all of the row fits", () => {
        const positions = play({ position: 60, speed: 0 }, 0);
        expect(positions[positions.length - 1]).toBeLessThan(1);
        expect(positions.length * 16).toBeGreaterThan(150);
        expect(positions.length * 16).toBeLessThan(500);
    });
});
