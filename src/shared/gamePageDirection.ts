// Which way a game page reads: from left to right, or from right to left. This is shared with Bloom.
//
// It comes from the text that the page shows. bloom-player puts the pages of a right-to-left book in a
// container whose direction is right to left, but nothing around a page in the Play tab of Bloom's
// editor has a direction. So a page that took its direction from around it would play differently in
// the two.

// The first goes on a page that reads from right to left. The second goes on a choice of a Multiple
// Choice page whose own text does, or whose page does when the choice has no text. The rules that go by
// them, for the places of Try Again and Show Answer and the side of a choice's radio button or checkbox,
// are in bloom-player-content.less, and Bloom's Games.less needs the same ones. Play adds the classes
// (prepareActivity) and takes them away, so they are not saved in a book.
export const kRightToLeftPageClass = "game-page-rtl";
export const kRightToLeftChoiceClass = "game-choice-rtl";

export type Direction = "ltr" | "rtl";

// The direction of the element itself. A page that has not been put in a document yet has no computed
// styles, and there the dir attribute, which Bloom puts on every right-to-left text box, says it.
export function getDirectionOf(elt: Element): Direction {
    const direction =
        elt.ownerDocument.defaultView?.getComputedStyle(elt).direction ||
        elt.closest("[dir]")?.getAttribute("dir");
    return direction === "rtl" ? "rtl" : "ltr";
}

// The direction of the text that shows in the element: that of the book's first language when it shows,
// or else of the first text. Undefined when no text shows.
export function getDirectionOfTextIn(elt: Element): Direction | undefined {
    const text = getMainTextIn(elt);
    return text ? getDirectionOf(text) : undefined;
}

// The language tag of that same text. Undefined when no text shows.
export const getLanguageOfTextIn = (elt: Element): string | undefined =>
    getMainTextIn(elt)?.getAttribute("lang") || undefined;

function getMainTextIn(elt: Element): Element | null {
    const shown = ".bloom-editable.bloom-visibility-code-on";
    return (
        elt.querySelector(`${shown}.bloom-content1`) ?? elt.querySelector(shown)
    );
}

export const getDirectionOfPage = (page: Element): Direction =>
    getDirectionOfTextIn(page) ?? getDirectionOf(page);

// These two go by the marks that markDirectionOfGamePage made.
export const isPageRightToLeft = (eltOfPage: Element): boolean =>
    !!eltOfPage.closest(`.${kRightToLeftPageClass}`);
export const isChoiceRightToLeft = (choice: Element): boolean =>
    choice.classList.contains(kRightToLeftChoiceClass);

// Marks the page and its choices for the stylesheets.
export function markDirectionOfGamePage(page: Element) {
    const pageDirection = getDirectionOfPage(page);
    setClass(page, kRightToLeftPageClass, pageDirection === "rtl");
    page.querySelectorAll(".game-choice").forEach((choice) =>
        setClass(
            choice,
            kRightToLeftChoiceClass,
            (getDirectionOfTextIn(choice) ?? pageDirection) === "rtl",
        ),
    );
}

export function removeDirectionMarks(page: Element) {
    page.classList.remove(kRightToLeftPageClass);
    page.querySelectorAll(`.${kRightToLeftChoiceClass}`).forEach((choice) =>
        choice.classList.remove(kRightToLeftChoiceClass),
    );
}

const setClass = (elt: Element, className: string, wanted: boolean) =>
    wanted ? elt.classList.add(className) : elt.classList.remove(className);
