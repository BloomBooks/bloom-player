import { domToCanvas } from "modern-screenshot";

// What people draw on a page, and the picture of the page that it makes.

// A fraction of the page's width and height, because the page can change its size and place while
// someone draws: a phone is turned, or its keyboard opens.
export interface IPoint {
    x: number;
    y: number;
}

export type Tool = "highlighter" | "pen" | "box" | "arrow";
export interface IMark {
    tool: Tool;
    // The start, and then where the pointer went: all of its way for a freehand tool, and for the
    // others only where it is now.
    points: IPoint[];
}

export const kHighlighterColor = "rgb(255, 106, 0)";
const kRedLine = { color: "rgb(225, 0, 0)", width: 5, opacity: 1 };
export const kTools: Record<
    Tool,
    { color: string; width: number; opacity: number; isFreehand: boolean }
> = {
    // See-through enough to read a misspelled word under it.
    highlighter: {
        color: kHighlighterColor,
        width: 14,
        opacity: 0.6,
        isFreehand: true,
    },
    pen: { ...kRedLine, isFreehand: true },
    box: { ...kRedLine, isFreehand: false },
    arrow: { ...kRedLine, isFreehand: false },
};
// In the order that their buttons are in, and that their marks are drawn in: lines go over the
// highlighter.
export const kToolNames: Tool[] = ["highlighter", "pen", "box", "arrow"];
const kArrowHeadLength = 20;

const kMaxPictureSide = 1600;
const kJpegQuality = 0.85;

/**
 * Whether this browser can draw on a page and take its picture. The older ones that the player
 * supports cannot: drawing needs PointerEvent, and modern-screenshot needs the others.
 */
export function canDraw(): boolean {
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
 * A picture of this page, which the player must be showing, with these marks on it, as the data
 * URL of a JPEG. `shapeWhenDrawn` is the page's shape when the drawing began.
 */
export async function takePictureWithMarks(
    pageId: string,
    marks: IMark[],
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
        // Not from the browser's cache. Amazon S3, which has the books of Bloom Library, lets scripts
        // read a file only when the request names its origin. The page's own requests for its images
        // do not, so the library would be refused what the cache has, and leave the images out.
        fetch: { requestInit: { cache: "reload" } },
    });

    const context = picture.getContext("2d")!;
    context.setTransform(1, 0, 0, 1, 0, 0);
    const box = {
        left: 0,
        top: 0,
        width: picture.width,
        height: picture.height,
    };
    const scale = picture.width / shown.width;
    context.lineCap = "round";
    context.lineJoin = "round";
    kToolNames.forEach((tool) => {
        const { color, width, opacity } = kTools[tool];
        context.strokeStyle = color;
        context.globalAlpha = opacity;
        context.lineWidth = width * scale;
        context.stroke(new Path2D(marksPath(marks, tool, box, scale)));
    });
    // A JPEG shows as black what nothing was drawn on. The library's own option for this would replace
    // the color of the page.
    context.globalAlpha = 1;
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "white";
    context.fillRect(0, 0, picture.width, picture.height);
    return picture.toDataURL("image/jpeg", kJpegQuality);
}

/**
 * The marks that this tool made, as an SVG path, for a page that is in this box. They are all in one
 * path, so that a see-through color is no stronger where they cross. `scale` is how much bigger than
 * on the screen things are drawn.
 */
export function marksPath(
    marks: IMark[],
    tool: Tool,
    box: IBox,
    scale = 1,
): string {
    return marks
        .filter((mark) => mark.tool === tool)
        .map(({ points }) => {
            const inBox = points.map((p) => ({
                x: box.left + p.x * box.width,
                y: box.top + p.y * box.height,
            }));
            const start = inBox[0];
            const end = inBox[inBox.length - 1];
            if (tool === "box") {
                return `M ${start.x} ${start.y} H ${end.x} V ${end.y} H ${start.x} Z`;
            }
            return tool === "arrow"
                ? `${line(inBox)} ${arrowHead(start, end, scale)}`
                : line(inBox);
        })
        .join(" ");
}

/** A single point becomes a dot. */
function line([start, ...rest]: IPoint[]): string {
    return [
        `M ${start.x} ${start.y}`,
        ...(rest.length > 0 ? rest : [start]).map((p) => `L ${p.x} ${p.y}`),
    ].join(" ");
}

function arrowHead(start: IPoint, end: IPoint, scale: number): string {
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    const side = (turn: number): IPoint => ({
        x: end.x - kArrowHeadLength * scale * Math.cos(angle + turn),
        y: end.y - kArrowHeadLength * scale * Math.sin(angle + turn),
    });
    return line([side(0.5), end, side(-0.5)]);
}
