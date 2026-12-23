import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import packageJson from "../../package.json";
import { ICommentButton } from "../controlBar";
import { requestReviewLogin } from "../externalContext";
import {
    findThreadsWhosePageChanged,
    getPublishedBook,
} from "./publishedPages";
import { IReviewThread, IViewedPage, ReviewApi } from "./reviewApi";
import { useReviewLogin } from "./reviewLogin";
import { filterThreads } from "./reviewThreads";

// How often an open panel looks for what other people and the worker have done.
const kRefreshMs = 60 * 1000;

export interface IShownPage {
    bookInstanceId: string;
    pageId: string;
    pageNumber: string; // empty for a page that shows no number, such as the cover
}

/** What the open comments panel works with. */
export interface IReview {
    bookInstanceId: string;
    api: ReviewApi;
    userName: string;
    /** The book before the player changed anything in it; undefined until it is read. */
    publishedBook: Document | undefined;
    /** Waits for publishedBook. Gives undefined if the book cannot be read. */
    whenBookIsRead: () => Promise<Document | undefined>;
    threads: IReviewThread[];
    /** The threads whose page is no longer as it was when they were started. */
    idsOfThreadsWhosePageChanged: string[];
    page: IViewedPage;
    /** The panel opened by itself, so it must not take the keyboard focus from the book. */
    openedByItself: boolean;
    close: () => void;
    /** Record that this is how the server now has the thread; null means it was deleted. */
    putThread: (id: string, thread: IReviewThread | null) => void;
}

/**
 * The comments on the book in the player: loads them without holding up the book, and opens the
 * panel when the book has unresolved comments. There is no button when the server gives no
 * comments, because nobody is signed in, the user may not comment on this book, or there is no
 * internet.
 */
