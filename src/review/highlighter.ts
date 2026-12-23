import { domToCanvas } from "modern-screenshot";

// The highlighter that people draw on a page with, and the picture of the page that it makes.

export interface IPoint {
    x: number;
    y: number;
}
// Each point is a fraction of the page's width and height, because the page can change its size and
// place while someone draws: a phone is turned, or its keyboard opens.
export type Stroke = IPoint[];

// See-through enough to read a misspelled word under it, and strong enough for a circle or an
// arrow to stand out.
export const kHighlighterColor = "rgb(255, 106, 0)";
export const kHighlighterOpacity = 0.6;
export const kHighlighterWidth = 14;

const kMaxPictureSide = 1600;
const kJpegQuality = 0.85;

/**
 * Whether this browser can draw on a page and take its picture. The older ones that the player
 * supports cannot: drawing needs PointerEvent, and modern-screenshot needs the others.
 */
export function canHighlight(): boolean {
    return (
        "PointerEvent" in window &&
        "AbortController" in window &&
        "DOMMatrix" in window &&
        "flatMap" in Array.prototype
    );
}

export interface IBox {
    left: number;
    top: number;
    width: number;
    height: number;
}

function getShownPage(pageId: string): HTMLElement | undefined {
    const page = document.querySelector<HTMLElement>(
        ".swiper-slide-active .bloom-page",
    );
    return page?.id === pageId ? page : undefined;
}

/** Where this page is in the window; undefined when the player no longer shows it. */
export function getPageBox(pageId: string): IBox | undefined {
    return getShownPage(pageId)?.getBoundingClientRect();
}

export function shapeOf(box: IBox): number {
    return box.width / box.height;
}

/**
 * A picture of this page, which the player must be showing, with these strokes on it, as the data
 * URL of a JPEG. `shapeWhenDrawn` is the page's shape when the drawing began.
 */
export async function takeHighlightedPicture(
    pageId: string,
    strokes: Stroke[],
    shapeWhenDrawn: number,
): Promise<string> {
    const page = getShownPage(pageId);
    if (!page) {
        throw new Error(
            "The player no longer shows the page that was drawn on",
        );
    }
    // The player shrinks or grows the page to fit its window, with a CSS transform.
    const shown = page.getBoundingClientRect();
    // A page that has another layout for a turned phone has its things in other places.
    if (Math.abs(shapeOf(shown) / shapeWhenDrawn - 1) > 0.02) {
        throw new Error("The page has changed its shape since it was drawn on");
    }

    const sharpness = Math.min(
        Math.max(window.devicePixelRatio, 1),
        kMaxPictureSide / Math.max(shown.width, shown.height),
    );
    const picture = await domToCanvas(page, {
        // The size before that transform. The library would otherwise take the size after it, and
        // draw the page in a corner of the picture.
        width: page.offsetWidth,
        height: page.offsetHeight,
        scale: (shown.width / page.offsetWidth) * sharpness,
        backgroundColor: "white",
    });

    // The strokes go on a layer of their own first, so that the color is no stronger where they
    // cross, just as on the screen.
    const layer = document.createElement("canvas");
    layer.width = picture.width;
    layer.height = picture.height;
    const pen = layer.getContext("2d")!;
    const box = { left: 0, top: 0, width: layer.width, height: layer.height };
    pen.strokeStyle = kHighlighterColor;
    pen.lineWidth = kHighlighterWidth * (picture.width / shown.width);
    pen.lineCap = "round";
    pen.lineJoin = "round";
    pen.stroke(new Path2D(strokesPath(strokes, box)));

    const context = picture.getContext("2d")!;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = kHighlighterOpacity;
    context.drawImage(layer, 0, 0);
    return picture.toDataURL("image/jpeg", kJpegQuality);
}

/** The strokes as an SVG path, for a page that is in this box. A single point becomes a dot. */
export function strokesPath(strokes: Stroke[], box: IBox): string {
    const at = (p: IPoint) =>
        `${box.left + p.x * box.width} ${box.top + p.y * box.height}`;
    return strokes
        .map(([start, ...rest]) =>
            [
                `M ${at(start)}`,
                ...(rest.length > 0 ? rest : [start]).map((p) => `L ${at(p)}`),
            ].join(" "),
        )
        .join(" ");
}
