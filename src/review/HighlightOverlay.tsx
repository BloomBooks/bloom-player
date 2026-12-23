import React, { useEffect, useRef, useState } from "react";
import {
    getPageBox,
    IBox,
    kHighlighterColor,
    kHighlighterOpacity,
    kHighlighterWidth,
    shapeOf,
    Stroke,
    strokesPath,
    takeHighlightedPicture,
} from "./highlighter";
import { useReviewStrings } from "./reviewStrings";

/**
 * Covers the book so that someone can draw on the page. The book gets no clicks meanwhile, so a
 * game stays as it is.
 */
export const HighlightOverlay: React.FunctionComponent<{
    pageId: string;
    onDone: (picture: string) => void;
    onCancel: () => void;
    /** Given a function that does what Done does, for when the user sends the comment without
     * pressing Done. Its promise fails if the picture cannot be made. */
    finishRef: React.MutableRefObject<
        (() => Promise<string | undefined>) | undefined
    >;
}> = (props) => {
    const t = useReviewStrings();
    const [strokes, setStrokes] = useState<Stroke[]>([]);
    const isDrawing = useRef(false);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const root = useRef<HTMLDivElement>(null);
    useEffect(() => {
        root.current?.focus();
        // A key that is pressed when nothing here has the focus must not turn the page.
        const keepOnPage = (e: KeyboardEvent) => {
            const isHere = (e.target as Element).closest?.(
                "#reviewPanel, .highlightOverlay",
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
        isDrawing.current = false;
    };
    const finish = (): Promise<string | undefined> => {
        if (strokes.length === 0) {
            props.onCancel();
            return Promise.resolve(undefined);
        }
        setBusy(true);
        setFailed(false);
        return takeHighlightedPicture(
            props.pageId,
            strokes,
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
            className="highlightOverlay"
            tabIndex={-1}
            role="dialog"
            aria-label={t("Highlight", "Highlight on the page")}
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
                    if (strokes.length === 0) {
                        shapeWhenDrawn.current = shapeOf(box);
                    }
                    e.currentTarget.setPointerCapture(e.pointerId);
                    isDrawing.current = true;
                    const point = pointOf(e, box);
                    setStrokes((old) => [...old, [point]]);
                }}
                onPointerMove={(e) => {
                    if (!isDrawing.current || !box) return;
                    const point = pointOf(e, box);
                    setStrokes((old) => [
                        ...old.slice(0, -1),
                        [...old[old.length - 1], point],
                    ]);
                }}
                onPointerUp={stop}
                onPointerCancel={stop}
            >
                <path
                    d={box ? strokesPath(strokes, box) : ""}
                    fill="none"
                    stroke={kHighlighterColor}
                    strokeWidth={kHighlighterWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={kHighlighterOpacity}
                />
            </svg>
            <div className="highlightBar">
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
                    disabled={busy || strokes.length === 0}
                    onClick={() => setStrokes(strokes.slice(0, -1))}
                >
                    {t("Undo", "Undo")}
                </button>
                <button disabled={busy} onClick={props.onCancel}>
                    {t("Cancel", "Cancel")}
                </button>
                <button
                    className="main"
                    disabled={busy || strokes.length === 0}
                    // The message in this bar has told the user of any failure.
                    onClick={() => finish().catch(() => undefined)}
                >
                    {t("Done", "Done")}
                </button>
            </div>
        </div>
    );
};
