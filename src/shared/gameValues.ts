// Named values that a page shows while the book is played: the score, the number of the round, what the
// round holds, and values that a game's script makes up. This is shared with Bloom.
//
// A text shows a value where its author typed the name in braces: "You got {right} out of {total}".
// Braces with a name that nobody knows stay as they are.
//
// A picture on the canvas is repeated as often as a value says when its element has data-repeat="<name>".
// With data-repeat-of="<name or number>", that many show, and those beyond the first are faded, as in a row of
// stars. The box of the element keeps its size, and the pictures get the size at which the largest number
// that can come up still fits, so that they are the same size in every round.

export type GameValues = {
    // The words or number to show in a text in this language. Undefined: there is no value of that name.
    getText: (name: string, language: string) => string | undefined;
    // The largest that the value gets, on this page. Undefined: not known, or the value is no number.
    getLargest: (name: string) => number | undefined;
};

/** The value of this name, as text. Not what every object has, such as "constructor". */
export const getOwnText = (
    values: Record<string, unknown>,
    name: string,
): string | undefined =>
    Object.prototype.hasOwnProperty.call(values, name)
        ? values[name]?.toString()
        : undefined;

export const kRepeatAttribute = "data-repeat";
export const kRepeatOfAttribute = "data-repeat-of";
const kPicturesClass = "repeated-pictures";
const kStylesId = "repeated-pictures-styles";

// The value that is the whole of which another is a part.
const kWholes: Record<string, string> = {
    right: "total",
    points: "mostPoints",
    round: "rounds",
};

// The text as the author wrote it, for each text that has been filled in.
const authoredTexts = new WeakMap<Text, string>();

// What a repeated image shows in this round in place of its own.
const imagesOfRound = new WeakMap<HTMLElement, string>();

/** Use this image for what the round repeats, or with undefined the page's own. The stars of a score stay. Call showValuesOnPage after it. */
export function setImageOfRound(page: HTMLElement, url: string | undefined) {
    page.querySelectorAll<HTMLElement>(`[${kRepeatAttribute}]`).forEach(
        (element) => {
            if (kWholes[element.getAttribute(kRepeatAttribute)!]) return;
            if (url) imagesOfRound.set(element, url);
            else imagesOfRound.delete(element);
        },
    );
}

/** Show the values in the texts and pictures of the page. It can be called again when they change. */
export function showValuesOnPage(page: HTMLElement, values: GameValues): void {
    page.querySelectorAll<HTMLElement>(".bloom-editable").forEach((box) => {
        const language = box.getAttribute("lang") ?? "";
        const walker = page.ownerDocument.createTreeWalker(box, 4); // 4: NodeFilter.SHOW_TEXT
        while (walker.nextNode()) {
            const node = walker.currentNode as Text;
            const authored = authoredTexts.get(node) ?? node.data;
            if (authored.indexOf("{") < 0) continue;
            authoredTexts.set(node, authored);
            const shown = authored.replace(
                /\{\s*([A-Za-z][A-Za-z0-9]*)\s*\}/g,
                (all, name) => values.getText(name, language) ?? all,
            );
            if (node.data !== shown) node.data = shown;
        }
    });
    page.querySelectorAll<HTMLElement>(`[${kRepeatAttribute}]`).forEach(
        (element) => repeatByValue(element, values),
    );
}

function repeatByValue(element: HTMLElement, values: GameValues): void {
    const getNumber = (name: string) => Number(values.getText(name, "")) || 0;
    const name = element.getAttribute(kRepeatAttribute)!;
    const of = element.getAttribute(kRepeatOfAttribute);
    let count = getNumber(name);
    if (!of) {
        showRepeatedPicture(
            element,
            count,
            undefined,
            Math.max(count, values.getLargest(name) ?? 0),
        );
        return;
    }
    let whole = Number(of);
    if (isNaN(whole)) {
        whole = getNumber(of);
    } else if (kWholes[name]) {
        // Such as 12 right answers of 14, shown as 5 stars. The last star is for all of them, and the first
        // for any.
        const most = getNumber(kWholes[name]);
        const part = most ? Math.floor((count / most) * whole) : 0;
        count = count > 0 ? Math.max(part, 1) : 0;
    }
    showRepeatedPicture(element, count, whole, whole);
}

