import { LocalizationManager } from "../../l10n/localizationManager";
import { getLanguageOfTextIn } from "../../shared/gamePageDirection";
import { GameButtonWords } from "../../shared/gamePagePlay";

// The words of Next and Play again on the page. The language of the page's text comes first, because
// these buttons are part of the game and the player may not know the language of the browser. The
// browser's language comes next, because Bloom Player is translated into few of the languages that books
// are in.
export function getGameButtonWordsForPage(page: HTMLElement): GameButtonWords {
    const languageOfPage = getLanguageOfTextIn(page) ?? "";
    const withoutRegion = LocalizationManager.removeRegionCode(languageOfPage);
    const languages = [languageOfPage, withoutRegion];
    // The translations do not include English, so with the browser's language in the list, an English
    // page would get that. Without it, the page gets the English words below.
    if (withoutRegion !== "en") {
        languages.push(LocalizationManager.getBloomUiLanguage());
    }
    return {
        next: LocalizationManager.getTranslation(
            "Game.Next",
            languages,
            "Next",
        ),
        playAgain: LocalizationManager.getTranslation(
            "Game.PlayAgain",
            languages,
            "Play again",
        ),
    };
}
