import { beforeAll, describe, expect, test, vi } from "vitest";
import { LocalizationManager } from "../../l10n/localizationManager";
import { getGameButtonWordsForPage } from "./gameButtonWords";

const wordsIn = (next: string, playAgain: string) => ({
    "Game.Next": { message: next },
    "Game.PlayAgain": { message: playAgain },
});

beforeAll(() => {
    // As in the player, whose translations do not include the English words.
    LocalizationManager.setUp({
        es: wordsIn("es next", "es play again"),
        fr: wordsIn("fr next", "fr play again"),
    });
});

function makePage(lang?: string): HTMLElement {
    const page = document.createElement("div");
    if (lang) {
        page.innerHTML = `<div class="bloom-editable" lang="en">hidden</div>
            <div class="bloom-editable bloom-visibility-code-on" lang="${lang}">shown</div>`;
    }
    return page;
}

describe("getGameButtonWordsForPage", () => {
    test.each([
        ["the page's language, before the browser's", "es", "en-US", "es next"],
        ["the page's language without its region", "es-MX", "en-US", "es next"],
        [
            "the browser's, when nothing is translated",
            "xkk",
            "fr-FR",
            "fr next",
        ],
        [
            "the browser's, on a page with no text",
            undefined,
            "fr-FR",
            "fr next",
        ],
        [
            "English on an English page, whatever the browser's",
            "en",
            "fr-FR",
            "Next",
        ],
        ["English, when neither is translated", "xkk", "km", "Next"],
    ])("%s", (_, pageLanguage, browserLanguage, next) => {
        vi.spyOn(navigator, "language", "get").mockReturnValue(browserLanguage);
        expect(getGameButtonWordsForPage(makePage(pageLanguage)).next).toBe(
            next,
        );
    });
});
