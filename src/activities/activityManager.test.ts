import { expect, it } from "vitest";
import { ActivityManager } from "./activityManager";

// A Multiple Choice page is a simple activity to play: a click selects a choice while it plays.
function makeChoicePage(): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = `<div class="bloom-page" id="choice-page" data-activity="multiple-choice"
        data-correct-sound="none" data-wrong-sound="none">
            <div class="bloom-canvas-element game-choice"></div>
        </div>`;
    document.body.appendChild(wrapper);
    return wrapper.firstElementChild as HTMLElement;
}

it("stopCurrentActivity ends the play of the page that is showing", () => {
    const manager = new ActivityManager();
    const page = makeChoicePage();
    manager.initializePageHtml("", page, 0);
    manager.showingPage(0, page);
    const isPlaying = () =>
        page.parentElement!.classList.contains("drag-activity-play");
    expect(isPlaying()).toBe(true);

    manager.stopCurrentActivity();

    expect(isPlaying()).toBe(false);
    // Nothing is playing now, so there is nothing more to stop.
    manager.stopCurrentActivity();
});

it("a game page goes in the direction of the language that the reader chooses", () => {
    const manager = new ActivityManager();
    // Nothing is in the document: the player prepares its own copy of each page.
    const page = document.createElement("div");
    page.setAttribute("data-activity", "multiple-choice");
    page.innerHTML = `<div class="bloom-editable bloom-visibility-code-on" lang="fa" dir="rtl"></div>
        <div class="bloom-editable" lang="en"></div>`;
    const isRightToLeft = () => page.classList.contains("game-page-rtl");
    manager.initializePageHtml("", page, 0);
    expect(isRightToLeft()).toBe(true);

    Array.from(page.children).forEach((box) =>
        box.classList.toggle("bloom-visibility-code-on"),
    );
    manager.initializePageHtml("", page, 0);
    expect(isRightToLeft()).toBe(false);
});
