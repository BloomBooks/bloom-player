import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import ReactDOM from "react-dom";
import CloseIcon from "@material-ui/icons/Close";
import { CommentBox, IDrawingControl } from "./CommentBox";
import { canDraw, Tool } from "./drawing";
import { DrawingOverlay } from "./DrawingOverlay";
import { getCover, getPageHtml } from "./publishedPages";
import "./review.less";
import { draftKeys, IDrafts, useDrafts } from "./reviewDrafts";
import { ReviewLanguages, useReviewStrings } from "./reviewStrings";
import { ReviewThread } from "./ReviewThread";
import { filterThreads, ResolvedFilter } from "./reviewThreads";
import { IReview } from "./useReview";

const kPanelId = "reviewPanel";
// Where all of the panel scrolls: @smallWindow in review.less.
const kSmallWindow = "(max-width: 480px), (max-height: 500px)";

/** How much of the window's width or height the comments panel takes from the book. */
export function getReviewPanelSize(): { width: number; height: number } {
    const panel = document.getElementById(kPanelId);
    if (!panel) return { width: 0, height: 0 };
    const isBelowBook =
        panel.offsetWidth === document.documentElement.clientWidth;
    return isBelowBook
        ? { width: 0, height: panel.offsetHeight }
        : { width: panel.offsetWidth, height: 0 };
}

/** The comments on a book: threads that can be answered and resolved. */
export const ReviewPanel: React.FunctionComponent<{
    review: IReview | undefined; // undefined while the panel is closed
    /** While someone draws on the page, the player must stay on it. */
    onDrawing: (isDrawing: boolean) => void;
    preferredLanguages: string[];
}> = ({ review, onDrawing, preferredLanguages }) => {
    const drafts = useDrafts();
    const isOpen = !!review;
    const wasOpen = useRef(isOpen);
    useLayoutEffect(() => {
        if (isOpen === wasOpen.current) return;
        wasOpen.current = isOpen;
        document.body.classList.toggle("showingReview", isOpen);
        // The player and swiper fit the book to the space that is left.
        window.dispatchEvent(new Event("resize"));
    }, [isOpen]);
    if (!review) return null;
    // The panel is outside the player's root element, where the player takes the space bar for Play
    // and Pause, and it keeps its other keys from the listeners on the document that turn pages.
    return ReactDOM.createPortal(
        <ReviewLanguages.Provider value={preferredLanguages}>
            <div onKeyDown={(e) => e.stopPropagation()}>
                <OpenPanel
                    key={review.bookInstanceId}
                    review={review}
                    drafts={drafts}
                    onDrawing={onDrawing}
                />
            </div>
        </ReviewLanguages.Provider>,
        document.body,
    );
};

