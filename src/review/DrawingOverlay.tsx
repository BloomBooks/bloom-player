import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
    getPageBox,
    IBox,
    IMark,
    IPoint,
    kHighlighterColor,
    kToolNames,
    kTools,
    marksPath,
    shapeOf,
    takePictureWithMarks,
    Tool,
} from "./drawing";
import { useReviewStrings } from "./reviewStrings";

/** The mark after the pointer has moved to this point. */
function extend({ tool, points }: IMark, point: IPoint): IMark {
    return {
        tool,
        points: [...(kTools[tool].isFreehand ? points : [points[0]]), point],
    };
}

/** Whether this is a box or an arrow that is too small to be meant. */
function isStrayTap({ tool, points }: IMark, box: IBox): boolean {
    if (kTools[tool].isFreehand) return false;
    const [start, end = start] = points;
    return (
        Math.abs(end.x - start.x) * box.width < 5 &&
        Math.abs(end.y - start.y) * box.height < 5
    );
}

/**
 * Covers the book so that someone can draw on the page. The book gets no clicks meanwhile, so a
 * game stays as it is.
 */
export const DrawingOverlay: React.FunctionComponent<{
    pageId: string;
    tool: Tool;
    onDone: (picture: string) => void;
    onCancel: () => void;
    /** Given a function that does what Done does, for when the user sends the comment without
     * pressing Done. Its promise fails if the picture cannot be made. */
    finishRef: React.MutableRefObject<
        (() => Promise<string | undefined>) | undefined
    >;
}> = (props) => {
    const t = useReviewStrings();
    const [marks, setMarks] = useState<IMark[]>([]);
    const isDrawing = useRef(false);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const root = useRef<HTMLDivElement>(null);
    // For the Escape key, also after the user has pressed another tool's button. These are layout
    // effects so that they are done when the click on a tool is, before the next key.
    useLayoutEffect(() => root.current?.focus(), [props.tool]);
    useLayoutEffect(() => {
        // A key that is pressed when nothing here has the focus must not turn the page.
        const keepOnPage = (e: KeyboardEvent) => {
            const isHere = (e.target as Element).closest?.(
                "#reviewPanel, .drawingOverlay",
            );
            if (!isHere) e.stopPropagation();
        };
        window.addEventListener("keydown", keepOnPage, { capture: true });
        return () =>
            window.removeEventListener("keydown", keepOnPage, {
                capture: true,
            });
    }, []);

    // The page's place in the window. The player takes a moment to fit it to a new window size.
    const [box, setBox] = useState(() => getPageBox(props.pageId));
    const shapeWhenDrawn = useRef(0);
    useEffect(() => {
        let timers: number[] = [];
        const onResize = () => {
            timers.forEach(window.clearTimeout);
            timers = [0, 150, 600].map((delay) =>
                window.setTimeout(
                    () => setBox((old) => getPageBox(props.pageId) ?? old),
                    delay,
                ),
            );
        };
        window.addEventListener("resize", onResize);
        return () => {
            timers.forEach(window.clearTimeout);
            window.removeEventListener("resize", onResize);
        };
    }, [props.pageId]);
    const pointOf = (e: React.PointerEvent, box: IBox) => ({
        x: (e.clientX - box.left) / box.width,
        y: (e.clientY - box.top) / box.height,
    });

    const stop = () => {
        if (!isDrawing.current || !box) return;
        isDrawing.current = false;
        setMarks((old) =>
            isStrayTap(old[old.length - 1], box) ? old.slice(0, -1) : old,
        );
    };
    const finish = (): Promise<string | undefined> => {
        if (marks.length === 0) {
            props.onCancel();
            return Promise.resolve(undefined);
        }
        setBusy(true);
        setFailed(false);
        return takePictureWithMarks(
            props.pageId,
            marks,
            shapeWhenDrawn.current,
        ).then(
            (picture) => {
                props.onDone(picture);
                return picture;
            },
            (error) => {
                console.log(`Could not take a picture of the page: ${error}`);
                setFailed(true);
                setBusy(false);
                throw error;
            },
        );
    };
    const { finishRef } = props;
    useEffect(() => {
        finishRef.current = finish;
        return () => {
            finishRef.current = undefined;
        };
    });

    return (
        <div
            ref={root}
            className="drawingOverlay"
            tabIndex={-1}
            role="dialog"
            aria-label={t("Drawing", "Drawing on the page")}
            // A frame around the book, since it does not answer to taps meanwhile.
            style={{ boxShadow: `inset 0 0 0 5px ${kHighlighterColor}` }}
            onKeyDown={(e) => {
                if (e.key === "Escape") props.onCancel();
            }}
        >
            {/* This starts at the window's top left corner, so its coordinates are the window's. */}
            <svg
                onPointerDown={(e) => {
                    const box = getPageBox(props.pageId);
                    if (busy || !box || e.button !== 0) return;
                    setBox(box);
                    if (marks.length === 0) {
                        shapeWhenDrawn.current = shapeOf(box);
                    }
                    e.currentTarget.setPointerCapture(e.pointerId);
                    isDrawing.current = true;
                    const point = pointOf(e, box);
                    setMarks((old) => [
                        ...old,
                        { tool: props.tool, points: [point] },
                    ]);
                }}
                onPointerMove={(e) => {
                    if (!isDrawing.current || !box) return;
                    const point = pointOf(e, box);
                    setMarks((old) => [
                        ...old.slice(0, -1),
                        extend(old[old.length - 1], point),
                    ]);
                }}
                onPointerUp={stop}
                onPointerCancel={stop}
            >
                {box &&
                    kToolNames.map((tool) => (
                        <path
                            key={tool}
                            d={marksPath(marks, tool, box)}
                            fill="none"
                            stroke={kTools[tool].color}
                            strokeWidth={kTools[tool].width}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            opacity={kTools[tool].opacity}
                        />
                    ))}
            </svg>
            <div className="drawingBar">
                <span
                    className={failed ? "grow" : "grow howTo"}
                    role={failed ? "alert" : undefined}
                >
                    {failed
                        ? t(
                              "PictureFailed",
                              "The picture could not be made. Try again, or cancel and describe it in words.",
                          )
                        : t(
                              "DrawOnPage",
                              "Draw on the page. Press Done or Cancel to go back to the book.",
                          )}
                </span>
                <button
                    disabled={busy || marks.length === 0}
                    onClick={() => setMarks(marks.slice(0, -1))}
                >
                    {t("Undo", "Undo")}
                </button>
                <button disabled={busy} onClick={props.onCancel}>
                    {t("Cancel", "Cancel")}
                </button>
                <button
                    className="main"
                    disabled={busy || marks.length === 0}
                    // The message in this bar has told the user of any failure.
                    onClick={() => finish().catch(() => undefined)}
                >
                    {t("Done", "Done")}
                </button>
            </div>
        </div>
    );
};