/**
 * Show the picture of the element this many times in the element's box, with more of them, faded, up to
 * `whole` if that is given. `largest` is the number for which there must be room. Bloom calls this too, for the
 * page being edited. What it adds has the class bloom-ui, so it is not saved.
 */
export function showRepeatedPicture(
    element: HTMLElement,
    count: number,
    whole: number | undefined,
    largest: number,
): void {
    const doc = element.ownerDocument;
    if (!doc.getElementById(kStylesId)) {
        const style = doc.createElement("style");
        style.id = kStylesId;
        // The picture itself is still there, to be chosen, clicked and measured.
        style.textContent =
            `[${kRepeatAttribute}] > .bloom-imageContainer { opacity: 0; }` +
            `.${kPicturesClass} { position: absolute; top: 0; right: 0; bottom: 0; left: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; }` +
            `.${kPicturesClass} > div { display: flex; flex-wrap: wrap; justify-content: center; }` +
            `.${kPicturesClass} > div > div { background: center / contain no-repeat content-box; box-sizing: border-box; }` +
            // The shape of the picture in white with an outline: still to be earned. The first rule is for older browsers.
            `.${kPicturesClass} .faded { filter: grayscale(1) opacity(0.25); }` +
            `.${kPicturesClass} .faded { filter: brightness(0) invert(1) ${["1px 0", "-1px 0", "0 1px", "0 -1px"].map((offset) => `drop-shadow(${offset} 0 color-mix(in srgb, var(--game-text-color, #666) 45%, white))`).join(" ")}; }`;
        doc.head.appendChild(style);
    }
    const width = element.clientWidth;
    const height = element.clientHeight;
    const picture = findPicture(element);
    const shown = element.querySelector<HTMLElement>(
        `:scope > .${kPicturesClass}`,
    );
    // Another value of the page may be the one that changed.
    const isShowing = [count, whole, largest, width, height, picture].join();
    if (shown?.dataset.isShowing === isShowing) return;
    shown?.remove();
    if (!picture || !width || !height || largest < 1) return;

    let size = 0;
    let columns = 1;
    for (let c = 1; c <= largest; c++) {
        const s = Math.min(width / c, height / Math.ceil(largest / c));
        if (s > size) {
            size = s;
            columns = c;
        }
    }
    const pictures = doc.createElement("div");
    pictures.className = `${kPicturesClass} bloom-ui`;
    pictures.dataset.isShowing = isShowing;
    const rows = doc.createElement("div");
    // A little more than the pictures, so that rounding does not push one to the next row.
    rows.style.width = `${columns * size + 0.5}px`;
    for (let i = 0; i < Math.max(count, whole ?? 0); i++) {
        const one = doc.createElement("div");
        one.style.cssText = `width:${size}px;height:${size}px;padding:${size * 0.06}px;`;
        one.style.backgroundImage = picture;
        if (i >= count) one.className = "faded";
        rows.appendChild(one);
    }
    pictures.appendChild(rows);
    element.appendChild(pictures);
}

// The picture, as a CSS background. Publishing makes most pictures a background of their container.
function findPicture(element: HTMLElement): string | undefined {
    const ofRound = imagesOfRound.get(element);
    if (ofRound) return `url("${ofRound}")`;
    const container = element.querySelector<HTMLElement>(
        ":scope > .bloom-imageContainer",
    );
    const img = container?.querySelector("img");
    if (img) return `url("${img.src}")`;
    const background = container?.style.backgroundImage;
    if (background && background !== "none") return background;
    // bloom-player keeps it here until the page is about to show (fixRelativeUrls in bookLoader.ts).
    const awaited = container?.getAttribute("data-background");
    return awaited ? `url("${awaited}")` : undefined;
}
