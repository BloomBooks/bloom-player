import { describe, expect, it } from "vitest";
import { IReviewThread } from "./reviewApi";
import { filterThreads } from "./reviewThreads";

describe("filterThreads", () => {
    const thread = (id: string, pageId: string, resolved: boolean) =>
        ({
            id,
            pageId,
            resolvedAt: resolved ? "2026-12-22T00:00:00Z" : null,
        }) as IReviewThread;
    const threads = [
        thread("a1", "a", false),
        thread("a2", "a", true),
        thread("b1", "b", false),
    ];
    it.each([
        { pageId: "a", resolved: "unresolved", ids: ["a1"] },
        { pageId: "a", resolved: "resolved", ids: ["a2"] },
        { pageId: "a", resolved: "all", ids: ["a1", "a2"] },
        { pageId: undefined, resolved: "unresolved", ids: ["a1", "b1"] },
        { pageId: undefined, resolved: "all", ids: ["a1", "a2", "b1"] },
    ] as const)("page $pageId, $resolved", ({ pageId, resolved, ids }) => {
        expect(
            filterThreads(threads, pageId, resolved).map((t) => t.id),
        ).toEqual(ids);
    });
});
