// This is the code that is shared between the Play tab of the bloom games
// (also known as drag activities) and bloom-player.  The code originates in
// the bloom-player repo and is shared by the bloom-player package.
// It wants to live in the dragActivity folder because it is specific to drag activities.
// However, it also wants to live in the same place relative to narration.ts both in
// bloom player and bloom desktop. For now that's a stronger requirement.
// For now, in Bloom desktop, this file is only used in the Play tab of drag activities,
// so both live there. In Bloom player, both live in the root src directory.
// In the long run, the answer is probably a folder, or even an npm package, for all
// the stuff that the two programs share...or maybe we can make bloom player publish
// these files along with the output bundle and have bloom desktop use them from there.
// For now, though, it's much easier to just edit them and have them built automatically
// than to have this code in another repo.

import {
    preventFlick,
    preventFlicksOnPage,
    stopPreventingFlicksOnPage,
} from "./flickPrevention";
import { ActivityManager } from "../activities/activityManager";
import {
    cancelVideoFirstFramePriming,
    hideVideoAutoplayBlockedHint,
    hideVideoError,
    kAudioSentence,
    playAllAudio,
    playAllVideo,
    startRecordingHighlightingFixesFor,
    stopRecordingHighlightingFixes,
    removeNarrationHighlights,
    showVideoFirstFrameWhenReady,
    stopPlayAllVideoPlayback,
    undoHighlightingFixes,
    urlPrefix,
} from "./narration";
import {
    getSettingsOfPlayingPage,
    isPlayingPageFinished,
    kGamePageHidesCheckClass,
    recordRightAnswer,
    recordShowAnswer,
    recordWrongAnswer,
    startPlayingGamePage,
    stopPlayingGamePage,
} from "./gamePagePlay";
import { setCheckButtonEnabled } from "./checkButton";
import { kSoundEffectAttribute } from "./nextButtonAnimation";
import {
    getShownPlaceOf,
    getThingsInDrawersInOrder,
    isInDrawer,
    isOverItsDrawer,
    isPieceOutOfDrawer,
    forgetUsedItems,
    letGoOfPiece,
    markItemUsed,
    revealInDrawer,
    scrollDrawersToStart,
    shuffleDrawers,
    startDrawers,
    stopDrawers,
    takeOutOfDrawer,
} from "./gameDrawerPlay";
import {
    getDirectionOf,
    isPageRightToLeft,
    markDirectionOfGamePage,
    removeDirectionMarks,
} from "./gamePageDirection";
import { readGamePageSettings } from "./gamePageSettings";
import { kGameScriptAttribute } from "./gamesOfBook";
import { getDrawerOf, getDrawerOptions } from "./gameDrawer";
import {
    holdGameButtons,
    holdGameButtonsAfterNext,
    releaseGameButtons,
} from "./doubleTap";
import { placeGameButtons } from "./gameButtonsPlace";
import { kPressedAttribute, listenForPresses } from "./pressFeedback";
import { startGettingAttention, stopGettingAttention } from "./getAttention";
import { isResultShowing } from "./resultScreen";
import { decideTapOnPiece } from "./tapOnPiece";
import {
    doesPageShuffleOptions,
    drawPlacesForOptions,
    shuffleEvenly,
} from "./optionShuffling";
import {
    clearSelection,
    getChoices,
    isAnyChoiceSelected,
    isMultipleChoicePage,
    isSelectionCorrect,
    markTappedChoice,
    prepareMultipleChoice,
    selectRightAnswers,
    undoPrepareMultipleChoice,
} from "./multipleChoiceRuntime";

// Probably not the most logical place to define this constant, but this file needs it,
// and if we define it here we don't have to share another file with bloom editor.
export const kLegacyCanvasElementSelector =
    ".bloom-textOverPicture, .bloom-canvas-element";
// The page's targets, each with where it was when play began, which is where pieces snap to.
let targetPositions: {
    target: HTMLElement;
    // The ids of the only pieces that the target takes, or undefined when it takes any.
    accepts: string[] | undefined;
    holdsSeveral: boolean;
    x: number;
    y: number;
    width: number;
    height: number;
}[] = [];
let originalPositions = new Map<HTMLElement, { x: number; y: number }>();
let currentPage: HTMLElement | undefined;
// Action to invoke if the user clicks a change page button.
// Our latest templates don't have their own change page buttons, just encourage the user
// to leave room for the player to add them.
let currentChangePageAction: (next: boolean) => void | undefined;
// Where each draggable was when play began, keyed by its draggable id and its place among the
// page's draggables with that id (keyOfEachDraggable), rather than by the element itself. That key
// is what lets us put a COPY of the page back to its starting state as well as the page we
// prepared -- see restorePositions. Several pieces can share an id, such as beans that all belong
// in one bowl.
// The choices of a Multiple Choice page are here too, since play may shuffle them.
let positionsToRestore = new Map<string, { x: string; y: string }>();
// Where each piece and choice starts in this play of the page: where the author put it, unless the
// page shuffles its options. Same keys.
let startPositions = new Map<string, { x: string; y: string }>();
// The numbers that this play of the page draws its order of options from.
let randomForPlay: () => number = Math.random;
// On a page that has shuffled its choices, or has some in a drawer, the choices in the order of their places.
let choicesInPlaceOrder: HTMLElement[] = [];
// The pieces that savePositions recorded, and the start of each piece that code added to the page
// later (prepareDraggables). An added piece is left out of the keys, so that one added among pieces
// of the same id does not change their keys.
let piecesWithSavedPositions = new WeakSet<HTMLElement>();
let piecesAddedDuringPlay = new Map<HTMLElement, { x: string; y: string }>();

// Calls back with each draggable of the page and its key: its draggable id, and how many draggables
// with that id come before it in the page.
function forEachDraggableWithKey(
    page: HTMLElement,
    callback: (draggable: HTMLElement, key: string) => void,
) {
    const countOfId = new Map<string, number>();
    page.querySelectorAll<HTMLElement>("[data-draggable-id]").forEach((elt) => {
        if (piecesAddedDuringPlay.has(elt)) return;
        const id = elt.getAttribute("data-draggable-id")!;
        const count = countOfId.get(id) ?? 0;
        countOfId.set(id, count + 1);
        callback(elt, `${id}#${count}`);
    });
}

// Calls back with each draggable and each choice of the page and its key. The key of a choice names its
// page, since choices, unlike draggables, have no id of their own.
function forEachOptionWithKey(
    page: HTMLElement,
    callback: (option: HTMLElement, key: string) => void,
) {
    forEachDraggableWithKey(page, callback);
    getChoices(page).forEach((choice, i) =>
        callback(choice, `${page.id} choice ${i}`),
    );
}

// Save the current positions of all draggables and choices (when entering Play tab, so we can restore them when leaving).
const savePositions = (page: HTMLElement) => {
    positionsToRestore = new Map();
    piecesWithSavedPositions = new WeakSet<HTMLElement>();
    piecesAddedDuringPlay = new Map<HTMLElement, { x: string; y: string }>();
    forEachOptionWithKey(page, (elt, key) => {
        piecesWithSavedPositions.add(elt);
        positionsToRestore.set(key, {
            x: elt.style.left,
            y: elt.style.top,
        });
    });
    startPositions = positionsToRestore;
};
// On a page whose settings ask for that, puts its options (which are where the author put them) in a new
// random order, where they then start. Those in a drawer trade places with others in that drawer.
const shuffleOptionsIfAsked = (page: HTMLElement) => {
    choicesInPlaceOrder = [];
    const isMultipleChoice = isMultipleChoicePage(page);
    if (!doesPageShuffleOptions(page)) {
        if (isMultipleChoice && getThingsInDrawersInOrder().length > 0) {
            choicesInPlaceOrder = getChoices(page)
                .filter((choice) => !isInDrawer(choice))
                .concat(getThingsInDrawersInOrder().filter(isChoice));
        }
        return;
    }
    const options = (
        isMultipleChoice
            ? getChoices(page)
            : Array.from(
                  page.querySelectorAll<HTMLElement>("[data-draggable-id]"),
              )
    ).filter(
        (option) =>
            !option.classList.contains("bloom-unused-in-lang") &&
            !isInDrawer(option),
    );
    shuffleDrawers(
        (thing) =>
            isMultipleChoice
                ? isChoice(thing)
                : thing.hasAttribute("data-draggable-id"),
        (things) => shuffleEvenly(things, randomForPlay),
    );
    const placed = drawPlacesForOptions(options, randomForPlay);
    placed.forEach(({ option, place }) => {
        option.style.left = place.x;
        option.style.top = place.y;
    });
    if (isMultipleChoice) {
        choicesInPlaceOrder = placed
            .map(({ option }) => option)
            .concat(getThingsInDrawersInOrder().filter(isChoice));
    }
    recordStartPositions(page);
};

const isChoice = (elt: HTMLElement) => elt.classList.contains("game-choice");

const recordStartPositions = (page: HTMLElement) => {
    startPositions = new Map();
    forEachOptionWithKey(page, (elt, key) =>
        startPositions.set(key, { x: elt.style.left, y: elt.style.top }),
    );
};

// Puts the options of a page that shuffles them in another order, for a fresh start (Play again, or a
// Try Again that does not keep the player's work).
const shuffleOptionsAgain = (page: HTMLElement) => {
    if (!doesPageShuffleOptions(page)) return;
    restorePositions(page, positionsToRestore);
    shuffleOptionsIfAsked(page);
    page.querySelectorAll<HTMLElement>("[data-draggable-id]").forEach((elt) =>
        originalPositions.set(elt, { x: elt.offsetLeft, y: elt.offsetTop }),
    );
};

// Put every piece where it started in this play or, given positionsToRestore, every piece and choice
// where the author put it (when leaving the Play tab, or leaving this page altogether
// after being in that tab or when clicking the retry button during play).
// Walk the page's draggables once and ask what we recorded for each, rather than searching the page
// once per recorded id: one pass instead of one per draggable, and no selector built out of an id.
// (That last is worth little on its own -- getTarget and others still interpolate the same ids, so
// an id needing escaping would break the activity well before it got here -- but there is no reason
// to add another.)
const restorePositions = (page: HTMLElement, positions = startPositions) => {
    forEachOptionWithKey(page, (elt, key) => {
        restorePosition(elt, positions.get(key));
    });
    piecesAddedDuringPlay.forEach((saved, elt) => {
        if (page.contains(elt)) restorePosition(elt, saved);
    });
};

const restorePosition = (
    elt: HTMLElement,
    saved: { x: string; y: string } | undefined,
) => {
    if (!saved) return;
    elt.style.left = saved.x;
    elt.style.top = saved.y;
    elt.classList.remove("bloom-draggedToTarget");
    piecesLaidOut.delete(elt);
};

// This method may be specific to BloomDesktop.
export function adjustDraggablesForLanguage(page: HTMLElement) {
    if (page.getAttribute("data-activity") !== "drag-letter-to-target") {
        return;
    }
    const draggables = Array.from(
        page.querySelectorAll<HTMLElement>("[data-draggable-id]"),
    );
    draggables.shift(); // The first one is always visible.
    draggables.forEach((draggable: HTMLElement) => {
        const shouldBeVisible = !!(
            draggable.getElementsByClassName(
                "bloom-visibility-code-on",
            )[0] as HTMLElement
        )?.innerText.trim();
        draggable.classList.toggle("bloom-unused-in-lang", !shouldBeVisible);
        const target = getTarget(draggable);

        if (target) {
            target.classList.toggle("bloom-unused-in-lang", !shouldBeVisible);
        }
    });
}
export function IsRunningOnBloomDesktop(bloomPage: Element): boolean {
    // REVIEW: is there a better way to detect this?
    return bloomPage.closest("#page-scaling-container") !== null;
    // not reliable: in BE, document might be the toolbox doc.
    //return document.body.querySelector("div#page-scaling-container") !== null;
}

