import axios from "axios";
import { IReviewLogin } from "./reviewLogin";

// The comments that people make on the pages of a book. The server is the reviewComments function
// in the bloom-core-supabase repo.

export interface IReviewComment {
    id: string;
    body: string;
    hasScreenshot: boolean; // see getScreenshot
    authorName: string;
    authorIsBot: boolean;
    isMine: boolean; // the user wrote it, so may edit or delete it
    createdAt: string;
    editedAt: string | null;
}

export interface IReviewThread {
    id: string;
    pageId: string;
    pageNumber: string | null; // null for a page that shows no number, such as the cover
    pageHtmlSha256: string | null; // the page as it was then: see publishedPages.ts
    languageTag: string | null; // the language the player was showing
    claimedByName: string | null; // the worker that is at work on the thread now
    resolvedByName: string | null;
    resolvedAt: string | null; // null while the thread is unresolved
    comments: IReviewComment[]; // the one that started the thread, then the replies
}

/** What someone wrote, and perhaps a picture of the page with their highlighting on it. */
export interface ICommentContent {
    body: string;
    screenshot?: string; // the data URL of a JPEG
}

/** What someone was looking at when they started a thread. */
export interface IViewedPage {
    pageId: string;
    pageNumber: string; // empty for a page that shows no number, such as the cover
    languageTag: string;
    playerVersion: string;
    playerSize: string; // in CSS pixels, such as 900x620
}

/** The server's comments on one book, as one signed-in person sees them. */
export class ReviewApi {
    constructor(
        private login: IReviewLogin,
        private bookInstanceId: string,
    ) {}

    public async getThreads(): Promise<IReviewThread[]> {
        const { data } = await axios.get(this.url(""), this.options());
        // A server that lacks this function can answer 200 with something else.
        if (!Array.isArray(data?.threads)) {
            throw new Error("The server gave no threads");
        }
        return data.threads;
    }

    /** The picture that came with a comment. */
    public async getScreenshot(
        threadId: string,
        commentId: string,
    ): Promise<Blob> {
        const { data } = await axios.get(
            this.url(`/${threadId}/${commentId}:screenshot`),
            { ...this.options(), responseType: "blob" },
        );
        return data;
    }

    // Each of these returns the thread as it now is.

    public startThread(
        viewed: IViewedPage & { pageHtml?: string },
        content: ICommentContent,
    ): Promise<IReviewThread> {
        return this.post("", { ...viewed, ...content });
    }

    public reply(
        threadId: string,
        content: ICommentContent,
    ): Promise<IReviewThread> {
        return this.post(`/${threadId}`, content);
    }

    public setResolved(
        threadId: string,
        resolved: boolean,
    ): Promise<IReviewThread> {
        return this.post(`/${threadId}:${resolved ? "resolve" : "reopen"}`, {});
    }

    public editComment(
        threadId: string,
        commentId: string,
        body: string,
    ): Promise<IReviewThread> {
        return this.post(`/${threadId}/${commentId}:edit`, { body });
    }

    /** Returns null when that was the thread's only comment, so that the thread is gone. */
    public deleteComment(
        threadId: string,
        commentId: string,
    ): Promise<IReviewThread | null> {
        return this.post(`/${threadId}/${commentId}:delete`, {});
    }

    private async post(rest: string, body: object): Promise<any> {
        return (await axios.post(this.url(rest), body, this.options())).data;
    }

    private url(rest: string): string {
        const { apiUrl, bookId, bookInstanceId, parseEnvironment } = this.login;
        // The host's bookId is no use once a link has taken the reader to another book.
        const book =
            bookId && bookInstanceId === this.bookInstanceId
                ? bookId
                : this.bookInstanceId;
        return `${apiUrl}/reviewComments/${book}${rest}?env=${parseEnvironment}`;
    }

    private options() {
        return { headers: { "Authentication-Token": this.login.sessionToken } };
    }
}
