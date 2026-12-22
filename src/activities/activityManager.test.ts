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