// Function to call to get everything ready for playing the game.
// Things that get done here should usually be undone in undoPrepareActivity.
export function prepareActivity(
    page: HTMLElement,
    // Possibly obsolete: an action to take when the user clicks a change page button.
    // Current plan is to just let BP add its own change page buttons.
    changePageAction: (next: boolean) => void,
    // Gives the numbers from which a page that shuffles its options draws their order, so that a test
    // can fix it.
    random: () => number = Math.random,
) {
    currentPage = page;
    adjustDraggablesForLanguage(page);
    currentChangePageAction = changePageAction;
    doShowAnswersInTargets(
        page.getAttribute("data-show-answers-in-targets") === "true" ||
            page.getAttribute("data-show-target-as-shadow") === "true",
        page,
    );
    // not sure we need this in BP, but definitely for when Bloom desktop goes to another tab.
    savePositions(page);
    // Before the options are shuffled, which makes room for the choices' radio buttons.
    markDirectionOfGamePage(page);
    // Puts the things in the page's drawers where they stand now, which the page may not have right.
    startDrawers(page, {
        isItem: (thing) =>
            thing.hasAttribute("data-draggable-id") ||
            isChoice(thing) ||
            page.hasAttribute(kGameScriptAttribute),
        playSoundOf: playAnySoundOf,
        tapPiece,
    });
    recordStartPositions(page);
    randomForPlay = random;
    shuffleOptionsIfAsked(page);
    startGettingAttention(page);
    placeGameButtons(page, true);
    holdGameButtonsAfterNext(page);
    listenForPresses(page.ownerDocument);
    // So that undoPrepareActivity can undo what playing the page's audio does to its text.
    startRecordingHighlightingFixesFor(page);

    // Set up event listeners for any change page buttons.
    const changePageButtons = Array.from(
        page.getElementsByClassName(
            "bloom-change-page-button",
        ) as HTMLCollectionOf<HTMLElement>,
    );
    changePageButtons.forEach((b) =>
        b.addEventListener("click", changePageButtonClicked),
    );

    // Hide image titles, which might give too much away, or distract.
    Array.from(document.getElementsByClassName("bloom-canvas")).forEach(
        (container) => {
            (container as HTMLElement).title = "";
        },
    );
    Array.from(document.getElementsByClassName("bloom-imageContainer")).forEach(
        (container) => {
            (container as HTMLElement).title = "";
        },
    );

    // By default, a shadow of any image can be dragged (e.g., to a paint program).
    // We want only dragging that is part of the game to be possible.
    Array.from(page.getElementsByTagName("img")).forEach((img: HTMLElement) => {
        img.setAttribute("draggable", "false");
    });

    preventFlicksOnPage(page);
    kTapsWhileSelected.forEach((type) =>
        page.addEventListener(type, handleTapWhileSelected, true),
    );
    originalPositions = new Map<HTMLElement, { x: number; y: number }>();
    const { draggables, targets } = prepareDraggables(page);

    const videos = Array.from(page.getElementsByTagName("video"));
    videos.forEach((video) => {
        if (
            video
                .closest(kLegacyCanvasElementSelector)
                ?.hasAttribute("data-draggable-id")
        ) {
            // don't want to show controls on these, because they are typically too small,
            // and the play time is short enough that just click-to-play is fine
            video.classList.add("bloom-ui-no-controls");
            // non-draggable video click detectors are handled separately, see handleVideoClick in video.ts,
            // and in BloomDesktop handleVideoClick in bloomVideo.ts.
            video.addEventListener("pointerdown", playVideo);
            // Ensure the first frame is visible. The transparent poster (set globally by
            // bloom-player at book load) hides the video until playback begins. Non-draggable
            // videos get a play+pause first-frame trick in video.ts HandlePageVisible, but
            // draggable videos are skipped there, so they depend entirely on this call.
            showVideoFirstFrameWhenReady(video);
        }
    });

    // Add event listeners to (other) text items that should play audio when clicked.
    const dontPlayWhenClicked = draggables.concat(targets);
    const otherTextItems = Array.from(
        page.getElementsByClassName(
            "bloom-visibility-code-on",
        ) as HTMLCollectionOf<HTMLElement>,
    ).filter((e) => {
        var top = e.closest(kLegacyCanvasElementSelector) as HTMLElement;
        if (!top) {
            // don't think this can happen with current game templates,
            // but if there's some other text on the page, may as well play when clicked
            // if it can.
            return true;
        }
        // draggables play as well as doing more complex things when clicked.
        // targets don't need to play.
        return dontPlayWhenClicked.indexOf(top) < 0;
    });
    otherTextItems.forEach((e) => {
        e.addEventListener("pointerdown", playAudioOfTarget);
    });

    // Add event listeners to check, try again, and show correct buttons.
    const checkButtons = Array.from(
        page.getElementsByClassName(
            "check-button",
        ) as HTMLCollectionOf<HTMLElement>,
    );
    const tryAgainButtons = Array.from(
        page.getElementsByClassName(
            "try-again-button",
        ) as HTMLCollectionOf<HTMLElement>,
    );
    const showCorrectButtons = Array.from(
        page.getElementsByClassName(
            "show-correct-button",
        ) as HTMLCollectionOf<HTMLElement>,
    );

    checkButtons.forEach((elt: HTMLElement) => {
        elt.addEventListener("click", performCheck);
    });
    tryAgainButtons.forEach((elt: HTMLElement) => {
        elt.addEventListener("click", performTryAgain);
    });
    showCorrectButtons.forEach((elt: HTMLElement) => {
        elt.addEventListener("click", showCorrect);
    });

    const soundItems = Array.from(
        page.querySelectorAll<HTMLElement>("[data-sound]"),
    );
    soundItems.forEach((elt: HTMLElement) => {
        elt.addEventListener("click", playSoundOf);
    });

    prepareOrderSentenceActivity(page);

    const isJudgedAtOnce = isEachAnswerJudgedAtOnce(page);
    prepareMultipleChoice(
        page,
        updateCheckButton,
        isJudgedAtOnce ? answerByTap : undefined,
    );
    if (isJudgedAtOnce) classSetter(page, kGamePageHidesCheckClass, true);

    // Start preloading correct/wrong sounds now so they are buffered by the time the user answers.
    preloadSoundsForActivity(page);

    // Count the page's tries and know when it is finished, as its settings ask.
    startPlayingGamePage(page, () => putPageBackAsAtStart(page));
    updateCheckButtonForFreshStart(page);

    // Slider:     // for drag-word-chooser-slider
    //     setupWordChooserSlider(page);
    //     setSlideablesVisibility(page, false);
    // // We may not want to immediately play the first word, because we may want to play some
    // // other stuff first. So we call this (before playInitialElements, so the word is given
    // // the bloom-activeTextBox class) but tell it not to play.
    // // The element with bloom-activeTextBox is put into the list of things that playInitialElements
    // // will play, after everything else that should happen initially.

    //     showARandomWord(page, false);
    //     setupSliderImageEvents(page);
}

// Records where the page's targets are, as the places that pieces snap to, and where each piece
// starts, and lets each piece be dragged. prepareActivity calls it, and code that adds pieces or
// targets to a page being played (a game's script) calls it again for them: a piece that it has
// already seen keeps the start it had, so that a piece dropped nowhere still goes back there.
// Returns the page's pieces and targets.
export function prepareDraggables(page: HTMLElement): {
    draggables: HTMLElement[];
    targets: HTMLElement[];
} {
    const draggables = Array.from(
        page.querySelectorAll<HTMLElement>("[data-draggable-id]"),
    );
    const targets: HTMLElement[] = [];
    const addTarget = (target: HTMLElement) => {
        if (targets.indexOf(target) < 0) targets.push(target);
    };
    draggables.forEach((elt: HTMLElement) => {
        getTargetsOfId(elt).forEach(addTarget);
        // if it has data-draggable-id, it should be draggable, just not needed
        // for the right answer.
        if (!originalPositions.has(elt)) {
            originalPositions.set(elt, {
                x: elt.offsetLeft,
                y: elt.offsetTop,
            });
        }
        if (
            !piecesWithSavedPositions.has(elt) &&
            !piecesAddedDuringPlay.has(elt)
        ) {
            piecesAddedDuringPlay.set(elt, {
                x: elt.style.left,
                y: elt.style.top,
            });
        }
        // Allow pointermove events even on touch devices.  See BL-14502.
        elt.style.touchAction = "none";
        // Adding the same listener again does nothing.
        elt.addEventListener("pointerdown", startDrag, { capture: true });
        elt.addEventListener("touchmove", preventFlick, { passive: false });
    });
    // A target that names the pieces it accepts, or that holds several pieces, may be the target
    // of none of them.
    page.querySelectorAll<HTMLElement>(
        `[${kTargetAcceptsAttribute}], [${kTargetHoldsAttribute}]`,
    ).forEach(addTarget);
    targetPositions = targets.map((target) => ({
        target,
        accepts: target.getAttribute(kTargetAcceptsAttribute)?.split(/\s+/),
        holdsSeveral: doesTargetHoldSeveral(target),
        x: target.offsetLeft,
        y: target.offsetTop,
        width: target.offsetWidth,
        height: target.offsetHeight,
    }));
    return { draggables, targets };
}

// The marks that a game page can put on its targets and pieces (design §2.7 item 3). A page with
// none of them plays as drag pages always have.
// On a target: it holds several pieces, up to the given number or "any", each in a place of its own.
export const kTargetHoldsAttribute = "data-target-holds";
// On a target that holds several pieces: the answer is how many pieces of its own (those whose
// data-draggable-id is its data-target-of) it holds, not where they are.
export const kTargetCountAttribute = "data-target-count";
// On a target: the ids of the only pieces that may be dropped on it, separated by spaces.
export const kTargetAcceptsAttribute = "data-target-accepts";
// On a piece: dropped where no target takes it, it stays where it was let go.
export const kDropAnywhereAttribute = "data-drop-anywhere";

const doesTargetHoldSeveral = (target: HTMLElement) =>
    target.hasAttribute(kTargetHoldsAttribute);

// A target that holds several pieces lays them out as a paragraph lays out words: from its top left
// corner, left to right (or from its top right corner, right to left, on a page that reads that way),
// each piece at its own size, and on to a new row, below the tallest piece of the row before, when the
// next piece is wider than the room left in its row. A piece wider than the
// target has a row of its own and is centred on the target across, and a piece taller than the
// target, in the first row, is centred on it up and down, so that its middle stays on the target. The
// rows go on below the target when it has no more room: a target never refuses a piece for want of
// room, and the pieces that overflow it still count as on it (findPiecesOn). A piece that would go
// past the edge of the page stops at that edge, over the pieces there, so that the player can still
// see it and drag it.
type Place = { x: number; y: number };
function layOutPiecesIn(target: HTMLElement, pieces: HTMLElement[]): Place[] {
    const left = target.offsetLeft;
    const top = target.offsetTop;
    const width = target.offsetWidth;
    const height = target.offsetHeight;
    // The page, or whatever the pieces are positioned in.
    const area =
        (target.offsetParent as HTMLElement | null) ??
        (target.closest(".bloom-page") as HTMLElement | null);
    const areaWidth = area?.offsetWidth ?? 0;
    const areaHeight = area?.offsetHeight ?? 0;
    const keepOnArea = (value: number, size: number, areaSize: number) =>
        areaSize > 0 ? Math.max(0, Math.min(value, areaSize - size)) : value;
    const isRightToLeft = isPageRightToLeft(target);
    // Worked out from left to right; each place is turned round below when the page reads the other way.
    let x = left;
    let y = top;
    let rowHeight = 0;
    return pieces.map((piece) => {
        // A piece whose size cannot be found takes the whole target.
        const pieceWidth = getWidthOf(piece) || width || 1;
        const pieceHeight = getHeightOf(piece) || height || 1;
        if (x > left && x + pieceWidth > left + width + 0.5) {
            x = left;
            y += rowHeight;
            rowHeight = 0;
        }
        const place = {
            x: pieceWidth > width ? left + (width - pieceWidth) / 2 : x,
            y:
                y === top && pieceHeight > height
                    ? top + (height - pieceHeight) / 2
                    : y,
        };
        x += pieceWidth;
        rowHeight = Math.max(rowHeight, place.y + pieceHeight - y);
        if (isRightToLeft) {
            place.x = left + width - (place.x - left) - pieceWidth;
        }
        return {
            x: keepOnArea(place.x, pieceWidth, areaWidth),
            y: keepOnArea(place.y, pieceHeight, areaHeight),
        };
    });
}

// Where a target that holds several pieces last put each piece (putPiecesIn), and its turn in that
// target's layout. A piece that is still there is on that target, though it overflowed it. A drag
// or a reset deletes the entry, and any other move makes it stop counting.
const piecesLaidOut = new WeakMap<
    HTMLElement,
    { target: HTMLElement; turn: number } & Place
>();

// Puts each piece in its place in the target, in turn.
function putPiecesIn(
    target: HTMLElement,
    layout: { piece: HTMLElement; place: Place }[],
) {
    layout.forEach(({ piece, place }, turn) => {
        piece.style.left = place.x + "px";
        piece.style.top = place.y + "px";
        piecesLaidOut.set(piece, { target, turn, ...place });
    });
}

// Where a target laid the piece out, while it is still there; otherwise undefined.
const getLaidOut = (piece: HTMLElement) => {
    const laidOut = piecesLaidOut.get(piece);
    return laidOut &&
        Math.abs(laidOut.x - piece.offsetLeft) < 0.6 &&
        Math.abs(laidOut.y - piece.offsetTop) < 0.6
        ? laidOut
        : undefined;
};
const getTargetThatLaidOut = (piece: HTMLElement) => getLaidOut(piece)?.target;

// The whole number that the attribute holds, or undefined when it holds none.
function readNumberAttribute(
    elt: HTMLElement,
    name: string,
): number | undefined {
    const value = parseInt(elt.getAttribute(name) ?? "", 10);
    return isNaN(value) ? undefined : value;
}

// A piece made invisible by the check answer response has offsetWidth and offsetHeight of 0, so
// fall back to the size in its style attribute. See BL-14600.
function getWidthOf(elt: HTMLElement): number {
    return elt.offsetWidth || Number.parseInt(elt.style.width, 10) || 0;
}
function getHeightOf(elt: HTMLElement): number {
    return elt.offsetHeight || Number.parseInt(elt.style.height, 10) || 0;
}

// The pieces other than this one that are on the target, in the order of their places: first any
// that the target did not lay out, top to bottom and then as the page reads, then the rest in their turn
// in its layout, which a piece kept on the page (layOutPiecesIn) may show out of order.
const getOccupantsOf = (target: HTMLElement, piece: HTMLElement) => {
    const turnOf = (elt: HTMLElement) => getLaidOut(elt)?.turn ?? -1;
    const across = isPageRightToLeft(target) ? -1 : 1;
    return findPiecesOn(target)
        .filter((other) => other !== piece)
        .sort(
            (a, b) =>
                turnOf(a) - turnOf(b) ||
                a.offsetTop - b.offsetTop ||
                across * (a.offsetLeft - b.offsetLeft),
        );
};

// What a drop of the piece on a target that holds several pieces does: the target lays out its
// pieces again with the dropped piece last, so that the room that a piece dragged away left is filled.
// When the target already holds as many pieces as its number, the piece in its last place goes back
// to its start (stopDrag), as on an ordinary target that already holds a piece, and the dropped piece
// takes its turn. "any", or anything else that is not a number, holds every piece dropped on it.
type PlacementInTarget = {
    target: HTMLElement;
    // Where each piece of the target goes, the dropped piece last.
    layout: { piece: HTMLElement; place: Place }[];
    replaces: HTMLElement | undefined;
};
function getPlacementIn(
    target: HTMLElement,
    piece: HTMLElement,
): PlacementInTarget {
    const occupants = getOccupantsOf(target, piece);
    const holds = readNumberAttribute(target, kTargetHoldsAttribute);
    const replaces =
        holds !== undefined && occupants.length >= Math.max(1, holds)
            ? occupants.pop()
            : undefined;
    const pieces = [...occupants, piece];
    const places = layOutPiecesIn(target, pieces);
    return {
        target,
        layout: pieces.map((p, i) => ({ piece: p, place: places[i] })),
        replaces,
    };
}

const getPlaceOfDroppedPiece = (placement: PlacementInTarget) =>
    placement.layout[placement.layout.length - 1].place;

// A target that the page's language hides (adjustDraggablesForLanguage) has no size; its pieces are
// hidden too, and nothing is asked of them.
const isHidden = (elt: HTMLElement) =>
    elt.offsetWidth === 0 && elt.offsetHeight === 0;

// The pieces that a player has put on the target. A piece that a target that holds several pieces
// laid out is on that target alone, though it overflowed it onto another; any other piece is on the
// target that its middle is inside.
export function findPiecesOn(target: HTMLElement): HTMLElement[] {
    return getPiecesOfPageOf(target).filter((piece) => {
        // It may have scrolled to there, or its home may be there.
        if (isInDrawer(piece)) return false;
        const laidOutBy = getTargetThatLaidOut(piece);
        return laidOutBy
            ? laidOutBy === target
            : isMiddleOfPieceInside(piece, target);
    });
}

