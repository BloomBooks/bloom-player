// The sets of images that the Game Media Pages of a book hold, for the rounds of a game to take from. A level names a set by the id of its page, and
// a round names an item of the set, or takes any. The host reads the pages before it takes them out of the book, because readers never see them.

import { shuffleEvenly } from "./optionShuffling";

export const kGameMediaPageClass = "bloom-game-media-page";

// image: a URL. Undefined where the author left it out.
export type GameMediaItem = { id: string; image?: string };

// By the ids of the pages.
let sets: Record<string, GameMediaItem[]> = {};

export function setGameMedia(newSets: Record<string, GameMediaItem[]>) {
    sets = newSets;
}

/** What a Game Media Page holds. getUrl makes a URL of what the page says. */
export function readGameMediaPage(
    page: Element,
    getUrl: (src: string) => string,
): GameMediaItem[] {
    return Array.from(page.querySelectorAll("[data-game-media-id]")).map(
        (cell) => {
            // Publishing makes most images a background. The name of a file can have parentheses.
            const background = /background-image:\s*url\((["']?)(.*?)\1\)/.exec(
                cell
                    .querySelector("[style*='background-image']")
                    ?.getAttribute("style") ?? "",
            )?.[2];
            const src =
                cell.querySelector("img")?.getAttribute("src") ?? background;
            return {
                id: cell.getAttribute("data-game-media-id")!,
                image:
                    src && src.indexOf("placeHolder") < 0
                        ? getUrl(src)
                        : undefined,
            };
        },
    );
}

/**
 * The image for each of these rounds: the one that it names, or any. The rounds that name none share out the images that no
 * round names, each once, and then any images of the set, each once before any comes again. Undefined for a round that keeps
 * the image of the page. `random` gives numbers as Math.random does.
 */
export function chooseImages(
    mediaPage: string | undefined,
    rounds: { media?: string }[],
    random: () => number,
): (string | undefined)[] {
    const items = (sets[mediaPage ?? ""] ?? []).filter((item) => item.image);
    if (!items.length) return rounds.map(() => undefined);
    // Those that a round names come anyway, so any other round takes one of the others first.
    let pool = shuffleEvenly(
        items.filter((item) => !rounds.some((r) => r.media === item.id)),
        random,
    );
    let last: GameMediaItem | undefined;
    return rounds.map((round) => {
        let item = items.find((one) => one.id === round.media);
        if (!item) {
            if (!pool.length) pool = shuffleEvenly(items, random);
            // Not the same one twice in a row.
            const at = pool.length > 1 && pool[0] === last ? 1 : 0;
            item = pool.splice(at, 1)[0];
        }
        last = item;
        return item.image;
    });
}