const OpenPanel: React.FunctionComponent<{
    review: IReview;
    drafts: IDrafts;
    onDrawing: (isDrawing: boolean) => void;
}> = ({ review, drafts, onDrawing }) => {
    const t = useReviewStrings();
    const { api, bookInstanceId, threads, page, putThread } = review;
    const [resolvedFilter, setResolvedFilter] =
        useState<ResolvedFilter>("unresolved");
    // Start with the page's comments, unless only other pages have something to look at.
    const [showAllPages, setShowAllPages] = useState(
        () =>
            filterThreads(threads, page.pageId, "unresolved").length === 0 &&
            filterThreads(threads, undefined, "unresolved").length > 0,
    );

    // The page that someone is drawing on, with what, and the key of the draft that it is for.
    const [drawing, setDrawing] = useState<{
        key: string;
        pageId: string;
        tool: Tool;
    }>();
    const finishRef = useRef<() => Promise<string | undefined>>();
    const finishDrawing = () =>
        finishRef.current?.() ?? Promise.resolve(undefined);
    const isDrawing = !!drawing;
    useEffect(() => {
        onDrawing(isDrawing);
        return () => onDrawing(false);
    }, [isDrawing, onDrawing]);
    const drawingFor = (
        key: string,
        pageId: string,
    ): IDrawingControl | undefined => {
        if (!canDraw()) return undefined;
        const isThisOne = drawing?.key === key;
        return {
            tool: isThisOne ? drawing.tool : undefined,
            // Only on the page that the comment is about, and one drawing at a time.
            isAvailable: isThisOne || (!drawing && pageId === page.pageId),
            // A drawing stays about the page that it was begun on.
            use: (tool) =>
                setDrawing((old) =>
                    old ? { ...old, tool } : { key, pageId, tool },
                ),
            finish: () =>
                isThisOne ? finishDrawing() : Promise.resolve(undefined),
        };
    };

    const newCommentKey = draftKeys.newComment(bookInstanceId);
    const newComment = drafts.get(newCommentKey);
    const newCommentPage = newComment?.page ?? page;

    const pageLabel = (page: { pageId: string; pageNumber: string | null }) => {
        if (page.pageNumber) {
            return t("Page", "Page {number}", { number: page.pageNumber });
        }
        const cover =
            review.publishedBook && getCover(review.publishedBook, page.pageId);
        if (cover === "front") return t("Cover", "Cover");
        if (cover === "back") return t("BackCover", "Back cover");
        return t("UnnumberedPage", "Unnumbered page");
    };
    const threadsOfPages = filterThreads(
        threads,
        showAllPages ? undefined : page.pageId,
        "all",
    );
    // Someone else can resolve a thread while the user is answering it.
    const shownThreads = threadsOfPages.filter(
        (thread) =>
            filterThreads([thread], undefined, resolvedFilter).length > 0 ||
            !!drafts.get(draftKeys.reply(bookInstanceId, thread.id)),
    );

    return (
        <>
            <aside id={kPanelId} aria-label={t("Comments", "Comments")}>
                <div className="panelTop">
                    <h2 className="grow">{t("Comments", "Comments")}</h2>
                    <button
                        className="iconButton"
                        // A drawing that is not finished stays with its unsent comment.
                        onClick={() =>
                            finishDrawing().then(review.close, () => undefined)
                        }
                        aria-label={t("Close", "Close")}
                    >
                        <CloseIcon />
                    </button>
                </div>
                <div className="filters">
                    <button
                        aria-pressed={!showAllPages}
                        onClick={() => setShowAllPages(false)}
                    >
                        {pageLabel(page)}
                    </button>
                    <button
                        aria-pressed={showAllPages}
                        onClick={() => setShowAllPages(true)}
                    >
                        {t("AllPages", "All pages")}
                    </button>
                    <select
                        value={resolvedFilter}
                        onChange={(e) =>
                            setResolvedFilter(e.target.value as ResolvedFilter)
                        }
                        aria-label={t(
                            "WhichComments",
                            "Which comments to show",
                        )}
                    >
                        <option value="all">{t("All", "All")}</option>
                        <option value="resolved">
                            {t("Resolved", "Resolved")}
                        </option>
                        <option value="unresolved">
                            {t("Unresolved", "Unresolved")}
                        </option>
                    </select>
                </div>
                <div className="threads">
                    {shownThreads.map((thread) => (
                        <ReviewThread
                            key={thread.id}
                            review={review}
                            drafts={drafts}
                            thread={thread}
                            pageLabel={
                                showAllPages ? pageLabel(thread) : undefined
                            }
                            drawingFor={drawingFor}
                        />
                    ))}
                    {shownThreads.length === 0 && (
                        <p className="quiet">
                            {t("None", "No comments to show here.")}
                        </p>
                    )}
                </div>
                <div className="newComment">
                    <CommentBox
                        // In a small window this would scroll past the comments that are there,
                        // and a phone's keyboard would cover them.
                        takeFocus={
                            !review.openedByItself &&
                            !window.matchMedia(kSmallWindow).matches
                        }
                        rows={2}
                        label={t("NewComment", "New comment: {page}", {
                            page: pageLabel(newCommentPage),
                        })}
                        showLabel={true}
                        buttonLabel={t("Comment", "Comment")}
                        drawing={drawingFor(
                            newCommentKey,
                            newCommentPage.pageId,
                        )}
                        drafts={drafts}
                        draftKey={newCommentKey}
                        newDraft={{ page }}
                        send={(content) =>
                            review
                                .whenBookIsRead()
                                .then((book) =>
                                    api.startThread(
                                        {
                                            ...newCommentPage,
                                            pageHtml:
                                                book &&
                                                getPageHtml(
                                                    book,
                                                    newCommentPage.pageId,
                                                ),
                                        },
                                        content,
                                    ),
                                )
                                .then((thread) => putThread(thread.id, thread))
                        }
                        onSent={() => {
                            // Let people see what they just wrote.
                            setResolvedFilter((f) =>
                                f === "resolved" ? "unresolved" : f,
                            );
                        }}
                    />
                </div>
            </aside>
            {drawing && (
                <DrawingOverlay
                    pageId={drawing.pageId}
                    tool={drawing.tool}
                    onDone={(screenshot) => {
                        drafts.change(drawing.key, {
                            screenshot,
                            ...(drawing.key === newCommentKey
                                ? { page: newCommentPage }
                                : {}),
                        });
                        setDrawing(undefined);
                    }}
                    onCancel={() => setDrawing(undefined)}
                    finishRef={finishRef}
                />
            )}
        </>
    );
};