const getPiecesOfPageOf = (elt: HTMLElement) =>
    Array.from(
        (
            elt.closest(".bloom-page") as HTMLElement
        ).querySelectorAll<HTMLElement>("[data-draggable-id]"),
    );

function isMiddleOfPieceInside(piece: HTMLElement, target: HTMLElement) {
    return isPointInside(
        piece.offsetLeft + getWidthOf(piece) / 2,
        piece.offsetTop + getHeightOf(piece) / 2,
        {
            x: target.offsetLeft,
            y: target.offsetTop,
            width: target.offsetWidth,
            height: target.offsetHeight,
        },
    );
}

const isPointInside = (
    x: number,
    y: number,
    rect: { x: number; y: number; width: number; height: number },
) =>
    x >= rect.x &&
    x < rect.x + rect.width &&
    y >= rect.y &&
    y < rect.y + rect.height;

// The host (a game's script, through Bloom) may set a function that hears of each drop once it has
// settled: the piece, and the target that it snapped to or undefined. When the function returns
// false, the piece goes back where it was before it was dragged. Until a host sets one, every drop
// stands.
let reportPieceDropped: (
    piece: HTMLElement,
    target: HTMLElement | undefined,
) => boolean | void = () => {};

export function setReportPieceDropped(
    report: (
        piece: HTMLElement,
        target: HTMLElement | undefined,
    ) => boolean | void,
) {
    reportPieceDropped = report;
}

// Break any order-sentence element into words and
// randomize word order in sentence for reader to sort
const prepareOrderSentenceActivity = (page: HTMLElement) => {
    Array.from(
        page.getElementsByClassName(
            "drag-item-order-sentence",
        ) as HTMLCollectionOf<HTMLElement>,
    ).forEach((elt: HTMLElement) => {
        const contentElt = elt.getElementsByClassName(
            "bloom-content1 bloom-visibility-code-on",
        )[0] as HTMLElement;
        const content = contentElt?.textContent?.trim();
        if (!content) return;
        const words = content.split(" ");
        const shuffledWords = shuffle(words);
        const container = page.ownerDocument.createElement("div");
        container.classList.add("drag-item-random-sentence");
        container.setAttribute("data-answer", content);
        // The words go in the direction of the sentence, whatever the page is in.
        container.setAttribute("dir", getDirectionOf(contentElt));
        makeWordItems(page, shuffledWords, container, contentElt, true);
        container.style.left = elt.style.left;
        container.style.top = elt.style.top;
        container.style.width = elt.style.width;
        elt.parentElement?.insertBefore(container, elt);
    });
};

// Puts a page being played back as it was when play began, for Play again: no result screen,
// every piece where it started (or the options in another order, on a page that shuffles them), and an Order Words sentence shuffled again (Show Answer
// replaces its shuffled words with the answer).
const putPageBackAsAtStart = (page: HTMLElement) => {
    removeResultScreen(page);
    clearPlayersWork(page);
    scrollDrawersToStart();
    removeShuffledSentences(page);
    prepareOrderSentenceActivity(page);
    stopPlayAllVideoPlayback();
    stopVideosOfPage(page);
    // A video piece that the player tapped plays outside the queue that stopPlayAllVideoPlayback
    // rewinds (see playVideo), so it would still show where it stopped.
    page.querySelectorAll<HTMLVideoElement>(
        "[data-draggable-id] video",
    ).forEach((video) => {
        video.pause();
        video.currentTime = 0;
    });
};

// Takes away the Correct or Wrong screen, or the shown answer.
const removeResultScreen = (page: HTMLElement) => {
    classSetter(page, "drag-activity-correct", false);
    classSetter(page, "drag-activity-wrong", false);
    classSetter(page, "drag-activity-solution", false);
};

// Removes the shuffled words that prepareOrderSentenceActivity put in place of each Order Words
// sentence.
const removeShuffledSentences = (page: HTMLElement) => {
    Array.from(
        page.getElementsByClassName(
            "drag-item-random-sentence",
        ) as HTMLCollectionOf<HTMLElement>,
    ).forEach((elt: HTMLElement) => {
        elt.parentElement?.removeChild(elt);
    });
};

const playVideo = (e: MouseEvent) => {
    const video = e.currentTarget as HTMLVideoElement;
    // The user asked for real playback; a pending first-frame priming attempt
    // must not mute or pause it.
    cancelVideoFirstFramePriming(video);
    video.play();
};

// Cleans up whatever prepareActivity() did, especially when switching to another tab.
// May also be useful to do when switching pages in player. If not, we may want to move
// this out of this runtime file; but it's nice to keep it with prepareActivity.
// It also removes what playing the page left on it: the mark on an item being dragged, the
// narration's highlighting and the extra spans it split sentences into, and video error messages.
// Each of these is removed explicitly, rather than by putting back a snapshot of the page taken
// when play began: play may one day want to record things worth keeping (whether the reader got
// the answer first time, say), and a snapshot would wipe those out along with the play markup.
// So anything new that play adds to the page needs its own line here.
//
// Everything here happens to the page you pass, and only to it -- including putting the draggables
// back where play found them. That matters because the page you pass is not always the page we
// prepared: Bloom desktop hands us a detached COPY, because that is how a toolbox tool takes its
// markup off the copy of the page being saved, while the user goes on playing. Such a copy needs
// the same treatment -- a book should record where the author put the draggables, not where a
// tester dragged them -- and the live page must be left alone.
export function undoPrepareActivity(page: HTMLElement) {
    // Only when we are really ending the session, not cleaning a copy of a page still in play.
    if (page === currentPage) {
        stopPlayAllVideoPlayback();
    }

    undoPrepareMultipleChoice(page);
    letGoOfSelectedPiece(page);
    kTapsWhileSelected.forEach((type) =>
        page.removeEventListener(type, handleTapWhileSelected, true),
    );
    if (isEachAnswerJudgedAtOnce(page)) {
        classSetter(page, kGamePageHidesCheckClass, false);
    }
    stopPreventingFlicksOnPage(page);
    removeDirectionMarks(page);
    setCheckButtonEnabled(page, true);
    restorePositions(page, positionsToRestore);
    stopDrawers(page);
    stopGettingAttention(page);
    placeGameButtons(page, false);
    releaseGameButtons(page);
    page.querySelectorAll(`[${kPressedAttribute}]`).forEach((elt) =>
        elt.removeAttribute(kPressedAttribute),
    );
    undoHighlightingFixes(page);
    removeNarrationHighlights(page);
    // The Next and Play again buttons, and the classes that the page's settings put on it.
    stopPlayingGamePage(page);

    // In case we do more editing after leaving the Play tab, we don't want to restore the same positions again
    // if we leave the page completely. Only when the session is over, though: forgetting them
    // because someone cleaned a copy would leave the live page stuck wherever it was dragged.
    // The same goes for the record of what narration did to the page's sentences.
    if (page === currentPage) {
        positionsToRestore.clear();
        startPositions.clear();
        choicesInPlaceOrder = [];
        piecesAddedDuringPlay.clear();
        targetPositions = [];
        stopRecordingHighlightingFixes();
    }

    const changePageButtons = Array.from(
        page.getElementsByClassName(
            "bloom-change-page-button",
        ) as HTMLCollectionOf<HTMLElement>,
    );
    changePageButtons.forEach((b) =>
        b.removeEventListener("click", changePageButtonClicked),
    );

    Array.from(
        page.getElementsByClassName(
            "bloom-visibility-code-on",
        ) as HTMLCollectionOf<HTMLElement>,
    ).forEach((e) => {
        e.removeEventListener("pointerdown", playAudioOfTarget);
    });

    page.querySelectorAll<HTMLElement>("[data-draggable-id]").forEach((elt) => {
        elt.removeEventListener("pointerdown", startDrag, { capture: true });
        elt.removeEventListener("touchmove", preventFlick);
        elt.style.removeProperty("touch-action");
        // bloom-ui-dragging is there if this is a copy taken in the middle of a drag.
        // restorePositions only takes bloom-draggedToTarget off draggables it recorded.
        elt.classList.remove("bloom-ui-dragging", "bloom-draggedToTarget");
    });

    Array.from(page.getElementsByTagName("img")).forEach((img: HTMLElement) => {
        img.removeAttribute("draggable");
    });

    const videos = Array.from(page.getElementsByTagName("video"));
    videos.forEach((video) => {
        video.removeEventListener("pointerdown", playVideo);
        video.classList.remove("bloom-ui-no-controls");
        hideVideoError(video);
        hideVideoAutoplayBlockedHint(video);
    });
    const checkButtons = Array.from(
        page.getElementsByClassName(
            "check-button",
        ) as HTMLCollectionOf<HTMLElement>,
    );
    const tryAgainButtons = Array.from(
        page.getElementsByClassName(
            "try-again-button",
        ) as HTMLCollectionOf<HTMLElement>,
    );
    const showCorrectButtons = Array.from(
        page.getElementsByClassName(
            "show-correct-button",
        ) as HTMLCollectionOf<HTMLElement>,
    );

    checkButtons.forEach((elt: HTMLElement) => {
        elt.removeEventListener("click", performCheck);
    });
    showCorrectButtons.forEach((elt: HTMLElement) => {
        elt.removeEventListener("click", showCorrect);
    });
    tryAgainButtons.forEach((elt: HTMLElement) => {
        elt.removeEventListener("click", performTryAgain);
    });

    // In Bloom Player, this will have been done by other play code, since data-sound is not
    // specific to games. But we're adding a listener for the same function, so it doesn't matter.
    // In Bloom desktop, we need this to make clicking data-sound elements work in Play mode.
    const soundItems = Array.from(
        page.querySelectorAll<HTMLElement>("[data-sound]"),
    );
    soundItems.forEach((elt: HTMLElement) => {
        elt.removeEventListener("click", playSoundOf);
    });

    removeShuffledSentences(page);

    cleanupActivitySounds(page);

    const inPlayer = page.closest(".swiper-slide") !== null;
    doShowAnswersInTargets(!inPlayer, page);
    //Slider: setSlideablesVisibility(page, true);
    // Array.from(page.getElementsByTagName("img")).forEach((img: HTMLElement) => {
    //     img.removeEventListener("click", clickSliderImage);
    // });
}

// Plays whatever the item plays when it is tapped: its recording, and the sound that it has.
const playAnySoundOf = (item: HTMLElement) => {
    playAudioOf(item);
    const soundFile = item.getAttribute("data-sound");
    if (soundFile) playSound(item, soundFile);
};

export const playSoundOf = (e: MouseEvent) => {
    const elt = e.currentTarget as HTMLElement;
    const soundFile = elt.getAttribute("data-sound");
    if (soundFile) {
        playSound(elt, soundFile);
    }
    // Not needed in Play tab, but in Bloom Player, the click would otherwise cause
    // a toggle between full screen and showing toolbars.
    e.preventDefault();
    e.stopPropagation();
};

const playAudioOfTarget = (e: PointerEvent) => {
    const target = e.currentTarget as HTMLElement;
    playAudioOf(target);
};

const playAudioOf = (element: HTMLElement) => {
    const playables = getAudioSentencesOfVisibleEditables(element);
    playAllAudio(playables, element.closest(".bloom-page") as HTMLElement);
};

export function getAudioSentencesOfVisibleEditables(
    element: HTMLElement,
): HTMLElement[] {
    const possibleElements = getVisibleEditables(element);
    return getAudioSentences(possibleElements);
}

function makeWordItems(
    page: HTMLElement,
    words: string[],
    container: HTMLElement,
    // Something that has the right user-defined style class to apply to the words.
    // May be a bloom-content1 child of the original sentence, or a word item
    // previously created by this function.
    contentElt: HTMLElement,
    // Should the reader be able to drag the words? Not when we're using this
    // to show the correct answer.
    makeDraggable: boolean,
) {
    const userStyle =
        Array.from(contentElt?.classList)?.find((c) => c.endsWith("-style")) ??
        "Normal-style";
    // We need to set the lang attribute on the words to get the right default font.  See BL-14885.
    const lang = contentElt?.getAttribute("lang");
    words.forEach((word) => {
        const wordItem = page.ownerDocument.createElement("div");
        wordItem.classList.add("drag-item-order-word");
        wordItem.textContent = word;
        container.appendChild(wordItem);
        wordItem.classList.add(userStyle);
        if (lang) {
            wordItem.setAttribute("lang", lang);
        }
        if (makeDraggable) {
            wordItem.addEventListener("pointerdown", startDragWordInSentence);
        }
    });
}

function changePageButtonClicked(e: MouseEvent) {
    const next = (e.currentTarget as HTMLElement).classList.contains(
        "bloom-next-page",
    );
    currentChangePageAction?.(next);
}

// The same text boxes, with those of shuffled choices in the order in which the player sees the choices.
function readChoicesInPlaceOrder(editables: HTMLElement[]): HTMLElement[] {
    const placeOf = (elt: HTMLElement) =>
        choicesInPlaceOrder.findIndex((choice) => choice.contains(elt));
    const inChoices = editables
        .filter((elt) => placeOf(elt) >= 0)
        .sort((a, b) => placeOf(a) - placeOf(b));
    let next = 0;
    return editables.map((elt) =>
        placeOf(elt) >= 0 ? inChoices[next++] : elt,
    );
}

export function playInitialElements(page: HTMLElement, playVideos: boolean) {
    // The play of the script starts the page's recordings and videos (scriptedGamePlay.ts).
    if (page.hasAttribute(kGameScriptAttribute)) return;
    const initialFilter = (e) => {
        const ce = e.closest(kLegacyCanvasElementSelector) as HTMLElement;
        if (!ce) {
            // not a canvas element at all. Maybe not possible in a drag-activity, but just in case
            return false;
        }
        if (ce.classList.contains("draggable-text")) {
            return false; // draggable items are played only when clicked
        }
        if (ce.hasAttribute("data-draggable-id")) {
            return false; // another indication of a draggable item; in fact, the one above might be obsolete
        }
        if (ce.classList.contains("drag-item-order-sentence")) {
            return false; // This would give away the answer
        }
        if (ce.classList.contains("bloom-wordChoice")) {
            return false; // Only one of these should be played, after any instructions
        }
        // This might be redundant since they are not visible, but just in case
        if (
            ce.classList.contains("drag-item-correct") ||
            ce.classList.contains("drag-item-wrong")
        ) {
            return false; // These are only played after they become visible
        }
        return true;
    };
    const audioElements = readChoicesInPlaceOrder(
        getVisibleEditables(page).filter(initialFilter),
    );

    //Slider: // This is used in drag-word-chooser-slider to mark the text item the user is currently
    // // finding a matching image for. In that activity, it should be played last (after
    // // the instructions.)
    // const activeTextBox = page.getElementsByClassName(
    //     "bloom-activeTextBox"
    // )[0] as HTMLElement;
    // if (activeTextBox) {
    //     audioElements.push(activeTextBox);
    // }
    const playables = getAudioSentences(audioElements);
    if (playVideos) {
        const videoElements = Array.from(
            page.getElementsByTagName("video"),
        ).filter(initialFilter);
        playAllVideo(videoElements, () => playAllAudio(playables, page));
    } else {
        playAllAudio(playables, page);
    }
}

