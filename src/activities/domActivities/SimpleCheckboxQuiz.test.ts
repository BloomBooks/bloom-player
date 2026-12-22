import { afterEach, beforeEach, describe, expect, it, test, vi } from "vitest";
import { ActivityContext } from "../ActivityContext";
import { playCorrectOrWrongSound } from "../../shared";
import { createDiv } from "../../test/testHelper";
import SimpleCheckboxQuizModule from "./SimpleCheckboxQuiz";

vi.mock("../../shared", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../shared")>()),
    playCorrectOrWrongSound: vi.fn(),
}));

const SimpleCheckboxQuiz = SimpleCheckboxQuizModule.default;

// A quiz page whose first choice is the correct answer and whose second is wrong.
function makeQuizPage(): HTMLElement {
    return createDiv({
        classAttr: "bloom-page simple-comprehension-quiz",
        content: ["correct-answer", ""]
            .map(
                (extraClass) => `
        <div class="checkbox-and-textbox-choice ${extraClass}">
            <input type="checkbox" class="styled-check-box" />
            <div class="bloom-editable bloom-visibility-code-on">An answer</div>
        </div>`,
            )
            .join(""),
        parent: document.body,
    });
}

// Shows the quiz page as ActivityManager does: a fresh quiz object and
// ActivityContext for each showing, with the previous context stopped.
function showQuizPage(page: HTMLElement): ActivityContext {
    const context = new ActivityContext(0, page, "comprehension");
    new SimpleCheckboxQuiz(page).showingPage(context);
    return context;
}

function clickChoice(page: HTMLElement, choiceIndex: number) {
    (
        page.getElementsByClassName("checkbox-and-textbox-choice")[
            choiceIndex
        ] as HTMLElement
    ).click();
}

test("each answer goes in the direction of its text, where its checkbox goes at the start", () => {
    const page = makeQuizPage();
    page.querySelector(".bloom-editable")!.setAttribute("dir", "rtl");
    const context = new ActivityContext(0, page, "comprehension");
    new SimpleCheckboxQuiz(page).prepareForLanguage(context);
    const directions = () =>
        Array.from(page.querySelectorAll(".checkbox-and-textbox-choice")).map(
            (choice) => choice.getAttribute("dir"),
        );
    expect(directions()).toEqual(["rtl", "ltr"]);

    // The player shows the book in another language.
    page.querySelector(".bloom-editable")!.removeAttribute("dir");
    showQuizPage(page);
    expect(directions()).toEqual(["ltr", "ltr"]);
    document.body.innerHTML = "";
});

describe("SimpleCheckboxQuiz", () => {
    beforeEach(() => {
        vi.mocked(playCorrectOrWrongSound).mockClear();
    });
    afterEach(() => {
        document.body.innerHTML = "";
    });

    it.each([
        ["a wrong answer", 1, false],
        ["the correct answer", 0, true],
    ])(
        "plays the sound once when %s is clicked on a page shown again (BL-17217)",
        (_label, choiceIndex, expectCorrect) => {
            const page = makeQuizPage();
            showQuizPage(page).stop();
            showQuizPage(page).stop();
            showQuizPage(page);

            clickChoice(page, choiceIndex);

            expect(playCorrectOrWrongSound).toHaveBeenCalledTimes(1);
            expect(playCorrectOrWrongSound).toHaveBeenCalledWith(
                page,
                expectCorrect,
            );
        },
    );

    it("does not respond to a click after its page stopped (BL-17217)", () => {
        const page = makeQuizPage();
        showQuizPage(page).stop();

        clickChoice(page, 1);

        expect(playCorrectOrWrongSound).not.toHaveBeenCalled();
    });
});
