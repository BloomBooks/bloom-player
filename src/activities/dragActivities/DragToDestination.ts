import { ActivityContext } from "../ActivityContext";
import { IActivityObject, IActivityRequirements } from "../activityManager";
import {
    playInitialElements,
    prepareActivity,
    setReportScore,
    undoPrepareActivity,
} from "../../shared/dragActivityRuntime";
import {
    prepareGamePageForScore,
    setGameButtonWords,
    setGoToPage,
} from "../../shared/gamePagePlay";
import { setGameScoreWords } from "../../shared/gameScoreDisplay";
import { setDrawerWords, showDrawersAtRest } from "../../shared/drawerView";
import { markDirectionOfGamePage } from "../../shared/gamePageDirection";
import { getDrawerWords, getGameButtonWordsForPage } from "./gameButtonWords";
import { doesPageShuffleOptions } from "../../shared/optionShuffling";
import {
    GameScriptHost,
    startGameScript,
    stopGameScript,
} from "../../shared/gameScript";
import { canLoadDynamically, loadDynamically } from "../loadDynamically";
import { getCurrentPlayer } from "../../currentPlayer";
import { LocalizationManager } from "../../l10n/localizationManager";

const gameScriptHost: GameScriptHost = {
    getLanguage: () => getCurrentPlayer()?.getLanguage(),
    importScript: (url) =>
        canLoadDynamically()
            ? loadDynamically(url)
            : Promise.reject(
                  new Error(
                      "This browser is too old to load a script as a module.",
                  ),
              ),
    // What is wrong with the page or its script is for the author, who sees it in Bloom's Play tab;
    // here it goes to the console, and the reader is told only that there is no game to play.
    getRefusalWords: () =>
        Promise.resolve(
            LocalizationManager.getTranslation(
                "Game.CannotBePlayed",
                [LocalizationManager.getBloomUiLanguage()],
                "The game on this page cannot be played.",
            ),
        ),
    // The design does not yet say which page of a book is its contents page.
    goToContentsPage: () =>
        console.warn("bloom-player does not know which page is the contents."),
};

// This class is basically an adapter that implements IActivityObject so that activities that
// are created by Bloom's DragActivityTool (the 2024 Bloom Games) can connect to the
// dragActivityRuntime.ts functions that actually do the work of the activity (and are shared with
// Bloom desktop's Play mode).)

// Note that you won't find any code using this directly. Instead,
// it gets used by the ActivityManager as the default export of this module.
class DragToDestinationActivity implements IActivityObject {
    private activityContext: ActivityContext;
    // When a page that has this activity becomes the selected one, the bloom-player calls this.
    // We need to connect any listeners, start animation, etc. Here,
    // we are using a javascript class to make sure that we get a fresh start,
    // which is important because the user could be either
    // coming back to this page, or going to another instance of this activity
    // in a subsequent page.
    public constructor(public pageElement: HTMLElement) {}

    public showingPage(activityContext: ActivityContext) {
        this.activityContext = activityContext;
        this.prepareToDisplayActivityEachTime(activityContext);
    }

    public doInitialSoundAndAnimation(activityContext: ActivityContext) {
        // As noted by the name of this method, we want to do the sound here not the video.
        // Any video on the page has already been played by the time this is called by the
        // Video.HandlePageVisible method.  In fact, this is triggered by the final video
        // ending event handler.
        playInitialElements(activityContext.pageElement, false);
    }

    // Do just those things that we only want to do once per read of the book.
    // In the current implementation of activityManager, this is operating on a copy of the page html,
    // NOT the real DOM the user will eventually interact with.
    public initializePageHtml(activityContext: ActivityContext) {
        prepareGamePageForScore(activityContext.pageElement, document);
        // Play shuffles the options when the page shows. Until then the reader, who may see the page
        // slide in, must not see them in the author's order.
        if (doesPageShuffleOptions(activityContext.pageElement)) {
            activityContext.pageElement.classList.add("game-shuffles-options");
        }
    }

    public prepareForLanguage(activityContext: ActivityContext) {
        markDirectionOfGamePage(activityContext.pageElement);
        setDrawerWords(getDrawerWords);
        // Each language has its own size and place for a text.
        showDrawersAtRest(activityContext.pageElement);
    }

    // The context removes event listeners each time the page is shown, so we have to put them back.
    private prepareToDisplayActivityEachTime(activityContext: ActivityContext) {
        this.activityContext = activityContext;
        // This class is added one layer outside the page body. This is an element that is a wrapper
        // for our scoped styles...the furthest out element we can put classes on and have them work
        // properly with scoped styles. It's a good place to put classes that affect the state of everything
        // in the page. This class indicates in Bloom Desktop that the page is in play mode.
        // In Bloom Player, it always is. This helps make a common stylesheet work consistently.
        // Bloom Player may also add drag-activity-correct or drag-activity-wrong to this element,
        // after checking an answer, or drag-activity-solution when showing the answer.
        activityContext.pageElement.parentElement?.classList.add(
            "drag-activity-play",
        );
        setReportScore(
            this.activityContext.reportScore.bind(this.activityContext),
        );
        // The Next button of a finished game page goes to the page its settings name, or else to
        // the next page.
        setGoToPage((pageId) => {
            if (pageId) {
                activityContext.navigateToPage(pageId);
            } else {
                activityContext.navigateToNextPage();
            }
        });
        setGameButtonWords(getGameButtonWordsForPage);
        setGameScoreWords(() => ({
            language: navigator.language,
            sentence: LocalizationManager.getTranslation(
                "Game.Score",
                [LocalizationManager.getBloomUiLanguage()],
                "Score: {0} of {1}",
            ),
        }));
        prepareActivity(activityContext.pageElement, (next) => {
            // Move to the next or previous page. None of our current bloom game activities use this, but it's available
            // if we create an activity with built-in next/previous page buttons.
            if (next) {
                activityContext.navigateToNextPage();
            } else {
                activityContext.navigateToPreviousPage();
            }
        });
        startGameScript(activityContext.pageElement, gameScriptHost);
    }

    // When our page is not the selected one, the bloom-player calls this.
    // It will also tell our context to stop, which will disconnect the listeners we registered with it
    public stop() {
        if (this.activityContext) {
            stopGameScript(this.activityContext.pageElement);
            undoPrepareActivity(this.activityContext.pageElement);
            // The reader may still see the page, which must look the same as it slides away.
            markDirectionOfGamePage(this.activityContext.pageElement);
            showDrawersAtRest(this.activityContext.pageElement);
            this.activityContext.pageElement.parentElement?.classList.remove(
                "drag-activity-play",
                "drag-activity-start", // I don't think Bloom Player will ever add this, but just in case.
                "drag-activity-correct",
                "drag-activity-wrong",
                "drag-activity-solution",
            );
        }
    }
}

export function activityRequirements(): IActivityRequirements {
    return {
        dragging: true, // this activity is all about dragging things around, we don't want dragging to change pages
        clicking: true, // not sure we need this, but can we actually support dragging without supporting clicking?
        typing: false,
        soundManagement: true, // many sounds played only after specific events.
    };
}
export default {
    default: DragToDestinationActivity,
    activityRequirements,
};
