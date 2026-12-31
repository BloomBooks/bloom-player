import { getDirectionOfPage } from "./gamePageDirection";
import { readGamePageSettings } from "./gamePageSettings";
import { makeSvgIcon } from "./svgIcon";

// The X in the corner of a game page that keeps the reader until the game is finished. It leaves the game, and
// the host decides where to: the menu that the reader came from, or else the rest of the book. It is at the same
// place on every such page. Bloom shows it on the page being edited too, so that the author keeps the corner clear.

export const kGameExitButtonClass = "game-exit-button";

// Material's "close", in a 24 x 24 box.
const kExitIcon =
    "M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z";

/** Adds the X to a page whose settings ask for it, and takes it off any other. It keeps one that is there. */
export function updateGameExitButton(
    page: HTMLElement,
    label: string,
    leave: () => void,
): void {
    const existing = page.querySelector(`:scope > .${kGameExitButtonClass}`);
    if (!doesPageKeepPlayer(page)) {
        existing?.remove();
        return;
    }
    if (existing) return;
    const button = page.ownerDocument.createElement("button");
    button.type = "button";
    // bloom-ui keeps it out of anything Bloom saves.
    button.className = `${kGameExitButtonClass} bloom-ui`;
    button.setAttribute("aria-label", label);
    // Its look is here because a published book brings its own copy of the games stylesheet. Bloom hides plain
    // buttons on a page. The start is the corner where reading begins.
    const start = getDirectionOfPage(page) === "rtl" ? "right" : "left";
    button.style.cssText =
        `position:absolute;top:8px;${start}:8px;width:44px;height:44px;padding:0;margin:0;` +
        "border:none;border-radius:50%;background:rgba(255,255,255,0.75);cursor:pointer;z-index:20000;";
    button.style.setProperty("display", "flex", "important");
    button.style.alignItems = "center";
    button.style.justifyContent = "center";
    const icon = makeSvgIcon(page.ownerDocument, kExitIcon, 30);
    icon.setAttribute("aria-hidden", "true");
    icon.style.fill = "#6b6b6b";
    button.appendChild(icon);
    button.addEventListener("click", (e) => {
        // In bloom-player, a click would otherwise also toggle the toolbars.
        e.preventDefault();
        e.stopPropagation();
        leave();
    });
    page.appendChild(button);
}

function doesPageKeepPlayer(page: HTMLElement): boolean {
    try {
        return readGamePageSettings(page).keepPlayerOnPageUntilFinished;
    } catch {
        // Whoever plays the page reports settings that cannot be read.
        return false;
    }
}
