import { Page } from "@playwright/test";

// Helpers for specs that serve a test book with its "Just Text" content page changed. The test
// books two-language-talking-book and opus-talking-book both have this page, made from Bloom's
// Just Text template, with one text box.

export const kJustTextPageId = "c377a798-4397-427d-8d8b-79ed96a3119b";

// Serves the book file that `bookFileGlob` matches with its html changed by `change`, which
// returns the new html, or undefined when the fixture no longer has what it changes.
export async function serveChangedBook(
    page: Page,
    bookFileGlob: string,
    change: (html: string) => string | undefined,
): Promise<void> {
    await page.route(bookFileGlob, async (route) => {
        const response = await route.fetch();
        const html = change(await response.text());
        if (html === undefined)
            throw new Error(
                "test setup: the fixture's Just Text page has changed",
            );
        await route.fulfill({ response, body: html });
    });
}

// The book's html with `markup` at the start of the Just Text page's content, before its text
// box, or undefined when the page is not there. The text box sits in the first
// split-pane-component-inner after the page's id.
export function insertAtStartOfJustTextPage(
    html: string,
    markup: string,
): string | undefined {
    const textPageStart = new RegExp(
        `id="${kJustTextPageId}"[\\s\\S]*?<div class="split-pane-component-inner">`,
    );
    if (!textPageStart.test(html)) return undefined;
    return html.replace(textPageStart, (start) => start + markup);
}

// The book's html with 40 more paragraphs, then `lastParagraph`, after `paragraph`, so that the
// box holding `paragraph` is far too short for its text; or undefined when `paragraph` is not
// there.
export function overfillTextBox(
    html: string,
    paragraph: string,
    lastParagraph: string,
): string | undefined {
    if (!html.includes(paragraph)) return undefined;
    const extra: string[] = [];
    for (let i = 1; i <= 40; i++)
        extra.push(
            `<p>Paragraph ${i} of extra text that makes this page much too long for its text box.</p>`,
        );
    extra.push(`<p>${lastParagraph}</p>`);
    return html.replace(paragraph, paragraph + extra.join(""));
}