// Allows a client (currently BloomPlayer) to insert a function that will be called
// when the user checks the correctness of a page. It should be called every time
// they check, though currently only the first time on each page counts.
let reportScore: (possible: number, actual: number) => void = (
    possible,
    actual,
) => {};

export function setReportScore(
    reportScoreFunction: (possible: number, actual: number) => void,
) {
    reportScore = reportScoreFunction;
}

// The host sets a function that stops the videos that it is playing on the page, such as the video
// answers of a Multiple Choice page. It is called when the reader presses a button of the game, so
// that those videos do not play over what the button shows. Until it is set, they play on.
let stopVideosOfPage: (page: HTMLElement) => void = () => {};

export function setStopVideosOfPage(stop: (page: HTMLElement) => void) {
    stopVideosOfPage = stop;
}

// Stops the videos that the host is playing on the page, for the play of a scripted page.
export function stopVideosOfHost(page: HTMLElement) {
    stopVideosOfPage(page);
}

// Reports a score to the host, for the play of a page that performCheck does not judge.
export function reportScoreToHost(possible: number, actual: number) {
    reportScore(possible, actual);
}

function getAudioSentences(editables: HTMLElement[]) {
    // Could be done more cleanly with flatMap or flat(), but they need Chrome 69, newer than the
    // oldest browser we support ("browserslist" in package.json; see "Browser support" in AGENTS.md).
    const result: HTMLElement[] = [];
    editables.forEach((e) => {
        if (e.classList.contains(kAudioSentence)) {
            result.push(e);
        }
        result.push(
            ...(Array.from(
                e.getElementsByClassName(kAudioSentence),
            ) as HTMLElement[]),
        );
    });
    return result;
}

function getVisibleEditables(container: HTMLElement) {
    // We want to play any audio we have from divs the user can see.
    // This is a crude test, but currently we always use display:none to hide unwanted languages.
    const result = Array.from(
        container.getElementsByClassName("bloom-editable"),
    ).filter(
        (e) => window.getComputedStyle(e).display !== "none",
    ) as HTMLElement[];
    if (
        container.classList.contains("bloom-editable") &&
        window.getComputedStyle(container).display !== "none"
    ) {
        result.push(container);
    }
    return result;
}

export function shuffle<T>(
    array: T[],
    areItemsTheSame?: (a: T, b: T) => boolean,
): T[] {
    // something Copilot came up with.  Otherwise known as the Fisher–Yates Shuffle as discussed
    // at https://stackoverflow.com/questions/2450954/how-to-randomize-shuffle-a-javascript-array.
    // Getting the output to always be visibly different when input items can visually be the same (as for
    // letters in a word that are repeated) adds complications before and after the guts of the computation.
    // See BL-14446.

    // simplify code below by providing a default function
    if (!areItemsTheSame)
        areItemsTheSame = (a: T, b: T) => {
            return a === b;
        };
    let allItemsAreTheSame = true;
    for (let i = 1; i < array.length; ++i) {
        if (!areItemsTheSame(array[0], array[i])) {
            allItemsAreTheSame = false;
            break;
        }
    }
    if (allItemsAreTheSame) return array; // shuffling not needed, wouldn't work anyway

    const originalArray = array.slice();
    let bestChanges = 0;
    let bestResult = originalArray;
    let loopCount = 0;
    // Note that each time through the loop uses the output of the previous iteration
    // as its input.
    while (loopCount++ < 10) {
        // BEGIN Fisher-Yates shuffle
        let currentIndex = array.length,
            randomIndex;
        while (0 !== currentIndex) {
            randomIndex = Math.floor(Math.random() * currentIndex);
            currentIndex--;
            [array[currentIndex], array[randomIndex]] = [
                array[randomIndex],
                array[currentIndex],
            ];
        }
        // END Fisher-Yates shuffle

        // Check whether the shuffling has had an actual visible effect.
        // Save the array with the largest number of changes while the
        // loop is processing.
        let changes = 0;
        for (let i = 0; i < array.length; ++i) {
            if (!areItemsTheSame(array[i], originalArray[i])) ++changes;
        }
        if (changes === array.length) return array; // It can't get better on this simplistic measure.
        if (changes > bestChanges) {
            bestChanges = changes;
            bestResult = array.slice();
        }
    }
    // callers may depend on the array being modified in place.
    for (let i = 0; i < array.length; ++i) array[i] = bestResult[i];
    return array;
}

// This method can be passed to shuffle to test letters embedded in draggable HTML elements.
export function isTheTextInDraggablesTheSame(
    a: HTMLElement,
    b: HTMLElement,
): boolean {
    return a.innerText.trim() === b.innerText.trim();
}

// Put the page into the mode that shows the correct answers.
const showCorrect = (e: MouseEvent) => {
    if (!currentPage) {
        return; // huh?? but makes TS happy
    }
    stopVideosOfPage(currentPage);
    const videoElements = isMultipleChoicePage(currentPage)
        ? selectRightAnswers(currentPage)
        : putPiecesInTheirTargets(currentPage);
    if (isMultipleChoicePage(currentPage)) {
        const rightAnswer = getThingsInDrawersInOrder().find((thing) =>
            thing.classList.contains("game-choice-correct"),
        );
        if (rightAnswer) revealInDrawer(rightAnswer);
    }
    classSetter(currentPage, "drag-activity-wrong", false);
    classSetter(currentPage, "drag-activity-solution", true);
    recordShowAnswer(currentPage);
    // Play any videos that are part of a correct answer, in document order.
    if (videoElements.length > 0) {
        playAllVideo(videoElements, () => {});
    }
};

// Puts each piece that has a target into it, and each Order Words sentence in its right order, for
// Show Answer. Returns the videos of those pieces, in document order.
const putPiecesInTheirTargets = (page: HTMLElement): HTMLVideoElement[] => {
    restorePositions(page); // any distractors return to start positions.
    // The pieces that Show Answer puts into each target that holds several, laid out together below.
    const piecesPutInTarget = new Map<HTMLElement, HTMLElement[]>();
    page.querySelectorAll<HTMLElement>("[data-draggable-id]").forEach(
        (elt: HTMLElement) => {
            const target = getTarget(elt);
            if (!target) {
                return; // this one is not required to be in a right place
            }
            if (doesTargetHoldSeveral(target)) {
                // The target takes its pieces in document order, as many as its count asks, or
                // else as many as it holds; the rest stay where they started.
                const wanted =
                    readNumberAttribute(target, kTargetCountAttribute) ??
                    readNumberAttribute(target, kTargetHoldsAttribute);
                const pieces = piecesPutInTarget.get(target) ?? [];
                if (wanted !== undefined && pieces.length >= wanted) return;
                piecesPutInTarget.set(target, [...pieces, elt]);
                return;
            }
            // IF the element has not been moved to a target, elt is showing up here with
            // an offsetWidth of 0 and an offsetHeight of 0 because the element has been
            // made invisible by the check answer response, so getWidthOf and getHeightOf fall
            // back to the width and height from the style attribute.  See BL-14600
            const eltWidth = getWidthOf(elt);
            const eltHeight = getHeightOf(elt);
            const x = target.offsetLeft + (target.offsetWidth - eltWidth) / 2;
            const y = target.offsetTop + (target.offsetHeight - eltHeight) / 2;
            elt.style.left = x + "px";
            elt.style.top = y + "px";
        },
    );
    piecesPutInTarget.forEach((pieces, target) => {
        const places = layOutPiecesIn(target, pieces);
        putPiecesIn(
            target,
            pieces.map((piece, i) => ({ piece, place: places[i] })),
        );
    });
    Array.from(
        page.getElementsByClassName(
            "drag-item-random-sentence",
        ) as HTMLCollectionOf<HTMLElement>,
    ).forEach((container: HTMLElement) => {
        const correctAnswer =
            container.getAttribute("data-answer")?.split(" ") ?? [];
        const userStyleSource = container.children[0] as HTMLElement; // before we wipe them!
        container.innerHTML = "";
        makeWordItems(page, correctAnswer, container, userStyleSource, false);
    });
    const videoElements: HTMLVideoElement[] = [];
    page.querySelectorAll<HTMLElement>("[data-draggable-id]").forEach(
        (elt: HTMLElement) => {
            if (!getTarget(elt)) {
                return; // not a required draggable
            }
            videoElements.push(
                ...Array.from(elt.getElementsByTagName("video")),
            );
        },
    );
    return videoElements;
};

// where the mouse started the drag, relative to the top left of dragTarget
let dragStartX = 0;
let dragStartY = 0;
let dragTarget: HTMLElement;
let snapped = false;
// The target that the piece being dragged would snap to if let go now.
let snappedTarget: HTMLElement | undefined;
// Whether the piece has moved since the pointer went down on it; a tap is not a drop.
let pieceMoved = false;
// For the piece being dragged: its id, and where it would go in each target that holds several
// pieces. No other piece moves during a drag, so each placement is worked out once.
let dragTargetId = "";
let placementOfDragTargetIn = new Map<HTMLElement, PlacementInTarget>();
// The placement that the piece would take if let go now, when that is in a target that holds
// several pieces.
let snappedPlacement: PlacementInTarget | undefined;

// Bloom desktop has a function getScale, but we do NOT want to use that here
// because it is not available in Bloom Reader and we don't want to add a dependency.
// So we define our own.
const getScale = (page: HTMLElement) =>
    page.getBoundingClientRect().width / page.offsetWidth;

const startDrag = (e: PointerEvent) => {
    if (e.button !== 0) return; // only left button
    if (e.ctrlKey) return; // ignore ctrl+click
    e.preventDefault(); // e.g., don't do default drag of child image
    const target = e.currentTarget as HTMLElement;
    const page = target.closest(".bloom-page") as HTMLElement;
    if (
        isEachAnswerJudgedAtOnce(page) &&
        (isPlayingPageFinished(page) ||
            target.classList.contains("bloom-draggedToTarget"))
    ) {
        // The page is over, or the piece is in its right place, where it stays.
        playAudioOf(target);
        return;
    }
    dragTarget = target;
    const scale = getScale(page);
    // get the mouse cursor position at startup relative to the top left.
    const place = getShownPlaceOf(target);
    dragStartX = e.clientX / scale - place.x;
    dragStartY = e.clientY / scale - place.y;
    target.setPointerCapture(e.pointerId);
    target.addEventListener("pointerup", stopDrag);
    target.addEventListener("pointermove", elementDrag);
    playAudioOf(target);
    target.classList.add("bloom-ui-dragging");
    pieceMoved = false;
    dragTargetId = target.getAttribute("data-draggable-id") ?? "";
    placementOfDragTargetIn = new Map();
    snappedPlacement = undefined;
};

const elementDrag = (e: PointerEvent) => {
    const page = dragTarget.closest(".bloom-page") as HTMLElement;
    const scale = getScale(page);
    e.preventDefault();
    let x = e.clientX / scale - dragStartX;
    let y = e.clientY / scale - dragStartY;
    let deltaMin = Number.MAX_VALUE;
    if (!pieceMoved) takeOutOfDrawer(dragTarget);
    pieceMoved = true;
    dragTarget.classList.remove("bloom-draggedToTarget");
    snapped = false;
    snappedTarget = undefined;
    snappedPlacement = undefined;
    let placementBest: PlacementInTarget | undefined;
    let xBest = x;
    let yBest = y;
    let targetBest: HTMLElement | undefined;
    for (const slot of targetPositions) {
        // A target that names the pieces it accepts takes no other.
        if (slot.accepts && slot.accepts.indexOf(dragTargetId) < 0) continue;
        if (slot.holdsSeveral) {
            // A target that holds several pieces takes the piece whenever its middle is over the
            // target, after the pieces that it already holds.
            if (
                isPointInside(
                    x + dragTarget.offsetWidth / 2,
                    y + dragTarget.offsetHeight / 2,
                    slot,
                )
            ) {
                if (!placementOfDragTargetIn.has(slot.target)) {
                    placementOfDragTargetIn.set(
                        slot.target,
                        getPlacementIn(slot.target, dragTarget),
                    );
                }
                const placement = placementOfDragTargetIn.get(slot.target)!;
                const place = getPlaceOfDroppedPiece(placement);
                deltaMin = 0;
                xBest = place.x;
                yBest = place.y;
                targetBest = slot.target;
                placementBest = placement;
            }
            continue;
        }
        const offsetX = (slot.width - dragTarget.offsetWidth) / 2;
        const offsetY = (slot.height - dragTarget.offsetHeight) / 2;
        // if this target were centered in this slot, it would be at slot.x + offsetX, slot.y + offsetY
        const deltaX = slot.x + offsetX - x;
        const deltaY = slot.y + offsetY - y;
        const delta = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
        if (delta < deltaMin) {
            deltaMin = delta;
            xBest = slot.x + offsetX;
            yBest = slot.y + offsetY;
            targetBest = slot.target;
            placementBest = undefined;
        }
    }
    if (deltaMin < 50) {
        // review: how close do we want?
        x = xBest;
        y = yBest;
        snapped = true;
        snappedTarget = targetBest;
        snappedPlacement = placementBest;
    }
    dragTarget.style.top = y + "px";
    dragTarget.style.left = x + "px";
};

const putPieceBackAtItsStart = (piece: HTMLElement) => {
    const start = originalPositions.get(piece);
    restorePosition(piece, start && { x: start.x + "px", y: start.y + "px" });
};