export function useReview(
    bookUrl: string,
    languageTag: string,
): {
    pageShown: (page: IShownPage) => void;
    commentButton?: ICommentButton;
    panel?: IReview; // while the panel is open
} {
    const login = useReviewLogin();

    // Most readers never sign in, so the player is not rendered again for them at each page.
    const latestPage = useRef<IShownPage>();
    const latestUrl = useRef(bookUrl);
    latestUrl.current = bookUrl;
    const isSignedIn = useRef(false);
    const [shownPage, setShownPage] = useState<IShownPage>();
    const pageShown = useCallback((page: IShownPage) => {
        if (page.bookInstanceId !== latestPage.current?.bookInstanceId) {
            requestReviewLogin({
                bookInstanceId: page.bookInstanceId,
                bookUrl: latestUrl.current,
            });
        }
        latestPage.current = page;
        if (isSignedIn.current) setShownPage(page);
    }, []);
    useEffect(() => {
        isSignedIn.current = !!login;
        setShownPage(login && latestPage.current);
    }, [login]);

    const bookInstanceId = shownPage?.bookInstanceId;
    const api = useMemo(
        () =>
            login &&
            bookInstanceId &&
            // Not the host's answer about the book that the reader has just left.
            (!login.bookInstanceId || login.bookInstanceId === bookInstanceId)
                ? new ReviewApi(login, bookInstanceId)
                : undefined,
        [login, bookInstanceId],
    );

    // The threads go with the api that they came from, so that an answer that arrives after the
    // reader has gone to another book, or someone else has signed in, is not taken for theirs.
    const [loaded, setLoaded] = useState<{
        api: ReviewApi;
        threads: IReviewThread[];
    }>();
    const threads = loaded && loaded.api === api ? loaded.threads : undefined;

    // Counts the changes to the threads, so that what the server had before a change that the user
    // has made since does not replace it.
    const version = useRef(0);
    const load = useCallback(() => {
        if (!api) return;
        const versionAsked = ++version.current;
        api.getThreads().then(
            (threads) => {
                if (versionAsked === version.current) {
                    setLoaded({ api, threads });
                }
            },
            // The book can be read without its comments, so nobody needs to be told.
            (error) => console.log(`No review comments: ${error}`),
        );
    }, [api]);
    const putThread = useCallback(
        (id: string, thread: IReviewThread | null) =>
            setLoaded((old) => {
                if (!old || old.api !== api) return old;
                version.current++;
                const others = old.threads.filter((t) => t.id !== id);
                if (!thread) return { api: old.api, threads: others };
                const isNew = others.length === old.threads.length;
                return {
                    api: old.api,
                    threads: isNew
                        ? [...others, thread]
                        : old.threads.map((t) => (t.id === id ? thread : t)),
                };
            }),
        [api],
    );

    const [openedBy, setOpenedBy] = useState<"user" | "itself">();
    const isOpen = !!openedBy && !!threads;
    // Whether the panel may still open by itself: once per book, unless the user acts first.
    const mayOpenByItself = useRef(true);
    useEffect(() => {
        setOpenedBy(undefined);
        mayOpenByItself.current = true;
        load();
    }, [load]);
    useEffect(() => {
        if (!threads || !mayOpenByItself.current) return;
        mayOpenByItself.current = false;
        if (filterThreads(threads, undefined, "unresolved").length > 0) {
            setOpenedBy("itself");
        }
    }, [threads]);
    useEffect(() => {
        if (!isOpen) return;
        const timer = window.setInterval(() => {
            if (!document.hidden) load();
        }, kRefreshMs);
        return () => window.clearInterval(timer);
    }, [isOpen, load]);

    const [readBook, setReadBook] = useState<{ url: string; book: Document }>();
    const publishedBook = readBook?.url === bookUrl ? readBook.book : undefined;
    const [changedIds, setChangedIds] = useState<string[]>([]);
    const reading = useRef<{
        url: string;
        promise: Promise<Document | undefined>;
    }>();
    const whenBookIsRead = () =>
        reading.current?.promise ?? Promise.resolve(undefined);
    useEffect(() => {
        if (!isOpen || reading.current?.url === bookUrl) return;
        const promise = getPublishedBook(bookUrl).catch((error) => {
            console.log(`Could not read the book again: ${error}`);
            return undefined;
        });
        reading.current = { url: bookUrl, promise };
        promise.then((book) => {
            // The reader may have gone on to another book meanwhile.
            if (book && reading.current?.promise === promise) {
                setReadBook({ url: bookUrl, book });
            }
        });
    }, [isOpen, bookUrl]);
    useEffect(() => {
        if (!threads || !publishedBook) return;
        let isCurrent = true;
        findThreadsWhosePageChanged(threads, publishedBook).then(
            (ids) => {
                if (isCurrent) setChangedIds(ids);
            },
            (error) => console.log(`Could not compare the pages: ${error}`),
        );
        return () => {
            isCurrent = false;
        };
    }, [threads, publishedBook]);

    const close = useCallback(() => setOpenedBy(undefined), []);
    if (!api || !login || !shownPage || !threads) return { pageShown };
    return {
        pageShown,
        commentButton: {
            pressed: isOpen,
            count: filterThreads(threads, shownPage.pageId, "unresolved")
                .length,
            onClick: () => {
                if (!isOpen) load();
                setOpenedBy(isOpen ? undefined : "user");
            },
        },
        panel: isOpen
            ? {
                  bookInstanceId: shownPage.bookInstanceId,
                  api,
                  userName: login.email.split("@")[0],
                  publishedBook,
                  whenBookIsRead,
                  threads,
                  idsOfThreadsWhosePageChanged: changedIds,
                  page: {
                      pageId: shownPage.pageId,
                      pageNumber: shownPage.pageNumber,
                      languageTag,
                      playerVersion: packageJson.version,
                      playerSize: `${document.documentElement.clientWidth}x${document.documentElement.clientHeight}`,
                  },
                  openedByItself: openedBy === "itself",
                  close,
                  putThread,
              }
            : undefined,
    };
}
