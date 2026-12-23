import React, { useState } from "react";
import HighlighterIcon from "@material-ui/icons/BorderColor";
import ArrowIcon from "@material-ui/icons/CallMade";
import PenIcon from "@material-ui/icons/Create";
import BoxIcon from "@material-ui/icons/CropSquare";
import DeleteIcon from "@material-ui/icons/Delete";
import { kToolNames, kTools, Tool } from "./drawing";
import { ICommentContent } from "./reviewApi";
import { IDraft, IDrafts } from "./reviewDrafts";
import { useReviewStrings } from "./reviewStrings";

const kMaxCommentLength = 5000; // the server refuses more

const kToolButtons: Record<
    Tool,
    { Icon: typeof PenIcon; id: string; label: string }
> = {
    highlighter: {
        Icon: HighlighterIcon,
        id: "Highlight",
        label: "Highlight on the page",
    },
    pen: { Icon: PenIcon, id: "Draw", label: "Draw on the page" },
    box: { Icon: BoxIcon, id: "DrawBox", label: "Draw a box on the page" },
    arrow: {
        Icon: ArrowIcon,
        id: "DrawArrow",
        label: "Draw an arrow on the page",
    },
};

/** Draws on the page for one draft. */
export interface IDrawingControl {
    /** What the user is drawing with; undefined when not drawing for this draft. */
    tool: Tool | undefined;
    isAvailable: boolean;
    /** Starts a drawing, or goes on with it using another tool. */
    use: (tool: Tool) => void;
    /** Ends the drawing as its Done button does, and gives the picture, or undefined when nothing
     * was drawn. Fails if the picture cannot be made. */
    finish: () => Promise<string | undefined>;
}

/** Where someone writes a comment. Enter sends it, and Shift+Enter starts a new line. */
export const CommentBox: React.FunctionComponent<{
    label: string;
    showLabel?: boolean;
    rows: number;
    drafts: IDrafts;
    draftKey: string;
    /** What a draft has from its start, besides what the user puts in it. */
    newDraft?: Partial<IDraft>;
    buttonLabel: string;
    hideButtonsUntilUsed?: boolean;
    takeFocus?: boolean;
    /** Without this, the box offers no drawing tools. */
    drawing?: IDrawingControl;
    /** For changing a comment: the box is there for as long as its draft is. */
    isEdit?: boolean;
    send: (content: ICommentContent) => Promise<void>;
    onSent?: () => void;
}> = (props) => {
    const t = useReviewStrings();
    const [wasUsed, setWasUsed] = useState(false);
    const { drafts, draftKey, drawing, isEdit } = props;
    const draft = drafts.get(draftKey);
    const { text, screenshot, sending } = draft ?? { text: "" };
    const changeDraft = (changes: Partial<IDraft>) => {
        const changed = { text, screenshot, ...changes };
        if (changed.text === "" && !changed.screenshot && !isEdit) {
            drafts.remove(draftKey);
        } else {
            drafts.change(
                draftKey,
                draft ? changes : { ...props.newDraft, ...changes },
            );
        }
    };
    const busy = sending === "now";
    const body = text.trim();
    const canSend = body !== "" && !busy;

    const send = () => {
        if (!canSend) return;
        // People press Comment without pressing Done first, and mean the drawing to go with it.
        const finishDrawing = drawing?.finish() ?? Promise.resolve(undefined);
        drafts
            .send(draftKey, () =>
                finishDrawing.then((picture) =>
                    props.send({ body, screenshot: picture ?? screenshot }),
                ),
            )
            .then((wasSent) => {
                if (wasSent) props.onSent?.();
            });
    };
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
                onChange={(e) => changeDraft({ text: e.target.value })}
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
                        alt={t("Picture", "The page, with drawing on it")}
                    />
                    <button
                        title={deletePictureLabel}
                        aria-label={deletePictureLabel}
                        disabled={busy}
                        onClick={() => changeDraft({ screenshot: undefined })}
                    >
                        <DeleteIcon fontSize="small" />
                    </button>
                </div>
            )}
            {sending === "failed" && <FailedMessage />}
            {(!props.hideButtonsUntilUsed || wasUsed || draft) && (
                <div className="boxButtons">
                    {drawing &&
                        kToolNames.map((tool) => {
                            const { Icon, id, label } = kToolButtons[tool];
                            const name = t(id, label);
                            return (
                                <button
                                    key={tool}
                                    className="iconButton tool"
                                    style={
                                        {
                                            "--toolColor": kTools[tool].color,
                                        } as React.CSSProperties
                                    }
                                    disabled={busy || !drawing.isAvailable}
                                    aria-pressed={drawing.tool === tool}
                                    onClick={() => drawing.use(tool)}
                                    title={name}
                                    aria-label={name}
                                >
                                    <Icon />
                                </button>
                            );
                        })}
                    <span className="grow" />
                    {isEdit && (
                        <button
                            disabled={busy}
                            onClick={() => drafts.remove(draftKey)}
                        >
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