const stopDrag = (e: PointerEvent) => {
    dragTarget.classList.remove("bloom-ui-dragging");
    dragTarget.removeEventListener("pointerup", stopDrag);
    dragTarget.removeEventListener("pointermove", elementDrag);
    // A tap, to hear a piece's recording for instance, leaves the piece where it is.
    if (!pieceMoved) {
        // One that the reader held until it came out of its drawer goes back.
        if (isPieceOutOfDrawer(dragTarget)) {
            putPieceBackAtItsStart(dragTarget);
            letGoOfPiece();
            // Pressed for long, but only pressed.
            if (canPieceBeTapped(dragTarget)) tapPiece(dragTarget);
        } else if (
            canPieceBeTapped(dragTarget) &&
            !isInDrawer(dragTarget) &&
            dragTarget.classList.contains("bloom-draggedToTarget")
        ) {
            // One that lies on a target goes back to its drawer.
            const page = dragTarget.closest(".bloom-page") as HTMLElement;
            putPieceBackAtItsStart(dragTarget);
            reportPieceDropped(dragTarget, undefined);
            updateCheckButton(page);
        }
        return;
    }

    settleDrop();
};

// The piece being dragged has been let go, or has come to the target that a tap sent it to: snapped, snappedTarget and
// snappedPlacement say where it is.
const settleDrop = () => {
    // If they let go at a place that isn't a snap position at all, put it back where it was,
    // unless it is a piece that stays where it is dropped.
    if (!snapped) {
        if (
            dragTarget.hasAttribute(kDropAnywhereAttribute) &&
            !isOverItsDrawer(dragTarget)
        ) {
            dragTarget.classList.remove("bloom-draggedToTarget");
        } else {
            putPieceBackAtItsStart(dragTarget);
        }
    } else {
        dragTarget.classList.add("bloom-draggedToTarget");
    }

    // Every piece other than the dragged one that the drop moves, as it was before, so that a drop
    // that the host refuses can put it back.
    const movedByDrop: {
        elt: HTMLElement;
        left: string;
        top: string;
        onTarget: boolean;
        laidOut: ReturnType<typeof piecesLaidOut.get>;
    }[] = [];
    const rememberBeforeDrop = (elt: HTMLElement) =>
        movedByDrop.push({
            elt,
            left: elt.style.left,
            top: elt.style.top,
            onTarget: elt.classList.contains("bloom-draggedToTarget"),
            laidOut: piecesLaidOut.get(elt),
        });
    if (snapped) {
        // A piece already in that place goes back to its start; in a target that holds several
        // pieces, only the piece that the placement names.
        // Enhance: animate?
        getPiecesOfPageOf(dragTarget).forEach((elt: HTMLElement) => {
            if (elt === dragTarget || !originalPositions.has(elt)) return;
            const isReplaced = snappedPlacement
                ? elt === snappedPlacement.replaces
                : rightPosition(elt, dragTarget);
            if (isReplaced) {
                rememberBeforeDrop(elt);
                putPieceBackAtItsStart(elt);
            }
        });
    }
    // A player's move ends the piece's old place in a target's layout, even where it lands on that
    // place; a target that holds several pieces gives it a new one below.
    piecesLaidOut.delete(dragTarget);
    // A target that holds several pieces lays its pieces out again, the dropped one last.
    if (snappedPlacement) {
        snappedPlacement.layout.forEach(({ piece }) => {
            if (piece !== dragTarget) rememberBeforeDrop(piece);
        });
        putPiecesIn(snappedPlacement.target, snappedPlacement.layout);
    }

    // Once the drop has settled, the host hears of it. When the host refuses the drop, or the drop is a wrong answer on a page
    // without Check, the piece goes back to its start, and a piece that it replaced or moved goes back where it was.
    const targetOfDrop = snapped ? snappedTarget : undefined;
    if (
        reportPieceDropped(dragTarget, targetOfDrop) === false ||
        (targetOfDrop && !answerByDrop(dragTarget, targetOfDrop))
    ) {
        putPieceBackAtItsStart(dragTarget);
        movedByDrop.forEach(({ elt, left, top, onTarget, laidOut }) => {
            elt.style.left = left;
            elt.style.top = top;
            elt.classList.toggle("bloom-draggedToTarget", onTarget);
            if (laidOut) piecesLaidOut.set(elt, laidOut);
        });
    }
    letGoOfPiece();
    updateCheckButton(dragTarget.closest(".bloom-page") as HTMLElement);
};

// Whether the piece can be used by tapping it: when it comes from a drawer whose author did not ask for dragging alone.
const canPieceBeTapped = (piece: HTMLElement): boolean => {
    const drawer = getDrawerOf(piece);
    return !!drawer && getDrawerOptions(drawer).use !== "drag";
};

// The piece that the reader has tapped and not yet sent to one of several targets.
let selectedPiece: HTMLElement | undefined;
// A piece is on its way to its target.
let isPieceFlying = false;

// The targets that could take the piece, with the room that they have for it.
const getTargetsForTap = (piece: HTMLElement) => {
    const id = piece.getAttribute("data-draggable-id") ?? "";
    return targetPositions
        .filter(
            ({ target, accepts }) =>
                !isHidden(target) && (!accepts || accepts.indexOf(id) >= 0),
        )
        .map(({ target, holdsSeveral }) => {
            const holds = holdsSeveral
                ? readNumberAttribute(target, kTargetHoldsAttribute)
                : 1;
            const held = holdsSeveral
                ? findPiecesOn(target)
                : getPiecesOfPageOf(piece).filter(
                      (other) =>
                          !isHidden(other) && rightPosition(other, target),
                  );
            return {
                target,
                targetOf: target.getAttribute("data-target-of"),
                isFree: holds === undefined || held.length < holds,
            };
        });
};

// The reader has tapped a piece in its drawer. It goes to a target as if it had been dropped there. When there are several to choose from, it waits
// for a tap on one of them.
const tapPiece = (piece: HTMLElement) => {
    const page = piece.closest<HTMLElement>(".bloom-page");
    if (
        !page ||
        page !== currentPage ||
        isPieceFlying ||
        isResultShowing(page) ||
        isPlayingPageFinished(page)
    ) {
        return;
    }
    const wasSelected = selectedPiece === piece;
    letGoOfSelectedPiece();
    if (wasSelected) return;
    const targets = getTargetsForTap(piece);
    const choice = decideTapOnPiece(targets);
    if (choice === undefined) return;
    if (choice !== "ask") {
        sendPieceTo(piece, targets[choice].target);
        return;
    }
    selectedPiece = piece;
    piece.classList.add(kSelectedPieceClass);
    piece.setAttribute("aria-pressed", "true");
    targets
        .filter(({ isFree }) => isFree)
        .forEach(({ target }) => {
            target.classList.add(kOfferedTargetClass);
            target.setAttribute("tabindex", "0");
            target.setAttribute("role", "button");
        });
};
const kSelectedPieceClass = "game-item-selected";
const kOfferedTargetClass = "game-target-offered";

const letGoOfSelectedPiece = (page = currentPage) => {
    selectedPiece = undefined;
    page?.querySelectorAll(`.${kSelectedPieceClass}`).forEach((piece) => {
        piece.classList.remove(kSelectedPieceClass);
        piece.removeAttribute("aria-pressed");
    });
    page?.querySelectorAll(`.${kOfferedTargetClass}`).forEach((target) => {
        target.classList.remove(kOfferedTargetClass);
        target.removeAttribute("role");
    });
};

// While a piece is selected, a tap on a target sends it there, and one anywhere else but on a piece lets go of it.
const handleTapWhileSelected = (e: Event) => {
    if (!selectedPiece) return;
    if (e.type === "keydown" && (e as KeyboardEvent).key === "Escape") {
        letGoOfSelectedPiece();
        return;
    }
    if (e.type === "keydown" && (e as KeyboardEvent).key !== "Enter") return;
    const elt = e.target as Element;
    const target = elt.closest<HTMLElement>(`.${kOfferedTargetClass}`);
    if (target) {
        const piece = selectedPiece;
        e.preventDefault();
        e.stopPropagation();
        letGoOfSelectedPiece();
        sendPieceTo(piece, target);
    } else if (!elt.closest("[data-draggable-id], .game-drawer-control")) {
        letGoOfSelectedPiece();
    }
};

const kTapsWhileSelected = ["click", "keydown"];
const kFlightMs = 280;

