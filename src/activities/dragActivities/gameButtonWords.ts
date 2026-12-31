import { LocalizationManager } from "../../l10n/localizationManager";
import { getLanguageOfTextIn } from "../../shared/gamePageDirection";
import { DrawerWords } from "../../shared/drawerView";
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
        leave: LocalizationManager.getTranslation(
            "Game.Leave",
            languages,
            "Leave this game",
        ),
    };
}

// What a screen reader says for the arrows of a drawer, in the browser's language like the rest of what it says.
export function getDrawerWords(): DrawerWords {
    const languages = [LocalizationManager.getBloomUiLanguage()];
    return {
        back: LocalizationManager.getTranslation(
            "Game.DrawerBack",
            languages,
            "Back",
        ),
        forward: LocalizationManager.getTranslation(
            "Game.DrawerForward",
            languages,
            "Show more",
        ),
    };
}
