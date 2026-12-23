import axios from "axios";
import { computeBookUrlParts } from "../bookLoader";

// The pages of a book as they were published, before the player changed anything in them (a game's
// pages change as it is played). A comment keeps its page's HTML, so that whoever acts on it can
// tell whether the page has changed since, and how.

/** Reads the book's htm file again. The player has just loaded it, so the browser has it. */
export async function getPublishedBook(url: string): Promise<Document> {
    // The address can name a page of the book after a #, and a book's folder can end with a slash.
    const { urlOfBookHtmlFile } = computeBookUrlParts(
        url.replace(/#.*$/, "").replace(/(\/|%2f)$/i, ""),
    );
    const { data } = await axios.get(urlOfBookHtmlFile);
    return new DOMParser().parseFromString(data, "text/html");
}

export function getPageHtml(
    book: Document,
    pageId: string,
): string | undefined {
    return book.getElementById(pageId)?.outerHTML;
}

export type Cover = "front" | "back";

/** Which cover of the book this page is, if it is one. */
export function getCover(book: Document, pageId: string): Cover | undefined {
    const classes = book.getElementById(pageId)?.classList;
    if (classes?.contains("outsideFrontCover")) return "front";
    if (classes?.contains("outsideBackCover")) return "back";
    return undefined;
}

/**
 * The ids of the threads whose page is no longer as it was when the thread was started, or is
 * gone from the book.
 */
export async function findThreadsWhosePageChanged(
    threads: { id: string; pageId: string; pageHtmlSha256: string | null }[],
    book: Document,
): Promise<string[]> {
    const changed: string[] = [];
    for (const thread of threads) {
        if (!thread.pageHtmlSha256) continue; // we don't know how the page was
        if (
            (await getPageHash(book, thread.pageId)) !== thread.pageHtmlSha256
        ) {
            changed.push(thread.id);
        }
    }
    return changed;
}

// The threads are compared again each time they are read from the server; the book stays the same.
const hashesOfPages = new WeakMap<
    Document,
    { [pageId: string]: Promise<string> | undefined }
>();

/** Undefined when the page is not in the book. */
async function getPageHash(
    book: Document,
    pageId: string,
): Promise<string | undefined> {
    const html = getPageHtml(book, pageId);
    if (!html) return undefined;
    const hashes = hashesOfPages.get(book) ?? {};
    hashesOfPages.set(book, hashes);
    return (hashes[pageId] = hashes[pageId] ?? sha256Hex(html));
}

async function sha256Hex(text: string): Promise<string> {
    const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(text),
    );
    return Array.from(new Uint8Array(digest))
        .map((b) => ("0" + b.toString(16)).slice(-2)) // Chrome 54 has no padStart
        .join("");
}