// Lets the piece fly from its drawer to the target, and there does what dropping it would do.
const sendPieceTo = (piece: HTMLElement, target: HTMLElement) => {
    const page = currentPage;
    const from = getShownPlaceOf(piece);
    takeOutOfDrawer(piece);
    const placement = doesTargetHoldSeveral(target)
        ? getPlacementIn(target, piece)
        : undefined;
    const to = placement
        ? getPlaceOfDroppedPiece(placement)
        : {
              x:
                  target.offsetLeft +
                  (target.offsetWidth - getWidthOf(piece)) / 2,
              y:
                  target.offsetTop +
                  (target.offsetHeight - getHeightOf(piece)) / 2,
          };
    piece.style.left = `${to.x}px`;
    piece.style.top = `${to.y}px`;
    const arrive = () => {
        isPieceFlying = false;
        // The reader may have left the page.
        if (page !== currentPage || !page?.contains(piece)) return;
        dragTarget = piece;
        pieceMoved = true;
        snapped = true;
        snappedTarget = target;
        snappedPlacement = placement;
        settleDrop();
    };
    const view = piece.ownerDocument.defaultView;
    const isStill = view?.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
    ).matches;
    if (isStill || !piece.animate) {
        arrive();
        return;
    }
    isPieceFlying = true;
    piece.animate(
        [
            {
                transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) ${piece.style.transform}`,
            },
            { transform: piece.style.transform || "none" },
        ],
        { duration: kFlightMs, easing: "ease-in-out" },
    );
    setTimeout(arrive, kFlightMs);
};

const getVisibleText = (elt: HTMLElement): string => {
    const visibleDivs = getVisibleEditables(elt);
    return Array.from(visibleDivs)
        .map((elt: HTMLElement) => elt.textContent)
        .join(" ");
};

const rightPosition = (draggableToCheck: HTMLElement, target: HTMLElement) => {
    // The home of a piece in a drawer can be where a target is. (A hidden piece is right, as below.)
    if (isInDrawer(draggableToCheck) && !isHidden(draggableToCheck)) {
        return false;
    }
    // A piece that a target that holds several pieces laid out belongs to that target alone, though
    // the page's edge put it where another target's piece would go.
    if (getTargetThatLaidOut(draggableToCheck)) return false;
    // Note: in some cases, some of the draggables and their targets are hidden (e.g.,
    // the word spelling game keeps letter draggables that are not needed for the
    // current word in case they are needed in another language.)
    // These automatically register as correct, because offsetLeft and offsetTop return zero
    // for display:none elements, so the position we get for the draggable and the target are
    // both (0,0). This is what we want, since the user can't be faulted for not dragging
    // invisible elements to the right place.
    const actualX = draggableToCheck.offsetLeft;
    const actualY = draggableToCheck.offsetTop;
    const correctX =
        target.offsetLeft +
        (target.offsetWidth - draggableToCheck.offsetWidth) / 2;
    const correctY =
        target.offsetTop +
        (target.offsetHeight - draggableToCheck.offsetHeight) / 2;
    return (
        // At least a half-pixel error can occur just from centering the draggable in the target.
        Math.abs(correctX - actualX) < 0.6 && Math.abs(correctY - actualY) < 0.6
    );
};

const isAnswerRight = (page: HTMLElement): boolean =>
    isMultipleChoicePage(page)
        ? isSelectionCorrect(page)
        : checkDraggables(page) && checkRandomSentences(page);

export const performCheck = (e: MouseEvent) => {
    const target = e.currentTarget as HTMLElement;
    // Some browsers let a click on the picture in a disabled button through.
    if ((target as HTMLButtonElement).disabled) return false;
    const page = target.closest(".bloom-page") as HTMLElement;
    const allCorrect = isAnswerRight(page);

    showCorrectOrWrongItems(page, allCorrect);
    if (allCorrect) {
        recordRightAnswer(page);
    } else {
        recordWrongAnswer(page);
    }
    // Enhance: plausibly we could count the targets and report the total
    // number and the number that contain the right draggable, but it's more
    // consistent with older games to just report success or failure.
    reportScore(1, allCorrect ? 1 : 0);

    return allCorrect;
};

// Whether the page has no Check button, so that each tap on a choice, or each piece dropped on a target, is an answer that
// is judged at once. A page whose settings cannot be read has Check, as everywhere. So has Order Words, where a word is right
// or wrong only beside the others. A script decides about its own page.
const isEachAnswerJudgedAtOnce = (page: HTMLElement): boolean => {
    if (
        page.hasAttribute(kGameScriptAttribute) ||
        page.getAttribute("data-activity") === "drag-sort-sentence" ||
        !(
            isMultipleChoicePage(page) ||
            page.querySelector("[data-draggable-id]")
        )
    ) {
        return false;
    }
    try {
        return !readGamePageSettings(page).showCheckButton;
    } catch {
        return false;
    }
};

// The reader tapped a choice on a page without Check: it says at once whether that one is right. The reader
// can go on after a wrong one. The page is finished when every right one is found, or its tries run out.
const answerByTap = (page: HTMLElement, choice: HTMLElement) => {
    if (isPlayingPageFinished(page)) return;
    const { isRight, isRepeated, areAllFound } = markTappedChoice(page, choice);
    // The reader goes on to look for the others.
    if (isRight && !areAllFound) markItemUsed(choice);
    showResultOfAnswer(page, isRight, isRight ? areAllFound : !isRepeated);
};

// The reader dropped a piece on a target. On a page without Check, that is an answer: a right piece stays, and a wrong one
// goes back, so that the reader can go on. The page is finished when all is right, or when its tries run out, and then
// the last piece stays where it was dropped. Returns whether the piece stays.
const answerByDrop = (piece: HTMLElement, target: HTMLElement): boolean => {
    const page = piece.closest(".bloom-page") as HTMLElement;
    if (!isEachAnswerJudgedAtOnce(page)) return true;
    const isRight = isPieceRightOn(piece, target);
    showResultOfAnswer(page, isRight, isRight ? isAnswerRight(page) : true);
    return isRight || isPlayingPageFinished(page);
};

// Whether a piece that was just dropped on the target belongs there. A text piece belongs where another with the same words
// does, and a target that counts its pieces takes no more than that number.
const isPieceRightOn = (piece: HTMLElement, target: HTMLElement): boolean => {
    const idOf = (elt: HTMLElement) => elt.getAttribute("data-draggable-id");
    const wantedId = target.getAttribute("data-target-of");
    if (idOf(piece) !== wantedId) {
        return (
            isTextItem(piece) &&
            getPiecesOfPageOf(piece).some(
                (other) =>
                    idOf(other) === wantedId &&
                    isTextItem(other) &&
                    getVisibleText(other) === getVisibleText(piece),
            )
        );
    }
    return (
        !target.hasAttribute(kTargetCountAttribute) ||
        findPiecesOn(target).filter((p) => idOf(p) === wantedId).length <=
            readNumberAttribute(target, kTargetCountAttribute)
    );
};

// On a page without Check, says whether an answer was right. When it counts, because it was wrong or was the last right one, it goes
// into the score and the tries, which can finish the page.
const showResultOfAnswer = (
    page: HTMLElement,
    isRight: boolean,
    counts: boolean,
) => {
    if (counts) {
        // The host keeps the first report of a page, so a wrong answer before the last right one counts as wrong.
        reportScore(1, isRight ? 1 : 0);
        if (isRight) recordRightAnswer(page);
        else recordWrongAnswer(page);
    }
    if (isPlayingPageFinished(page)) {
        showCorrectOrWrongItems(page, isRight); // with the sound
    } else {
        playCorrectOrWrongSound(page, isRight);
    }
};

// Takes back what the player has done: nothing selected on a Multiple Choice page, and on any other
// every piece where it started. On a page that shuffles its options, they get a new order.
const clearPlayersWork = (page: HTMLElement) => {
    letGoOfSelectedPiece(page);
    forgetUsedItems(page);
    if (isMultipleChoicePage(page)) {
        clearSelection(page);
    } else {
        restorePositions(page);
    }
    shuffleOptionsAgain(page);
    updateCheckButtonForFreshStart(page);
};

// Whether giving no answer is right, as on a target that should hold no pieces.
let isNoAnswerRight = false;

// Call this when the player starts afresh, with nothing answered.
const updateCheckButtonForFreshStart = (page: HTMLElement) => {
    isNoAnswerRight = isAnswerRight(page);
    updateCheckButton(page);
};

// On a page that limits the tries, Check is off until the player has given some answer (selected a choice,
// or moved a piece from its start), so that a press by accident does not use up a try. It does not say
// whether the answer is right. Order Words always has an answer to check, and a page whose play comes
// from a script leaves this to the script.
const updateCheckButton = (page: HTMLElement) => {
    if (page.hasAttribute(kGameScriptAttribute)) return;
    const needsAnswerFirst =
        getSettingsOfPlayingPage(page).allowTriesPerTask !== undefined &&
        !page.querySelector(".drag-item-order-sentence");
    const hasAnswer = isMultipleChoicePage(page)
        ? isAnyChoiceSelected(page)
        : Array.from(originalPositions).some(
              ([piece, start]) =>
                  piece.offsetLeft !== start.x || piece.offsetTop !== start.y,
          );
    setCheckButtonEnabled(
        page,
        !needsAnswerFirst || hasAnswer || isNoAnswerRight,
    );
};

export const performTryAgain = (e: MouseEvent) => {
    const target = e.currentTarget as HTMLElement;
    const page = target.closest(".bloom-page") as HTMLElement;
    // (drag-activity-solution currently can't be set here, but removeResultScreen makes sure.)
    removeResultScreen(page);
    // Unless the page's settings keep the player's work, start over (BL-14482).
    if (!getSettingsOfPlayingPage(page).tryAgainKeepsPlayersWork) {
        clearPlayersWork(page);
    }
    startGettingAttention(page);
    // If we're still playing video, e.g. a 'wrong' video, stop it.
    stopPlayAllVideoPlayback();
    stopVideosOfPage(page);
};

export const classSetter = (
    page: HTMLElement,
    className: string,
    wanted: boolean,
) => {
    const classList = page.parentElement?.classList;
    if (!classList || classList.contains(className) === wanted) return;
    classList.toggle(className, wanted);
    // Another result brings other buttons.
    if (
        kResultClasses.includes(className) &&
        classList.contains("drag-activity-play")
    ) {
        holdGameButtons(page);
    }
};
const kResultClasses = [
    "drag-activity-correct",
    "drag-activity-wrong",
    "drag-activity-solution",
];

let draggableReposition: HTMLElement;
let wordBeingRepositioned: HTMLElement;

// The default sounds have to be found in different ways depending on whether we are running
// in Bloom desktop or Bloom Player. Conditional code is particularly tricky because bloom-player
// imports these sounds using a vite trick that results in a URL with a hash in it that changes
// each version. The simplest thing is for this code to just have a way the host can initialize
// what it wants.
let defaultCorrectSoundUrl: string | undefined;
let defaultWrongSoundUrl: string | undefined;

export function setDefaultSoundUrls(
    correctSoundUrl: string | undefined,
    wrongSoundUrl: string | undefined,
) {
    defaultCorrectSoundUrl = correctSoundUrl;
    defaultWrongSoundUrl = wrongSoundUrl;
}

// Attribute used to mark audio elements preloaded for correct/wrong sounds.
const kPreloadSoundAttr = "data-preload-sound";

// Get the URL to play a sound from. If addPrefix is true, soundFile is the value of a
// data-sound, data-correct-sound or data-wrong-sound attribute: a file in the book's audio
// folder. Bloom stores that as the plain file name, NOT URL-encoded (BL-16669), so we must
// encode it here, when it becomes part of a URL. Otherwise a '#' in the name starts a fragment
// ("bird#1.mp3" is asked for as "bird", BL-16177) and a '%' starts an escape ("beep%41.mp3" is
// asked for as "beepA.mp3", BL-16688), and the sound silently never plays. Encoding the whole
// name is safe because it is a bare file name, with no '/' of its own to preserve.
// If addPrefix is false, soundFile is one of the default sound URLs, already a URL.
function getSoundUrl(soundFile: string, addPrefix: boolean): string {
    if (!addPrefix) {
        return soundFile;
    }
    return urlPrefix() + "/audio/" + encodeURIComponent(soundFile);
}

// Remove any audio elements previously added by preloadSoundsForActivity.
// Called from undoPrepareActivity and ActivityContext.stop().
export function cleanupActivitySounds(page: HTMLElement): void {
    page.querySelectorAll<HTMLAudioElement>(
        `audio[${kPreloadSoundAttr}]`,
    ).forEach((audio) => {
        audio.src = "";
        audio.remove();
    });
}

// Preload both correct and wrong sounds so they are buffered before the user answers.
// Called from prepareActivity so loading starts as soon as the page is shown.
// Also called from ActivityContext so the sounds are ready for non-drag activities.
export function preloadSoundsForActivity(page: HTMLElement): void {
    const preloadIfNeeded = (
        soundFile: string | null,
        defaultUrl: string | undefined,
    ): void => {
        const addPrefix = soundFile !== null;
        if (soundFile === null) {
            soundFile = defaultUrl ?? null;
        } else if (soundFile === "none") {
            return;
        }
        if (!soundFile) return;

        const url = getSoundUrl(soundFile, addPrefix);
        // Avoid duplicate preloads (e.g. if prepareActivity is called more than once)
        const already = Array.from(
            page.querySelectorAll<HTMLAudioElement>(
                `audio[${kPreloadSoundAttr}]`,
            ),
        ).find((a) => a.dataset.preloadSound === url);
        if (already) return;

        const audio = document.createElement("audio");
        audio.dataset.preloadSound = url;
        audio.style.visibility = "hidden";
        if (IsRunningOnBloomDesktop(page)) {
            audio.classList.add("bloom-ui");
        }
        audio.src = url;
        audio.load();
        page.append(audio);
    };

    preloadIfNeeded(
        page.getAttribute("data-correct-sound"),
        defaultCorrectSoundUrl,
    );
    preloadIfNeeded(
        page.getAttribute("data-wrong-sound"),
        defaultWrongSoundUrl,
    );
}

// Play the correct or wrong sound for the given page, then call `then` when done (or immediately
// if there is no sound). Handles the data-correct-sound / data-wrong-sound attribute and the
// registered default URLs. Exported so ActivityContext can share this logic.
export function playCorrectOrWrongSound(
    page: HTMLElement,
    correct: boolean,
    then?: () => void,
): void {
    let soundFile = page.getAttribute(
        correct ? "data-correct-sound" : "data-wrong-sound",
    );
    // if the attribute is not there at all, use the default sound, if one has been set.
    // The default is not relative to the audio folder in the book, so we won't add a prefix.
    const addPrefix = soundFile !== null;
    if (soundFile === null) {
        soundFile = correct ? defaultCorrectSoundUrl : defaultWrongSoundUrl;
    } else if (soundFile === "none") {
        // explicitly no sound
        soundFile = undefined;
    }
    if (soundFile) {
        playSound(page, soundFile, addPrefix, then);
    } else {
        then?.();
    }
}

// Show the Correct or Wrong state, play its sound, and then play the narration and videos of the
// items that state shows. A page whose play comes from a script (scriptedGamePlay.ts) uses it too.
export function showCorrectOrWrongItems(page: HTMLElement, correct: boolean) {
    // The play of a scripted page has stopped its videos already. One that plays now is one that the
    // script started to go with the answer.
    const isScripted = page.hasAttribute(kGameScriptAttribute);
    if (!isScripted) stopVideosOfPage(page);
    classSetter(page, "drag-activity-correct", correct);
    classSetter(page, "drag-activity-wrong", !correct);

    const playOtherStuff = () => {
        // This runs when the correct/wrong sound finishes, which may be after
        // the user has already clicked "Show Correct" or "Try Again". Those
        // take the page out of the state this feedback belongs to, and
        // "Show Correct" starts playing the solution videos, which the
        // playAllVideo call below would silently cancel (BL-16146). If the
        // page is no longer showing the state we were queued for, do nothing.
        if (
            !page.parentElement?.classList.contains(
                correct ? "drag-activity-correct" : "drag-activity-wrong",
            )
        ) {
            return;
        }
        const elementsMadeVisible = Array.from(
            page.getElementsByClassName(
                correct ? "drag-item-correct" : "drag-item-wrong",
            ),
        ) as HTMLElement[];
        const possibleNarrationElements: HTMLElement[] = [];
        const videoElements: HTMLVideoElement[] = [];
        elementsMadeVisible.forEach((e) => {
            possibleNarrationElements.push(...getVisibleEditables(e));
            videoElements.push(...Array.from(e.getElementsByTagName("video")));
        });
        const playables = getAudioSentences(possibleNarrationElements);
        // The reader may have started a video of the page while the sound played.
        if (videoElements.length > 0 && !isScripted) stopVideosOfPage(page);
        playAllVideo(videoElements, () => playAllAudio(playables, page));
    };
    playCorrectOrWrongSound(page, correct, playOtherStuff);
}

function playSound(
    someElt: HTMLElement,
    soundFile: string,
    addPrefix = true,
    then?: () => void,
) {
    const url = getSoundUrl(soundFile, addPrefix);

    // Reuse a preloaded element if one was prepared by preloadSoundsForActivity.
    // This avoids re-downloading the file and removes the delay before playback starts.
    const preloaded = Array.from(
        someElt.querySelectorAll<HTMLAudioElement>(
            `audio[${kPreloadSoundAttr}]`,
        ),
    ).find((a) => a.dataset.preloadSound === url);

    let audio: HTMLAudioElement;
    if (preloaded) {
        delete preloaded.dataset.preloadSound; // mark as consumed
        preloaded.currentTime = 0;
        audio = preloaded;
    } else {
        audio = new Audio(url);
        if (IsRunningOnBloomDesktop(someElt)) {
            audio.classList.add("bloom-ui"); // in case remove code fails, should make sure it doesn't get saved.
        }
        audio.style.visibility = "hidden";
        // To my surprise, in BP storybook it works without adding the audio to any document.
        // But in Bloom proper, it does not. I think it is because this code is part of the toolbox,
        // so the audio element doesn't have the right context to interpret the relative URL.
        someElt.append(audio);
    }

    audio.setAttribute(kSoundEffectAttribute, "");

    let finished = false;
    const finish = () => {
        if (finished) {
            return;
        }
        finished = true;
        then?.();
    };
    const playPromise = audio.play();
    playPromise?.catch(() => {
        finish();
    });
    // It feels cleaner if we remove it when done. This could fail, e.g., if the user
    // switches tabs or pages before we get done playing. Removing it immediately
    // prevents the sound being played. It's not a big deal if it doesn't get removed.
    audio.addEventListener(
        "ended",
        () => {
            if (audio.parentElement === someElt) {
                someElt.removeChild(audio);
            }
            finish();
        },
        { once: true },
    );
    audio.addEventListener(
        "error",
        () => {
            if (audio.parentElement === someElt) {
                someElt.removeChild(audio);
            }
            finish();
        },
        { once: true },
    );
}

function checkDraggables(page: HTMLElement) {
    let allCorrect = true;
    const draggables = Array.from(
        page.querySelectorAll<HTMLElement>("[data-draggable-id]"),
    );
    // The pieces on each target that holds several, found once for the whole check.
    const piecesOnTarget = new Map<HTMLElement, HTMLElement[]>();
    const getPiecesOn = (target: HTMLElement) => {
        if (!piecesOnTarget.has(target)) {
            piecesOnTarget.set(target, findPiecesOn(target));
        }
        return piecesOnTarget.get(target)!;
    };
    draggables.forEach((draggableToCheck: HTMLElement) => {
        if (hasInterchangeableTargets(draggableToCheck)) {
            return; // areInterchangeableTargetsRight judges its targets, below.
        }
        const targetId = draggableToCheck.getAttribute("data-draggable-id");
        const target = page.querySelector(
            `[data-target-of="${targetId}"]`,
        ) as HTMLElement;
        if (!target) {
            // this one is not required to be in a right place.
            // Possibly we might one day need to check that it has NOT been dragged to a target.
            // But for now, we only allow one draggable per target, so if this has been wrongly
            // used some other one will not be in the right place.
            return;
        }
        if (target.hasAttribute(kTargetCountAttribute)) {
            // Its target counts its pieces, below, whatever their places.
            return;
        }
        if (doesTargetHoldSeveral(target)) {
            // A target that holds several pieces puts each in a place of its own, so a piece of
            // its own is right anywhere on it.
            if (
                !isHidden(target) &&
                !getPiecesOn(target).includes(draggableToCheck)
            ) {
                allCorrect = false;
            }
            return;
        }

        if (!rightPosition(draggableToCheck, target)) {
            // It's not in the expected place. But perhaps one with the same text is?
            // This only applies if it's a text item.
            if (!isTextItem(draggableToCheck)) {
                // not a text item. Two images or videos with the same (empty) text are not equivalent.
                allCorrect = false;
                return;
            }
            const visibleText = getVisibleText(draggableToCheck);
            if (
                !draggables.some((otherDraggable: HTMLElement) => {
                    if (otherDraggable === draggableToCheck) {
                        return false; // already know this draggable is not at the right place
                    }
                    if (getVisibleText(otherDraggable) !== visibleText) {
                        return false; // only interested in ones with the same text
                    }
                    return rightPosition(otherDraggable, target);
                })
            ) {
                allCorrect = false;
            }
        }
    });
    // A target whose answer is a count is right when it holds that many pieces of its own.
    page.querySelectorAll<HTMLElement>(`[${kTargetCountAttribute}]`).forEach(
        (target) => {
            if (isHidden(target)) return;
            const wanted = readNumberAttribute(target, kTargetCountAttribute);
            const ownId = target.getAttribute("data-target-of");
            const held = findPiecesOn(target).filter(
                (piece) => piece.getAttribute("data-draggable-id") === ownId,
            ).length;
            if (held !== wanted) {
                allCorrect = false;
            }
        },
    );
    return (
        allCorrect && areInterchangeableTargetsRight(page, rightPosition, true)
    );
}

// (Don't use getElementsByClassName here...there could be a TG on an image description of a picture.
// To be a text item it must have a direct child that is a TG.)
const isTextItem = (draggable: HTMLElement) =>
    Array.from(draggable.children).some((x) =>
        x.classList.contains("bloom-translationGroup"),
    );

// Whether the page has several targets for this piece's id, any of which it may go to. Such targets are
// judged by what each holds (areInterchangeableTargetsRight), not by where each piece is.
export const hasInterchangeableTargets = (draggable: HTMLElement) =>
    getTargetsOfId(draggable).length > 1;

// Whether each target that shares its id with others holds a piece with that id, whichever it is. Spare
// pieces may be anywhere, unless one of the targets holds several with no count: such a target asks for
// every piece, as one with an id of its own does, so each must be on some target of its id. A target
// with a count is not judged here. Pieces and targets that the page's language hides ask nothing.
//
// isOn says whether a piece is on a target. When sameWordsWillDo, a text piece with another id but the
// same words as a right one is as good. Both are given so that these targets are judged as the caller
// judges targets with an id of their own.
export function areInterchangeableTargetsRight(
    page: HTMLElement,
    isOn: (piece: HTMLElement, target: HTMLElement) => boolean,
    sameWordsWillDo: boolean,
): boolean {
    const draggables = Array.from(
        page.querySelectorAll<HTMLElement>("[data-draggable-id]"),
    ).filter((piece) => !isHidden(piece));
    const piecesOfId = new Map<string, HTMLElement[]>();
    draggables.filter(hasInterchangeableTargets).forEach((piece) => {
        const id = piece.getAttribute("data-draggable-id")!;
        piecesOfId.set(id, [...(piecesOfId.get(id) ?? []), piece]);
    });
    return Array.from(piecesOfId.values()).every((pieces) => {
        const words = sameWordsWillDo
            ? pieces.filter(isTextItem).map(getVisibleText)
            : [];
        const willDo = draggables.filter(
            (p) => pieces.includes(p) || words.includes(getVisibleText(p)),
        );
        const targets = getTargetsOfId(pieces[0]).filter((t) => !isHidden(t));
        const uncounted = targets.filter(
            (t) => !t.hasAttribute(kTargetCountAttribute),
        );
        return (
            uncounted
                .filter((t) => !doesTargetHoldSeveral(t))
                .every((t) => willDo.some((p) => isOn(p, t))) &&
            (!uncounted.some(doesTargetHoldSeveral) ||
                pieces.every((p) =>
                    targets.some((t) => findPiecesOn(t).includes(p)),
                ))
        );
    });
}

let placeHolder: HTMLElement | undefined;
// Where the word being dragged was in its sentence, so that a drop that the host refuses can put
// it back.
let wordStartParent: Node | null = null;
let wordStartNextSibling: Node | null = null;
let startWidth = 0;
const draggableWordMargin = 5; // enhance: compute from element

function startDragWordInSentence(e: PointerEvent) {
    if (e.button !== 0) return; // only left button
    if (e.ctrlKey) return; // ignore ctrl+click

    // get the pointer position etc. at startup:
    wordBeingRepositioned = e.currentTarget as HTMLElement;
    wordStartParent = wordBeingRepositioned.parentNode;
    wordStartNextSibling = wordBeingRepositioned.nextSibling;
    startWidth = wordBeingRepositioned.offsetWidth; // includes original padding but not margin
    const page = wordBeingRepositioned.closest(".bloom-page") as HTMLElement;
    const scale = getScale(page);
    dragStartX = e.clientX / scale - wordBeingRepositioned.offsetLeft;
    dragStartY = e.clientY / scale - wordBeingRepositioned.offsetTop;

    // Leave the original where it was and make a copy to drag around.
    draggableReposition =
        wordBeingRepositioned.ownerDocument.createElement("div");
    wordBeingRepositioned.classList.forEach((c) =>
        draggableReposition.classList.add(c),
    );
    //draggableReposition.classList.add("drag-item-order-word");
    draggableReposition.textContent = wordBeingRepositioned.textContent;
    draggableReposition.style.position = "absolute";
    draggableReposition.style.left = wordBeingRepositioned.offsetLeft + "px";
    draggableReposition.style.top = wordBeingRepositioned.offsetTop + "px";
    // In a right-to-left sentence a word's margin is at its left, where it would push the copy over.
    draggableReposition.style.marginLeft = "0";
    draggableReposition.setAttribute(
        "lang",
        wordBeingRepositioned.getAttribute("lang")!,
    );
    // We don't want it to show while we're dragging the clone. We need something to take up the space,
    // though, until we decide it has moved. We could mess with its own properties, but then we have
    // to put everything back. Also, we want to move it in the paragraph, and if we move the thing
    // itself, we seem to lose our mouse capture. So we make a placeholder to take up the space.
    placeHolder = makeAnimationPlaceholder(wordBeingRepositioned);
    // don't add padding here, target still has it. Capture this before we hide it.
    placeHolder.style.width = startWidth + draggableWordMargin + "px";
    wordBeingRepositioned.parentElement?.insertBefore(
        placeHolder,
        wordBeingRepositioned,
    );
    wordBeingRepositioned.style.display = "none";

    // It's bizarre to put the listeners and pointer capture on the target, which is NOT being dragged,
    // rather than the draggableReposition, which is. But it doesn't work to setPointerCapture on
    // the draggableReposition. I think it's because the draggableReposition is not the object clicked.
    // And once the mouse events are captured by the target, all mouse events go to that, so we get
    // them properly while dragging, and can use them to move the draggableReposition.
    wordBeingRepositioned.setPointerCapture(e.pointerId);
    wordBeingRepositioned.addEventListener("pointerup", stopDragWordInSentence);
    wordBeingRepositioned.addEventListener("pointermove", dragWordInSentence);
    // not sure we need this.
    // recommended by https://www.redblobgames.com/making-of/draggable/ to prevent touch movement
    // dragging the page behind the draggable element.
    wordBeingRepositioned.addEventListener("touchstart", preventTouchDefault);
    wordBeingRepositioned.parentElement?.appendChild(draggableReposition);
}

const preventTouchDefault = (e: TouchEvent) => {
    e.preventDefault();
};

let lastItemDraggedOver: HTMLElement | undefined;

const dragWordInSentence = (e: PointerEvent) => {
    const page = draggableReposition.closest(".bloom-page") as HTMLElement;
    const scale = getScale(page);
    e.preventDefault();
    const x = e.clientX / scale - dragStartX;
    const y = e.clientY / scale - dragStartY;

    draggableReposition.style.top = y + "px";
    draggableReposition.style.left = x + "px";

    if (animationInProgress) {
        return;
    }
    const container = wordBeingRepositioned.parentElement!;
    const itemDraggedOver = Array.from(container.children).find((c) => {
        const rect = c.getBoundingClientRect();
        return (
            c !== wordBeingRepositioned &&
            c !== placeHolder &&
            c !== draggableReposition &&
            e.clientX > rect.left &&
            e.clientX < rect.right &&
            e.clientY > rect.top &&
            e.clientY < rect.bottom
        );
    });

    // If we don't check for a different item, then when we drag a short word over a long one, the mouse
    // may still be over the long word when the animation finishes, at which point it unhelpfully moves
    // back.
    if (itemDraggedOver && itemDraggedOver !== lastItemDraggedOver) {
        const children = Array.from(container.children);
        if (
            children.indexOf(itemDraggedOver) > children.indexOf(placeHolder!)
        ) {
            // moving toward the end; it wants to go after the thing we dragged onto.
            // (It's OK if nextSibling is null; gets inserted at end, which is what we want.)
            animateMove(() => {
                container.insertBefore(
                    placeHolder!,
                    itemDraggedOver.nextSibling,
                );
            });
        } else {
            // moving toward the start; it wants to go before the thing we dragged onto.
            animateMove(() => {
                container.insertBefore(placeHolder!, itemDraggedOver);
            });
        }
    } else {
        // moved outside the sentence altogether. If we're below or beyond the last item (to the right of
        // it, or to the left in a right-to-left sentence), move to the end.
        // Enhance: should we move to the front if we're above or before the first?
        const relatedItems = Array.from(
            wordBeingRepositioned.parentElement!.getElementsByClassName(
                "drag-item-order-word",
            ),
        ).filter(
            (x) =>
                x !== wordBeingRepositioned &&
                x !== placeHolder &&
                x !== draggableReposition,
        ) as HTMLElement[];
        const lastItem = relatedItems[relatedItems.length - 1];
        const bounds = lastItem.getBoundingClientRect();
        const isBeyondLastItem =
            getDirectionOf(container) === "rtl"
                ? e.clientX < bounds.left
                : e.clientX > bounds.right;
        if (
            e.clientY > bounds.bottom ||
            (isBeyondLastItem && e.clientY > bounds.top)
        ) {
            animateMove(() => {
                container.appendChild(placeHolder!);
            });
        }
    }
    lastItemDraggedOver = itemDraggedOver as HTMLElement;
};

const stopDragWordInSentence = (e: PointerEvent) => {
    e.preventDefault();
    wordBeingRepositioned.style.visibility = "visible";
    wordBeingRepositioned.removeEventListener(
        "pointerup",
        stopDragWordInSentence,
    );
    wordBeingRepositioned.removeEventListener(
        "pointermove",
        dragWordInSentence,
    );
    wordBeingRepositioned.releasePointerCapture(e.pointerId); // redundant I think
    wordBeingRepositioned.removeEventListener(
        "touchstart",
        preventTouchDefault,
    );
    // We're getting rid of this, so we don't need to remove the event handlers it has.
    draggableReposition.parentElement?.removeChild(draggableReposition);

    wordBeingRepositioned.parentElement?.insertBefore(
        wordBeingRepositioned,
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        placeHolder!,
    );
    wordBeingRepositioned.parentElement?.removeChild(placeHolder!);
    placeHolder = undefined;
    wordBeingRepositioned.style.display = ""; // show it again

    // A word goes to no target; it takes its place in the sentence.
    if (reportPieceDropped(wordBeingRepositioned, undefined) === false) {
        wordStartParent?.insertBefore(
            wordBeingRepositioned,
            wordStartNextSibling,
        );
    }
    wordStartParent = null;
    wordStartNextSibling = null;
};

function makeAnimationPlaceholder(itemBeingRepositioned: HTMLElement) {
    const placeholder = itemBeingRepositioned.cloneNode(true) as HTMLElement;
    placeholder.style.overflowX = "hidden";
    placeholder.style.marginLeft = "0";
    placeholder.style.marginRight = "0"; // clear all these so it can shrink to taking up no space at all.
    placeholder.style.paddingLeft = "0";
    placeholder.style.paddingRight = "0";
    placeholder.style.display = ""; // in case it was display:none
    placeholder.style.visibility = "hidden"; //just takes up space for animation
    return placeholder;
}

let animationInProgress = false;

function animateMove(movePlaceholder: () => void) {
    animationInProgress = true;
    const duration = 200;
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const container = wordBeingRepositioned.parentElement!;
    const duplicate = makeAnimationPlaceholder(wordBeingRepositioned);
    container.insertBefore(duplicate, placeHolder!);
    movePlaceholder();
    const start = Date.now();

    const step = () => {
        const elapsed = Date.now() - start;
        const fraction = Math.min(elapsed / duration, 1);
        // This width includes the original padding and margin, so that it takes up the original space
        // to begin with, but can drop to zero.
        const originalWordWidth = startWidth + draggableWordMargin;
        if (!placeHolder) {
            // terminated by mouseUp
            container.removeChild(duplicate);
            animationInProgress = false;
            return;
        }
        placeHolder.style.width = originalWordWidth * fraction + "px";
        duplicate.style.width = originalWordWidth * (1 - fraction) + "px";
        if (fraction < 1) {
            requestAnimationFrame(step);
        } else {
            // animation is over, clean up.
            container.removeChild(duplicate);
            placeHolder.style.width = originalWordWidth + "px"; // previous step might not have reached full size
            animationInProgress = false;
        }
    };
    requestAnimationFrame(step);
}
function checkRandomSentences(page: HTMLElement) {
    const sentences = page.getElementsByClassName("drag-item-random-sentence");
    for (let i = 0; i < sentences.length; i++) {
        const sentence = sentences[i];
        // We check the expected text rather than the expected order of the child
        // elements, because it automatically handles the possibility of repeated words.
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        const correctAnswerWords = sentence
            .getAttribute("data-answer")!
            .split(" ");
        const actualWordElements = Array.from(sentence.children);
        for (let j = 0; j < actualWordElements.length; j++) {
            const item = actualWordElements[j];
            if (item.textContent !== correctAnswerWords[j]) {
                return false;
            }
        }
    }
    return true;
}

export const doShowAnswersInTargets = (showNow: boolean, page: HTMLElement) => {
    // Restrict the search to the current page, so that we don't accidentally find a target on another page.
    // This is important because the targetId is not necessarily unique across pages if users use the default
    // draggables that come with the page.
    const draggables = page.querySelectorAll(":scope [data-draggable-id]");
    if (showNow) {
        draggables.forEach((draggable) => {
            copyContentToTarget(draggable as HTMLElement);
        });
    } else {
        draggables.forEach((draggable) => {
            removeContentFromTarget(draggable as HTMLElement);
        });
    }
};

export function copyContentToTarget(draggable: HTMLElement) {
    const target = getTarget(draggable);
    if (!target) {
        return;
    }
    // We want to copy the content of the draggable, with several exceptions.
    // To reduce flicker, we do the manipulations on a temporary element, and
    // only copy into the actual target if there is actually a change.
    // (Flicker is particularly likely with changes that don't affect the
    // target, like adding and removing the image editing buttons.)
    let throwAway = target.ownerDocument.createElement("div");
    throwAway.innerHTML = draggable.innerHTML;

    // Don't need the bubble controls
    Array.from(throwAway.getElementsByClassName("bloom-ui")).forEach((e) => {
        e.remove();
    });
    // Nor the image editing controls.
    Array.from(throwAway.getElementsByClassName("imageOverlayButton")).forEach(
        (e) => {
            e.remove();
        },
    );
    Array.from(throwAway.getElementsByClassName("imageButton")).forEach((e) => {
        e.remove();
    });
    // Bloom has integrity checks for duplicate ids, and we don't need them in the duplicate content.
    Array.from(throwAway.querySelectorAll("[id]")).forEach((e) => {
        e.removeAttribute("id");
    });
    Array.from(throwAway.getElementsByClassName("hoverUp")).forEach((e) => {
        // Produces at least a change in background color that we don't want.
        e.classList.remove("hoverUp");
    });
    // Content is not editable inside the target.
    Array.from(throwAway.querySelectorAll("[contenteditable]")).forEach((e) => {
        e.removeAttribute("contenteditable");
    });
    // Content is not recordable inside the target.
    Array.from(throwAway.getElementsByClassName("ui-audioCurrent")).forEach(
        (e) => {
            e.classList.remove("ui-audioCurrent");
        },
    );
    // Nor should we able to tab to it, or focus it.
    Array.from(throwAway.querySelectorAll("[tabindex]")).forEach((e) => {
        e.removeAttribute("tabindex");
    });
    // Nor should it be allowed to become the container of the video we will
    // record if the user turns on video recording.
    throwAway.querySelectorAll(".bloom-selected").forEach((el) => {
        el.classList.remove("bloom-selected");
    });
    let imageContainer = throwAway.getElementsByClassName(
        "bloom-canvas",
    )[0] as HTMLElement;
    if (!imageContainer)
        imageContainer = throwAway.getElementsByClassName(
            "bloom-imageContainer",
        )[0] as HTMLElement;
    if (imageContainer) {
        // We need another layer to manage clipping and centering. The one we were going to
        // throw away becomes the wrapper, and we add a new throwAway outside it
        const wrapper = throwAway;
        throwAway = target.ownerDocument.createElement("div");
        throwAway.appendChild(wrapper);
        wrapper.classList.add("bloom-targetWrapper");
        // We need the image container size to match the draggable size so that we get the
        // same cropping.
        imageContainer.style.width = draggable.style.width;
        imageContainer.style.height = draggable.style.height;
        // The swiper lazy loading code converts the data-background attribute to the style
        // attribute's backgroundImage property for the draggable element.  If this hasn't
        // happened yet, we need to adjust the target to match what the draggable will become.
        let background = imageContainer.getAttribute("data-background");
        if (background && !imageContainer.style.backgroundImage) {
            // See BL-15007 and https://www.w3schools.com/jsref/prop_style_backgroundimage.asp
            if (!background.startsWith("url("))
                background = "url(" + background + ")";
            imageContainer.style.backgroundImage = background;
            imageContainer.removeAttribute("data-background");
        }
    }
    if (target.innerHTML !== throwAway.innerHTML) {
        target.innerHTML = throwAway.innerHTML;
    }
}

// The targets of the page that carry the piece's id.
function getTargetsOfId(draggable: HTMLElement): HTMLElement[] {
    const targetId = draggable.getAttribute("data-draggable-id");
    if (!targetId) {
        return [];
    }
    // Restrict the search to the current page, so that we don't accidentally find a target on another page.
    // This is important because the targetId is not necessarily unique across pages if users use the default
    // draggables that come with the page.
    return Array.from(
        draggable
            .closest(".bloom-page")!
            .querySelectorAll<HTMLElement>(`[data-target-of="${targetId}"]`),
    );
}

// The target that the piece belongs on, or undefined when it belongs on none. When several targets
// carry the piece's id, any of them is right for it in play; this gives the one that Show Answer puts it
// on and that shows its shadow. The pieces with that id go to those targets in document order, as many
// to each as it asks for (one, unless it has a count or holds several), and any piece left over
// belongs on none.
export const getTarget = (draggable: HTMLElement): HTMLElement | undefined => {
    const targets = getTargetsOfId(draggable);
    if (targets.length < 2) {
        return targets[0];
    }
    const id = draggable.getAttribute("data-draggable-id");
    let piecesBefore = getPiecesOfPageOf(draggable)
        .filter((piece) => piece.getAttribute("data-draggable-id") === id)
        .indexOf(draggable);
    return targets.find((target) => {
        const asksFor = doesTargetHoldSeveral(target)
            ? (readNumberAttribute(target, kTargetCountAttribute) ??
              readNumberAttribute(target, kTargetHoldsAttribute) ??
              Infinity)
            : 1;
        if (piecesBefore < asksFor) return true;
        piecesBefore -= asksFor;
        return false;
    });
};

function removeContentFromTarget(draggable: HTMLElement) {
    const target = getTarget(draggable);
    if (target) {
        target.innerHTML = "";
    }
}

export let draggingSlider = false;

// Setup that is common to Play and design time
export function setupWordChooserSlider(page: HTMLElement) {
    //Slider: const wrapper = page.getElementsByClassName(
    //     "bloom-activity-slider"
    // )[0] as HTMLElement;
    // if (!wrapper) {
    //     return; // panic?
    // }
    // wrapper.innerHTML = ""; // clear out any existing content.
    // const slider = page.ownerDocument.createElement("div");
    // slider.classList.add("bloom-activity-slider-content");
    // slider.style.left = 0 + "px";
    // wrapper.appendChild(slider);
    // dragStartX = 0;
    // const scale = getScale(page);
    // // Review: maybe we should use some sort of fancier slider? This one, for example,
    // // won't have fancy effects like continuing to slide if you flick it.
    // // But it's also possible this is good enough. Not really expecting a lot more items
    // // than will fit.
    // const moveHandler = (e: PointerEvent) => {
    //     let x = e.clientX / scale - dragStartX;
    //     if (Math.abs(x) > 4) {
    //         draggingSlider = true;
    //     }
    //     if (x > 0) {
    //         x = 0;
    //     }
    //     const maxScroll = Math.max(slider.offsetWidth - wrapper.offsetWidth, 0);
    //     if (x < -maxScroll) {
    //         x = -maxScroll;
    //     }
    //     slider.style.left = x + "px";
    // };
    // const upHandler = (e: PointerEvent) => {
    //     slider.removeEventListener("pointermove", moveHandler);
    //     page.ownerDocument.body.removeEventListener("pointerup", upHandler);
    //     setTimeout(() => {
    //         draggingSlider = false;
    //     }, 50);
    // };
    // slider.addEventListener("pointerdown", e => {
    //     if (e.button !== 0) return; // only left button
    //     if (e.ctrlKey) return; // ignore ctrl+click
    //     dragStartX = e.clientX / scale - slider.offsetLeft;
    //     slider.addEventListener("pointermove", moveHandler);
    //     // We'd like to capture the pointer, and then we could put the up handler on the slider.
    //     // But then a click on an image inside the slider never gets the mouse up event, so never
    //     // gets a click. So we put the up handler on the body (so that it will get called even if
    //     // the up happens outside the slider).
    //     //slider.setPointerCapture(e.pointerId);
    //     page.ownerDocument.body.addEventListener("pointerup", upHandler);
    // });
    // const imagesToPlace = shuffle(
    //     Array.from(page.querySelectorAll("[data-img-txt]"))
    // );
    // imagesToPlace.forEach((imgTop: HTMLElement) => {
    //     const img = imgTop.getElementsByTagName("img")[0];
    //     let sliderImgSrc = "";
    //     if (img) {
    //         // An older comment said:
    //         // Not just img.src: that yields a full URL, which will show the image, but will not match
    //         // when we are later trying to find the corresponding original image.
    //         // I'm not finding anything that works that way, and the code below finds a full URL
    //         sliderImgSrc = img.getAttribute("src")!;
    //     } else {
    //          WOULD THIS NEED ADJUSTING FOR .bloom-canvas IF THIS CODE WERE RESURRECTED?
    //         // In bloom-player, for a forgotten and possibly obsolete reason, we use a background image
    //         // on the container. (I vaguely recall it may be important when animating the main image.)
    //         const imgContainer = imgTop.getElementsByClassName(
    //             "bloom-imageContainer"
    //         )[0] as HTMLElement;
    //         if (!imgContainer) {
    //             return; // weird
    //         }
    //         const bgImg = imgContainer.style.backgroundImage;
    //         if (!bgImg) {
    //             return; // weird
    //         }
    //         const start = bgImg.indexOf('"');
    //         const end = bgImg.lastIndexOf('"');
    //         sliderImgSrc = bgImg.substring(start + 1, end);
    //     }
    //     // not using cloneNode here because I don't want to bring along any alt text that might provide a clue
    //     const sliderImg = imgTop.ownerDocument.createElement("img");
    //     sliderImg.src = sliderImgSrc;
    //     sliderImg.ondragstart = () => false;
    //     sliderImg.setAttribute(
    //         "data-img",
    //         imgTop.getAttribute("data-img-txt")!
    //     );
    //     const sliderItem = imgTop.ownerDocument.createElement("div");
    //     sliderItem.classList.add("bloom-activity-slider-item");
    //     sliderItem.appendChild(sliderImg);
    //     slider.appendChild(sliderItem);
    // });
    // if (slider.offsetWidth > wrapper.offsetWidth) {
    //     // We need a slider effect. We want one of the images to be partly visible as a clue that
    //     // sliding is possible.
    //     const avWidth = slider.offsetWidth / imagesToPlace.length;
    //     let indexNearBorder = Math.floor(wrapper.offsetWidth / avWidth);
    //     let sliderItem = slider.children[indexNearBorder] as HTMLElement;
    //     if (sliderItem.offsetLeft > wrapper.offsetWidth - 30) {
    //         // The item we initially selected is mostly off the right edge.
    //         // Stretch things to make the previous item half-off-screen.
    //         indexNearBorder--;
    //         sliderItem = slider.children[indexNearBorder] as HTMLElement;
    //     }
    //     if (
    //         sliderItem.offsetLeft + sliderItem.offsetWidth <
    //         wrapper.offsetWidth + 30
    //     ) {
    //         const oldMarginPx =
    //             sliderItem.ownerDocument.defaultView?.getComputedStyle(
    //                 sliderItem
    //             ).marginLeft ?? "22px";
    //         const oldMargin = parseInt(
    //             oldMarginPx.substring(0, oldMarginPx.length - 2)
    //         );
    //         const desiredLeft =
    //             wrapper.offsetWidth - sliderItem.offsetWidth / 2;
    //         const newMargin =
    //             oldMargin +
    //             (desiredLeft - sliderItem.offsetLeft) / indexNearBorder / 2;
    //         Array.from(slider.children).forEach((elt: HTMLElement) => {
    //             elt.style.marginLeft = newMargin + "px";
    //             elt.style.marginRight = newMargin + "px";
    //         });
    //     }
    // }
}

//Slider: const clickSliderImage = (e: MouseEvent) => {
//     if (draggingSlider) {
//         return;
//     }
//     const img = e.currentTarget as HTMLElement;
//     const page = img.closest(".bloom-page") as HTMLElement;
//     const activeTextBox = page.getElementsByClassName("bloom-activeTextBox")[0];
//     if (!activeTextBox) {
//         return; // weird
//     }
//     var activeId = activeTextBox.getAttribute("data-txt-img");
//     const imgId = img.getAttribute("data-img");
//     if (activeId === imgId) {
//         const imgTop = page.querySelector(`[data-img-txt="${imgId}"]`);
//         if (!imgTop) {
//             return; // weird
//         }
//         imgTop.classList.remove("bloom-hideSliderImage");
//         setTimeout(() => {
//             if (!showARandomWord(page, true)) {
//                 showCorrectOrWrongItems(page, true);
//             }
//         }, 1000); // should roughly correspond to the css transition showing the item
//     } else {
//         showCorrectOrWrongItems(page, false);
//     }
// };

// function setupSliderImageEvents(page: HTMLElement) {
//     const slider = page.getElementsByClassName("bloom-activity-slider")[0];
//     if (!slider) {
//         return; // panic?
//     }
//     const sliderImages = Array.from(slider.getElementsByTagName("img"));
//     sliderImages.forEach((img: HTMLElement) => {
//         img.addEventListener("click", clickSliderImage);
//     });
// }

// export function setSlideablesVisibility(page: HTMLElement, visible: boolean) {
//     const slideables = Array.from(page.querySelectorAll("[data-img-txt]"));
//     slideables.forEach((elt: HTMLElement) => {
//         if (visible) {
//             elt.classList.remove("bloom-hideSliderImage");
//         } else {
//             elt.classList.add("bloom-hideSliderImage");
//         }
//     });
// }

// function showARandomWord(page: HTMLElement, playAudio: boolean) {
//     const possibleWords = Array.from(page.querySelectorAll("[data-txt-img]"));
//     const targetWords = possibleWords.filter(w => {
//         const imgId = w.getAttribute("data-txt-img");
//         const img = page.querySelector(`[data-img-txt="${imgId}"]`);
//         return img?.classList.contains("bloom-hideSliderImage");
//     });
//     possibleWords.forEach(w => {
//         w.classList.remove("bloom-activeTextBox");
//     });
//     if (targetWords.length === 0) {
//         return false;
//     }

//     const randomIndex = Math.floor(Math.random() * targetWords.length);
//     targetWords[randomIndex].classList.add("bloom-activeTextBox");
//     if (playAudio) {
//         const playables = getAudioSentences([
//             targetWords[randomIndex] as HTMLElement
//         ]);
//         playAllAudio(playables);
//     }
//     return true;
// }
