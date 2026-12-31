// Loading the script of a game page that names one (data-game-script), starting the play that
// scriptedGamePlay.ts runs with it, and stopping it so that nothing of it is left on the page.
// bloom-player and the Play tab of Bloom's editor both call startGameScript after prepareActivity, and
// stopGameScript before undoPrepareActivity; what differs between the two is in GameScriptHost.
//
// A script is code from the book, and it runs with the rights of the player's own code.

import { classSetter } from "./dragActivityRuntime";
import { stopPlayingGamePage } from "./gamePagePlay";
import { stopDragHint } from "./dragHint";
import { kGameScriptAttribute } from "./gamesOfBook";
import {
    blockPagePlay,
    GameScriptModule,
    makeScriptedPagePlay,
    ReasonToRefuse,
    recordDomState,
    ScriptedPagePlay,
    urlOfBookFile,
} from "./scriptedGamePlay";

// What bloom-player and Bloom's editor each do in their own way for a scripted page. The words of the
// Next and Play again buttons, and what going to a page does, they give as for every game page
// (setGameButtonWords and setGoToPage in gamePagePlay.ts).
export type GameScriptHost = {
    // Imports the ES module at this url. The editor adds a fresh query to the url, so that it plays a
    // script as it was last edited.
    importScript: (url: string) => Promise<GameScriptModule>;
    // The words of the message that says why the page is not played, in the interface language.
    getRefusalWords: (reason: ReasonToRefuse) => Promise<string>;
    // Turns to the book's contents page.
    goToContentsPage: () => void;
    // The language that the reader chose, if that is known (ScriptedPageOptions).
    getLanguage?: () => string | undefined;
};

// The page whose script is loading or playing, and how its play stands.
type ScriptedGame = {
    page: HTMLElement;
    host: GameScriptHost;
    // Lets the player reach the page again; set while the script loads and while the page is refused.
    unblockPagePlay?: () => void;
    // Puts the page back as it was just before the first task. Undefined until the script has loaded.
    restoreAuthoredState?: () => void;
    // Undefined until the script has loaded, and when the page is refused.
    play?: ScriptedPagePlay;
    // The message that says why the page is not played, if it is not.
    refusal?: HTMLElement;
    // The copy of the page for saving, made once per play (withScriptedGameChangesUndone).
    copyForSave?: Node;
};
let scriptedGame: ScriptedGame | undefined;

// How long the script may take to load before the page is refused, since a page that is waiting for
// one takes no taps, and may keep the player.
const kLoadingLimitMs = 15000;

// Imports the page's game script from the book's folder and starts it. Does nothing on a page that
// names no script. Call it once prepareActivity has set up the page.
//
// The import is asynchronous, so the script starts only if this play of the page has not been stopped
// when it arrives. The page's state at that moment is recorded first: everything that the script then
// does to the page is undone when play ends, and kept out of every save
// (withScriptedGameChangesUndone). A page that cannot be played, because its script does not load or
// fails, or because the page lacks what the script declares it needs, shows why. It does not keep the
// player, whatever its settings.
export function startGameScript(page: HTMLElement, host: GameScriptHost): void {
    const scriptName = page.getAttribute(kGameScriptAttribute);
    if (!scriptName) {
        return;
    }
    // prepareActivity has already set up the page's ordinary game, which must not answer the player
    // while the script loads.
    const game: ScriptedGame = {
        page,
        host,
        unblockPagePlay: blockPagePlay(page),
    };
    scriptedGame = game;
    // It starts again with the script's play, once the page has been recorded without it.
    stopDragHint();
    const loadingTimer = window.setTimeout(() => {
        if (scriptedGame === game) {
            refuseBecauseOfError(
                game,
                new Error(`${scriptName} took too long to load.`),
            );
        }
    }, kLoadingLimitMs);
    host.importScript(urlOfBookFile(page, encodeURIComponent(scriptName)))
        .then((module) => {
            window.clearTimeout(loadingTimer);
            if (scriptedGame === game && !game.refusal) {
                playScript(game, module);
            }
        })
        .catch((error) => {
            window.clearTimeout(loadingTimer);
            if (scriptedGame === game) {
                refuseBecauseOfError(game, error);
            }
        });
}

