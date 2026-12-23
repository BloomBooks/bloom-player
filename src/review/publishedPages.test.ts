import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import {
    findThreadsWhosePageChanged,
    getCover,
    getPageHtml,
} from "./publishedPages";

it("finds the threads whose page has changed or gone", async () => {
    const parse = (html: string) =>
        new DOMParser().parseFromString(html, "text/html");
    const before = parse(
        `<div id="same">é</div><div id="edited">teh</div><div id="gone">x</div>`,
    );
    const after = parse(`<div id="edited">the</div><div id="same">é</div>`);
    // The server works out the hash, as SHA-256 of the HTML in UTF-8.
    const thread = (pageId: string) => ({
        id: pageId,
        pageId,
        pageHtmlSha256: createHash("sha256")
            .update(getPageHtml(before, pageId)!, "utf8")
            .digest("hex"),
    });
    const unknown = { id: "unknown", pageId: "gone", pageHtmlSha256: null };

    expect(
        await findThreadsWhosePageChanged(
            [thread("same"), thread("edited"), thread("gone"), unknown],
            after,
        ),
    ).toEqual(["edited", "gone"]);
});

it("tells the covers from the book's other pages", () => {
    const book = new DOMParser().parseFromString(
        `<div id="a" class="bloom-page cover frontCover outsideFrontCover"></div>
        <div id="b" class="bloom-page cover insideFrontCover"></div>
        <div id="c" class="bloom-page numberedPage"></div>
        <div id="d" class="bloom-page cover outsideBackCover"></div>`,
        "text/html",
    );
    expect(
        ["a", "b", "c", "d", "gone"].map((id) => getCover(book, id)),
    ).toEqual(["front", undefined, undefined, "back", undefined]);
});
