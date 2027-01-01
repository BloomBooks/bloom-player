// The button of a game page that is the next thing to press can ask for attention: Next, after each round and when the page is finished, or Play again where there is no page to go on to. The page says so with
// data-next-button-animation, whose value is one of the movements of getAttention.ts. This is shared with Bloom.
//
// It starts almost at once, also during the sound of a right or wrong answer. It rests while something speaks or a video plays, so as not to draw the reader
// away from that. gamePagePlay.ts calls it only when a round or the page is finished, so nothing asks for attention while the reader still has something to do there.

import { startMoving } from "./getAttention";

export const kNextButtonAnimationAttribute = "data-next-button-animation";

// On an audio element that plays a short sound, such as the one of a right answer: the button moves during it.
export const kSoundEffectAttribute = "data-sound-effect";

const kLookMs = 200;
// How long there must be silence after something spoke. There are gaps between the sentences of a narration.
const kSilenceMs = 800;

// Background music goes on for as long as the page shows (music.ts starts it again at its end), and so does a video that loops.
const isAnythingToFollow = (doc: Document): boolean =>
    Array.from(doc.querySelectorAll<HTMLMediaElement>("audio, video")).some(
        (media) =>
            !media.paused &&
            !media.ended &&
            !media.loop &&
            media.id !== "music-player" &&
            !media.hasAttribute(kSoundEffectAttribute),
    );

// Moves the button whenever there is nothing else to follow, until it is pressed or goes away.
export function getAttentionWhenQuiet(page: HTMLElement, button: HTMLElement) {
    const way = page.getAttribute(kNextButtonAnimationAttribute);
    if (!way) return;
    let silence = kSilenceMs;
    let stopMoving: (() => void) | undefined;
    const rest = () => {
        stopMoving?.();
        stopMoving = undefined;
    };
    const timer = setInterval(() => {
        if (!button.isConnected) {
            end();
            return;
        }
        if (isAnythingToFollow(page.ownerDocument)) {
            silence = 0;
            rest();
            return;
        }
        silence += kLookMs;
        if (silence >= kSilenceMs) stopMoving ??= startMoving(button, way);
    }, kLookMs);
    const end = () => {
        clearInterval(timer);
        rest();
    };
    button.addEventListener("pointerdown", end, { once: true });
    button.addEventListener("click", end, { once: true });
}
