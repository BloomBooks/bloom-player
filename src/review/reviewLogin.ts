import { useEffect, useState } from "react";
import { setReviewLoginCallback } from "../externalContext";

// Who the reader is on Bloom Library, for commenting on the book. The host signs people in, and
// tells us in a message; see "Letting people comment on a book" in README.md.

export interface IReviewLogin {
    sessionToken: string;
    email: string;
    // Which Bloom Library the login is for, and so which one has the book's comments.
    parseEnvironment: "prod" | "dev";
    apiUrl: string;
    // The book that the host was asked about, when its answer is only for that one, and its id on
    // Bloom Library. Different people can upload the same book, and then only the host knows which
    // of the uploads it is showing.
    bookInstanceId?: string;
    bookId?: string;
}

const kDefaultApiUrl = "https://api.bloomlibrary.org/v1";

/** Undefined when nobody is signed in, or the host has not said. */
export function useReviewLogin(): IReviewLogin | undefined {
    const [login, setLogin] = useState<IReviewLogin>();
    useEffect(
        () =>
            setReviewLoginCallback((message) => {
                const told = message.sessionToken
                    ? { apiUrl: kDefaultApiUrl, ...message }
                    : undefined;
                // A host may send the same login again, which must not start everything over.
                setLogin((old) =>
                    JSON.stringify(old) === JSON.stringify(told) ? old : told,
                );
            }),
        [],
    );
    return login;
}
