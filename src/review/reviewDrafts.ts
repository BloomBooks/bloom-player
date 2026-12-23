import { useCallback, useState } from "react";
import { IViewedPage } from "./reviewApi";

/** What someone has written or drawn and not sent yet. */
export interface IDraft {
    text: string;
    screenshot?: string; // the data URL of a JPEG
    // For a new comment: the page that it is about, which stays the same if the user turns the page
    // while writing it.
    page?: IViewedPage;
    // On its way to the server, so it must not be changed; or the server did not take it.
    sending?: "now" | "failed";
}

// The drafts are kept here, and not in the boxes that they are typed in, because a box goes away
// when the reader turns the page, closes the panel or changes the filter, and when someone else
// resolves the thread. Each has a key, which starts with the book's.
export const draftKeys = {
    newComment: (bookInstanceId: string) => `${bookInstanceId}/new`,
    reply: (bookInstanceId: string, threadId: string) =>
        `${bookInstanceId}/reply/${threadId}`,
    edit: (bookInstanceId: string, commentId: string) =>
        `${bookInstanceId}/edit/${commentId}`,
};

export interface IDrafts {
    get: (key: string) => IDraft | undefined;
    /** Change the draft, or start it. */
    change: (key: string, changes: Partial<IDraft>) => void;
    remove: (key: string) => void;
    /**
     * Do what sends the draft to the server. The draft goes away when the server has taken it, and
     * stays when it has not. Gives whether the server took it.
     */
    send: (key: string, action: () => Promise<void>) => Promise<boolean>;
}

export function useDrafts(): IDrafts {
    const [drafts, setDrafts] = useState<{ [key: string]: IDraft }>({});
    const change = useCallback(
        (key: string, changes: Partial<IDraft>) =>
            setDrafts((old) => ({
                ...old,
                [key]: { text: "", ...old[key], ...changes },
            })),
        [],
    );
    const remove = useCallback(
        (key: string) =>
            setDrafts((old) => {
                const { [key]: _removed, ...rest } = old;
                return rest;
            }),
        [],
    );
    const send = useCallback(
        (key: string, action: () => Promise<void>) => {
            change(key, { sending: "now" });
            return action().then(
                () => {
                    remove(key);
                    return true;
                },
                (error) => {
                    console.log(`A comment could not be saved: ${error}`);
                    change(key, { sending: "failed" });
                    return false;
                },
            );
        },
        [change, remove],
    );
    return { get: (key) => drafts[key], change, remove, send };
}
