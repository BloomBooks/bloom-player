import React, { useState } from "react";
import HighlightIcon from "@material-ui/icons/BorderColor";
import DeleteIcon from "@material-ui/icons/Delete";
import { canHighlight, kHighlighterColor } from "./highlighter";
import { ICommentContent } from "./reviewApi";
import { IDraft } from "./reviewDrafts";
import { useReviewStrings } from "./reviewStrings";
import { useServerAction } from "./useServerAction";

const kMaxCommentLength = 5000; // the server refuses more

/** Draws on the page for one draft. */
export interface IHighlighter {
    isDrawing: boolean;
    canStart: boolean;
    start: () => void;
    /** Ends the drawing as its Done button does, and gives the picture, or undefined when nothing
     * was drawn. Fails if the picture cannot be made. */
    finish: () => Promise<string | undefined>;
}

/** Where someone writes a comment. Enter sends it, and Shift+Enter starts a new line. */
export const CommentBox: React.FunctionComponent<{
    label: string;
    showLabel?: boolean;
    note?: string;
    rows: number;
    draft: IDraft | undefined;
    changeDraft: (changes: Partial<IDraft>) => void;
    buttonLabel: string;
    hideButtonsUntilUsed?: boolean;
    takeFocus?: boolean;
    /** Without this, the box offers no highlighter. */
    highlighter?: IHighlighter;
    onCancel?: () => void;
    send: (content: ICommentContent) => Promise<void>;
    /** The comment is on the server, so its draft can go. */
    onSent: () => void;
}> = (props) => {
    const t = useReviewStrings();
    const [wasUsed, setWasUsed] = useState(false);
    const { busy, failed, run } = useServerAction();
    const { highlighter } = props;
    const { text, screenshot } = props.draft ?? { text: "" };
    const body = text.trim();
    const canSend = body !== "" && !busy;

    const send = () => {
        if (!canSend) return;
        // People press Comment without pressing Done first, and mean the drawing to go with it.
        const finishDrawing = highlighter?.isDrawing
            ? highlighter.finish
            : () => Promise.resolve(undefined);
        run(
            () =>
                finishDrawing().then((picture) =>
                    props.send({ body, screenshot: picture ?? screenshot }),
                ),
            props.onSent,
        );
    };
    const highlightLabel = t("Highlight", "Highlight on the page");
    const deletePictureLabel = t("DeletePicture", "Delete picture");
    return (
        <div onFocus={() => setWasUsed(true)}>
            {props.showLabel && <div className="boxLabel">{props.label}</div>}
            <textarea
                autoFocus={props.takeFocus}
                aria-label={props.label}
                placeholder={props.showLabel ? undefined : props.label}
                rows={props.rows}
                maxLength={kMaxCommentLength}
                value={text}
                readOnly={busy}
                onChange={(e) => props.changeDraft({ text: e.target.value })}
                onKeyDown={(e) => {
                    if (
                        e.key === "Enter" &&
                        !e.shiftKey &&
                        !e.nativeEvent.isComposing
                    ) {
                        e.preventDefault();
                        send();
                    }
                }}
            />
            {screenshot && (
                <div className="draftPicture">
                    <img
                        src={screenshot}
                        alt={t("Picture", "The page, with highlighting")}
                    />
                    <button
                        title={deletePictureLabel}
                        aria-label={deletePictureLabel}
                        disabled={busy}
                        onClick={() =>
                            props.changeDraft({ screenshot: undefined })
                        }
                    >
                        <DeleteIcon fontSize="small" />
                    </button>
                </div>
            )}
            {failed && <FailedMessage />}
            {(!props.hideButtonsUntilUsed || wasUsed || props.draft) && (
                <div className="boxButtons">
                    {highlighter && canHighlight() && (
                        <button
                            className="iconButton"
                            disabled={busy || !highlighter.canStart}
                            onClick={highlighter.start}
                            title={highlightLabel}
                            aria-label={highlightLabel}
                        >
                            <HighlightIcon
                                style={{ color: kHighlighterColor }}
                            />
                        </button>
                    )}
                    <span className="grow quiet">{props.note}</span>
                    {props.onCancel && (
                        <button disabled={busy} onClick={props.onCancel}>
                            {t("Cancel", "Cancel")}
                        </button>
                    )}
                    <button className="main" disabled={!canSend} onClick={send}>
                        {props.buttonLabel}
                    </button>
                </div>
            )}
        </div>
    );
};

export const FailedMessage: React.FunctionComponent = () => {
    const t = useReviewStrings();
    return (
        <div role="alert" className="failed">
            {t("Failed", "That could not be saved. Please try again.")}
        </div>
    );
};
