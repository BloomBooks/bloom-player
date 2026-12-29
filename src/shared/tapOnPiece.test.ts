import { expect, test } from "vitest";
import { decideTapOnPiece } from "./tapOnPiece";

const free = (targetOf: string) => ({ targetOf, isFree: true });
const full = (targetOf: string) => ({ targetOf, isFree: false });

test.each([
    ["the only target", [free("a")], 0],
    ["the only one that is free", [full("a"), free("b"), full("c")], 1],
    [
        "the first free one of several that are alike",
        [full("r"), free("r"), free("r")],
        1,
    ],
    ["nowhere, when all are full", [full("a"), full("b")], undefined],
    ["nowhere, when there is none", [], undefined],
    [
        "where the reader says, among different ones",
        [free("a"), free("b")],
        "ask",
    ],
    [
        "where the reader says, when only some are alike",
        [free("r"), free("r"), free("b")],
        "ask",
    ],
])("a tapped piece goes to %s", (_, targets, expected) => {
    expect(decideTapOnPiece(targets)).toBe(expected);
});
