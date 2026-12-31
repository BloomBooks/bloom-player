const jumpHistory: { bookId: string; pageId: string }[] = [];

type ILocation = { bookUrl?: string; pageId?: string };

export function canGoBack() {
    return jumpHistory.length > 0;
}
export function tryPopPlayerHistory(
    currentBookId: string,
): ILocation | undefined {
    const previousLocation = jumpHistory.pop();
    if (previousLocation) {
        // console.log(
        //     "Going Back. Current History is: ",
        //     JSON.stringify(jumpHistory, null, 2),
        // );
        return {
            bookUrl:
                currentBookId === previousLocation.bookId
                    ? undefined // we don't want to switch books, just pages
                    : urlFromBookId(previousLocation.bookId),
            pageId: previousLocation.pageId,
        };
    }
    return undefined;
}

// What takes the reader somewhere when it is clicked.
const kLinks = "[href], [data-href]";

/** All the links in this element. */
export const findLinksIn = (element: Element): Element[] =>
    Array.from(element.querySelectorAll(kLinks));

/** The link that this element is, or is in. */
export const findLinkAround = (element: Element): Element | null =>
    element.closest(kLinks);

/** Where the link goes: a url, "#" and the id of a page, or "back". */
export const getTargetOfLink = (link: Element): string | undefined =>
    link.getAttribute("href") || link.getAttribute("data-href") || undefined;

export function checkClickForBookOrPageJump(
    event: MouseEvent,
    currentBookInstanceId: string,
    getCurrentPageId: () => string,
): ILocation | undefined {
    const linkElement = findLinkAround(event.target as Element);
    if (!linkElement) return undefined;
    event.preventDefault(); // don't let a link click become a drag
    event.stopPropagation();

    const href = getTargetOfLink(linkElement);
    if (!href) return undefined;
    if (href.startsWith("http://") || href.startsWith("https://")) {
        // This is a generic external link. We open it in a new window or tab.
        // (The host possibly could intercept this and open a browser to handle it.)
        window.open(href, "_blank", "noreferrer");
        return undefined;
    }

    let targetBookId: string | undefined = undefined;
    let targetPageId: string | undefined = undefined;

    if (href === "back") {
        const previousLocation = jumpHistory.pop();
        if (previousLocation) {
            return {
                bookUrl:
                    currentBookInstanceId === previousLocation.bookId
                        ? undefined // we don't want to switch books, just pages
                        : urlFromBookId(previousLocation.bookId!),
                pageId: previousLocation.pageId,
            };
        } else return undefined;
    } else if (href.startsWith("/book/")) {
        const target = parseTargetBookUrl(href);
        targetBookId = target.bookId;
        targetPageId = target.pageId;

        if (target.bookId === currentBookInstanceId) {
            // link within this book, we can forget the book and just use the page
            targetBookId = undefined;
        }
    } else if (href.startsWith("#")) {
        targetPageId = href.substring(1);
    }
    const currentPageId = getCurrentPageId();
    if (targetBookId) {
        pushLocation(currentBookInstanceId, currentPageId, "Changing books");
        return {
            bookUrl: urlFromBookId(targetBookId),
            pageId: targetPageId,
        };
    } else if (targetPageId) {
        // not changing books, just pages
        pushLocation(currentBookInstanceId, currentPageId, "Changing pages");

        return { pageId: targetPageId };
    }

    return undefined; // nothing to do as far as navigation goes
}

function pushLocation(bookId: string, pageId: string, comment: string) {
    jumpHistory.push({ bookId, pageId });
    //   console.log(
    //     comment + " Current History is: ",
    //     JSON.stringify(jumpHistory, null, 2)
    //   );
}

function urlFromBookId(bookId: string) {
    return `/book/${bookId}/index.htm`;
}

function parseTargetBookUrl(url: string) {
    // the format is "/book/BOOKID#PAGEID" where the page id is optional
    try {
        const bloomUrl = new URL(url, window.location.origin);
        if (!bloomUrl.pathname.startsWith("/book/")) {
            throw new Error("Invalid book URL format");
        }
        const bookId = bloomUrl.pathname.replace("/book/", "");
        const pageId = bloomUrl.hash.replace("#", "");
        return { bookId, pageId };
    } catch (error) {
        console.error("Error parsing book URL:", error);
        return { bookId: undefined, pageId: undefined };
    }
}
