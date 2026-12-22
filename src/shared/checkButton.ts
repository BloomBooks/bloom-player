// Whether the player can press a game page's Check button. A page that shows no Check button is left
// alone. This is shared with Bloom.

const getCheckButtons = (page: HTMLElement) =>
    Array.from(page.querySelectorAll<HTMLButtonElement>(".check-button"));

// Enables Check, or makes it dim and unable to be pressed.
export function setCheckButtonEnabled(page: HTMLElement, isEnabled: boolean) {
    getCheckButtons(page).forEach((check) => {
        if (check.disabled === !isEnabled) return;
        check.disabled = !isEnabled;
        check.style.opacity = isEnabled ? "" : "0.4";
        // Leave no empty attribute where the author had none.
        if (!check.getAttribute("style")) check.removeAttribute("style");
    });
}