function playScript(game: ScriptedGame, module: GameScriptModule): void {
    game.restoreAuthoredState = recordDomState(game.page);
    const playOrReason = makeScriptedPagePlay(
        game.page,
        module,
        module.declareWhatGameNeeds(),
        game.restoreAuthoredState,
        {
            goToContentsPage: game.host.goToContentsPage,
            getLanguage: game.host.getLanguage,
            scriptFailed: (error) => refuseBecauseOfError(game, error),
        },
    );
    if (!(playOrReason instanceof ScriptedPagePlay)) {
        refuse(game, playOrReason);
        return;
    }
    game.unblockPagePlay?.();
    game.unblockPagePlay = undefined;
    game.play = playOrReason;
    playOrReason.start();
}

function refuseBecauseOfError(game: ScriptedGame, error: unknown): void {
    refuse(game, {
        id: "EditTab.Toolbox.DragActivity.RefuseScriptFailed",
        english: "The game on this page cannot be played: {0}",
        detail: error instanceof Error ? error.message : String(error),
    });
}

// Stops any play of the page, keeps the player's taps from what is left of its game, and shows the
// message that says why. The message is play markup (bloom-ui), and goes when play ends.
function refuse(game: ScriptedGame, reason: ReasonToRefuse): void {
    if (game.refusal) {
        return;
    }
    const { page } = game;
    const english = reason.english.replace("{0}", () => reason.detail ?? "");
    console.error(
        `The game script of page ${page.id} was not played: ${english}`,
    );
    stopPlay(game);
    game.unblockPagePlay = game.unblockPagePlay ?? blockPagePlay(page);
    // The page must not keep a player who cannot finish it.
    stopPlayingGamePage(page);
    const message = page.ownerDocument.createElement("div");
    message.classList.add("bloom-ui", "game-script-refusal");
    message.style.cssText =
        "position:absolute;left:5%;right:5%;top:40%;z-index:100000;padding:12px;" +
        "background:white;color:#d65649;border:2px solid #d65649;font:16px sans-serif";
    message.textContent = english;
    void game.host
        .getRefusalWords(reason)
        .then((words) => (message.textContent = words));
    page.appendChild(message);
    game.refusal = message;
}

// Stops the script and takes away what play put on the page and around it.
function stopPlay(game: ScriptedGame): void {
    if (game.play) {
        game.play.stop();
        game.play = undefined;
    } else {
        game.restoreAuthoredState?.();
    }
    for (const className of [
        "drag-activity-correct",
        "drag-activity-wrong",
        "drag-activity-solution",
    ]) {
        classSetter(game.page, className, false);
    }
}

// Stops the game script playing on the page, or still loading for it, if there is one, and undoes what
// it did to the page. Call it before undoPrepareActivity.
export function stopGameScript(page: HTMLElement): void {
    const game = scriptedGame;
    if (game?.page !== page) {
        return;
    }
    scriptedGame = undefined;
    game.unblockPagePlay?.();
    game.refusal?.remove();
    stopPlay(game);
}

// Runs `action` (which makes the copy of the page that Bloom's editor saves) with the live page as it
// was before the game script playing on it changed anything, then puts the script's changes back. All of
// this is synchronous, so nothing draws or runs in between, and the script's own references to the
// page's elements stay good. On a page with no script running, this just runs `action`.
//
// This happens once per play: every later call gets a copy of that first result. The author cannot
// change the page during play, so the result stays right, and it must not be made again, because
// undoing and redoing the script's changes takes the page's contents out of the document and puts
// them back. Bloom asks for the copy after every change to the page (pageSnapshot.ts), and undoing
// and redoing are themselves changes, so making it each time never stops; and a button that leaves
// the document between the mouse going down and coming up gets no click.
export function withScriptedGameChangesUndone<T extends Node>(
    livePage: HTMLElement,
    action: () => T,
): T {
    const game = scriptedGame;
    if (game?.page !== livePage || !game.restoreAuthoredState) {
        return action();
    }
    if (!game.copyForSave) {
        const restorePlayState = recordDomState(livePage);
        game.restoreAuthoredState();
        try {
            game.copyForSave = action();
        } finally {
            restorePlayState();
        }
    }
    return game.copyForSave.cloneNode(true) as T;
}
