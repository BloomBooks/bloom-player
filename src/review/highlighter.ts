import { domToCanvas } from "modern-screenshot";

// The highlighter that people draw on a page with, and the picture of the page that it makes.

export interface IPoint {
    x: number;
    y: number;
}
export type Stroke = IPoint[]; // in the coordinates of the window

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

/**
 * A picture of this page, which the player must be showing, with these strokes on it, as the data URL of a
 * JPEG.
 */
export async function takeHighlightedPicture(
    pageId: string,
    strokes: Stroke[],
): Promise<string> {
    const page = document.querySelector<HTMLElement>(
        ".swiper-slide-active .bloom-page",
    );
    if (page?.id !== pageId) {
        throw new Error(
            "The player no longer shows the page that was drawn on",
        );
    }

    // The player shrinks or grows the page to fit its window, with a CSS transform.
    const shown = page.getBoundingClientRect();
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
    const scale = picture.width / shown.width;
    pen.scale(scale, scale);
    pen.translate(-shown.left, -shown.top);
    pen.strokeStyle = kHighlighterColor;
    pen.lineWidth = kHighlighterWidth;
    pen.lineCap = "round";
    pen.lineJoin = "round";
    pen.stroke(new Path2D(strokes.map(strokePath).join(" ")));

    const context = picture.getContext("2d")!;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = kHighlighterOpacity;
    context.drawImage(layer, 0, 0);
    return picture.toDataURL("image/jpeg", kJpegQuality);
}

/** The stroke as an SVG path. A single point becomes a dot. */
export function strokePath(stroke: Stroke): string {
    const [start, ...rest] = stroke;
    return (
        `M ${start.x} ${start.y} ` +
        (rest.length > 0 ? rest : [start])
            .map((p) => `L ${p.x} ${p.y}`)
            .join(" ")
    );
}
