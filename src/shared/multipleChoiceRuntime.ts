// The part of playing a Multiple Choice game page that the drag games do not have: the reader taps
// canvas elements (the choices) to select them, and then taps Check, Try Again and Show Answer, as
// in the drag games.
//
// prepareActivity() and undoPrepareActivity() in dragActivityRuntime.ts call
// prepareMultipleChoice() and undoPrepareMultipleChoice() on every page, and its Check, Try Again
// and Show Answer handlers ask this file whether the selection is right, clear it, and select the
// right answers. So a host (Bloom Player, or Bloom desktop's Play tab) plays a Multiple Choice page
// with the same two calls as any other game page, and the page's settings (gamePageSettings.ts) work
// as they do on the drag games.
//
// The markup:
// - the page has data-activity="multiple-choice";
// - data-choice-mode on the page is "single" (selecting a choice deselects the others) or
//   "multiple" (any number may be selected). Absent means single;
// - data-show-choice-markers on the page is "false" when the choices show no radio button or
//   checkbox (the CSS in Bloom's Games.less draws those);
// - a choice is a canvas element with the class game-choice; a right answer also has
//   game-choice-correct;
// - during play a selected choice has game-choice-selected. Play adds it;
//   undoPrepareMultipleChoice removes it, and it must never be saved.
//
// On a page whose settings have showCheckButton false, there is no Check: each tap on a choice is an answer.
// A right choice then stays selected, and a wrong one gets game-choice-wrong, which is also only for play.

// The data-activity of a Multiple Choice page.
import { isResultShowing } from "./resultScreen";

export const kMultipleChoiceActivity = "multiple-choice";
export const kSelectedChoiceClass = "game-choice-selected";
export const kWrongChoiceClass = "game-choice-wrong";
const kChoiceClass = "game-choice";
const kCorrectChoiceClass = "game-choice-correct";

export function isMultipleChoicePage(page: HTMLElement): boolean {
    return page.getAttribute("data-activity") === kMultipleChoiceActivity;
}

export function getChoices(page: HTMLElement): HTMLElement[] {
    return Array.from(page.querySelectorAll<HTMLElement>(`.${kChoiceClass}`));
}

/**
 * True if the choices that are selected are exactly the ones that are right answers: no right
 * answer missed, and no wrong one selected.
 */
export function isSelectionCorrect(page: HTMLElement): boolean {
    return getChoices(page).every(
        (choice) =>
            choice.classList.contains(kSelectedChoiceClass) ===
            choice.classList.contains(kCorrectChoiceClass),
    );
}

/** Whether the reader has selected any choice. */
export function isAnyChoiceSelected(page: HTMLElement): boolean {
    return getChoices(page).some((choice) =>
        choice.classList.contains(kSelectedChoiceClass),
    );
}

/** Deselects every choice on the page, and takes away the marks of wrong answers. */
export function clearSelection(page: HTMLElement): void {
    getChoices(page).forEach((choice) =>
        choice.classList.remove(kSelectedChoiceClass, kWrongChoiceClass),
    );
}

/**
 * On a page without Check, marks the choice that the reader tapped as right or wrong. Returns whether it is
 * right, whether the reader had tapped it before, and whether every right answer has now been found.
 */
export function markTappedChoice(
    page: HTMLElement,
    choice: HTMLElement,
): { isRight: boolean; isRepeated: boolean; areAllFound: boolean } {
    const isRight = choice.classList.contains(kCorrectChoiceClass);
    const mark = isRight ? kSelectedChoiceClass : kWrongChoiceClass;
    const isRepeated = choice.classList.contains(mark);
    choice.classList.add(mark);
    return { isRight, isRepeated, areAllFound: isSelectionCorrect(page) };
}

/**
 * What Show Answer does to the choices: selects exactly the right answers. Returns the videos
 * among them, in document order.
 */
export function selectRightAnswers(page: HTMLElement): HTMLVideoElement[] {
    getChoices(page).forEach((choice) =>
        choice.classList.toggle(
            kSelectedChoiceClass,
            choice.classList.contains(kCorrectChoiceClass),
        ),
    );
    return Array.from(
        page.querySelectorAll<HTMLVideoElement>(
            `.${kCorrectChoiceClass} video`,
        ),
    );
}

// Hears whenever the reader selects or deselects a choice.
let reportSelectionChange: (page: HTMLElement) => void = () => {};
// On a page without Check, hears of each tap on a choice, which then is an answer and selects nothing.
let answerWithChoice:
    | ((page: HTMLElement, choice: HTMLElement) => void)
    | undefined;

/**
 * Lets the reader select the page's choices, starting with none selected. Does nothing on a page
 * with no choices. selectionChanged hears of each choice that the reader selects or deselects. Given
 * choiceTapped, a tap selects nothing, and choiceTapped answers it.
 */
