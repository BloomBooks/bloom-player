// The button of a game page that is the next thing to press can ask for attention: Next, after each round and when the page is finished, or Play again where there is no page to go on to. The page says so with
// data-next-button-animation, whose value is one of the movements of getAttention.ts. This is shared with Bloom.
//
// It waits until everything has ended that the page plays after the answer: a sound, narration, a video. gamePagePlay.ts calls it only when a round or the page is finished, so
// nothing asks for attention while the reader still has something to do there.

import { startMoving } from "./getAttention";

export const kNextButtonAnimationAttribute = "data-next-button-animation";

// How often it looks whether something plays, and how long there must be silence. (Narration starts a moment after the sound of a right answer.)
const kLookMs = 200;
const kSilenceMs = 800;

// Music goes on for as long as the page shows, and so does a video that starts again at its end.
const isAnythingPlaying = (doc: Document): boolean =>
    Array.from(doc.querySelectorAll<HTMLMediaElement>("audio, video")).some(
        (media) => !media.paused && !media.ended && !media.loop,
    );

// Moves the button when it is time, until it is pressed or goes away.
export function getAttentionWhenQuiet(page: HTMLElement, button: HTMLElement) {
    const way = page.getAttribute(kNextButtonAnimationAttribute);
    if (!way) return;
    let silence = 0;
    const timer = setInterval(() => {
        if (!button.isConnected) {
            clearInterval(timer);
            return;
        }
        silence = isAnythingPlaying(page.ownerDocument) ? 0 : silence + kLookMs;
        if (silence < kSilenceMs) return;
        clearInterval(timer);
        const stop = startMoving(button, way);
        button.addEventListener("pointerdown", stop, { once: true });
        button.addEventListener("click", stop, { once: true });
    }, kLookMs);
    // Pressed before that.
    button.addEventListener("pointerdown", () => clearInterval(timer), {
        once: true,
    });
    button.addEventListener("click", () => clearInterval(timer), {
        once: true,
    });
}
