import { IReviewThread } from "./reviewApi";

export type ResolvedFilter = "all" | "resolved" | "unresolved";

/** The threads to show; `pageId` undefined means those of every page. */
export function filterThreads(
    threads: IReviewThread[],
    pageId: string | undefined,
    resolved: ResolvedFilter,
): IReviewThread[] {
    return threads.filter(
        (t) =>
            (pageId === undefined || t.pageId === pageId) &&
            (resolved === "all" ||
                !!t.resolvedAt === (resolved === "resolved")),
    );
}