export function prepareMultipleChoice(
    page: HTMLElement,
    selectionChanged: (page: HTMLElement) => void = () => {},
    choiceTapped?: (page: HTMLElement, choice: HTMLElement) => void,
): void {
    reportSelectionChange = selectionChanged;
    answerWithChoice = choiceTapped;
    clearSelection(page);
    getChoices(page).forEach((choice) => {
        choice.addEventListener("pointerdown", handleChoicePointerDown);
        choice.addEventListener("click", handleChoiceClickOnTheWayDown, {
            capture: true,
        });
        choice.addEventListener("click", handleChoiceClick);
    });
}

/**
 * Undoes prepareMultipleChoice(). Safe on a page that was never prepared, and works on a detached
 * copy of the page (which has none of the listeners): on a copy it removes only the selection.
 */
export function undoPrepareMultipleChoice(page: HTMLElement): void {
    getChoices(page).forEach((choice) => {
        choice.removeEventListener("pointerdown", handleChoicePointerDown);
        choice.removeEventListener("click", handleChoiceClickOnTheWayDown, {
            capture: true,
        });
        choice.removeEventListener("click", handleChoiceClick);
    });
    clearSelection(page);
}

// What a tap on a choice does to the selection. In multiple mode it toggles the choice. In single
// mode it selects the choice and deselects every other one; like a radio button, tapping the
// selected choice again leaves it selected.
function tapChoice(page: HTMLElement, choice: HTMLElement): void {
    if (page.getAttribute("data-choice-mode") === "multiple") {
        choice.classList.toggle(kSelectedChoiceClass);
        return;
    }
    getChoices(page).forEach((other) =>
        other.classList.toggle(kSelectedChoiceClass, other === choice),
    );
}

// Whether the choices on the page show a radio button or checkbox.
function areChoiceMarkersShown(page: HTMLElement): boolean {
    return page.getAttribute("data-show-choice-markers") !== "false";
}

// True if the event happened on the video inside a choice, rather than on the choice itself
// (which includes its marker, drawn as a pseudo-element of the choice).
function isOnVideo(e: Event): boolean {
    return !!(e.target as Element).closest(".bloom-videoContainer, video");
}

// Stop a press on a choice from selecting its text, focusing it, or starting the browser's own
// drag of its picture. A press on a video is left alone, so the video's own handling can play it.
function handleChoicePointerDown(e: PointerEvent): void {
    if (!isOnVideo(e)) {
        e.preventDefault();
    }
}

// A tap on a choice selects or deselects it (see tapChoice).
// A video choice: a tap on the video plays it, as on any game page, and when the choices show
// markers, it leaves the selection alone, so the reader can watch a choice without choosing it.
// The reader selects it by tapping its radio button or checkbox. When the choices show no
// markers, a tap on the video both plays it and selects it, since there is nothing else to tap;
// handleChoiceClickOnTheWayDown does that.
function handleChoiceClick(e: MouseEvent): void {
    const choice = e.currentTarget as HTMLElement;
    if (isOnVideo(e)) {
        // handleChoiceClickOnTheWayDown has already answered a tap that selects the choice.
        if (!areChoiceMarkersShown(getPageOf(choice))) {
            e.stopPropagation();
        }
        return;
    }
    selectOrDeselect(choice);
    // In Bloom Player, a click that reaches the page toggles between full screen and showing
    // the toolbars.
    e.stopPropagation();
}

// A tap on the video of a choice that shows no marker selects the choice. This listens in the
// capture phase, on the way down to the video, because the video's own click handler, which plays
// it, may stop the click there (handleVideoClick in Bloom's bloomVideo.ts does), so
// handleChoiceClick would never hear it. The click goes on down to the video, which plays.
// A tap on one of Bloom Player's Play and Replay buttons, which sit over the video, may choose the
// answer but never un-chooses it: in multiple mode the reader may only want to watch it again.
function handleChoiceClickOnTheWayDown(e: MouseEvent): void {
    const choice = e.currentTarget as HTMLElement;
    if (!isOnVideo(e) || areChoiceMarkersShown(getPageOf(choice))) {
        return;
    }
    if (
        isOnPlaybackButton(e) &&
        (choice.classList.contains(kSelectedChoiceClass) ||
            choice.classList.contains(kWrongChoiceClass))
    ) {
        return;
    }
    selectOrDeselect(choice);
}

// True if the event happened on a Play or Replay button that Bloom Player puts over a video
// (video.ts).
function isOnPlaybackButton(e: Event): boolean {
    return !!(e.target as Element).closest(".videoControlContainer");
}

// What a tap on a choice does, unless the answer has been checked or shown, when Try Again starts
// over.
function selectOrDeselect(choice: HTMLElement): void {
    const page = getPageOf(choice);
    if (isResultShowing(page)) return;
    if (answerWithChoice) {
        answerWithChoice(page, choice);
        return;
    }
    tapChoice(page, choice);
    reportSelectionChange(page);
}

function getPageOf(choice: HTMLElement): HTMLElement {
    return choice.closest(".bloom-page") as HTMLElement;
}
