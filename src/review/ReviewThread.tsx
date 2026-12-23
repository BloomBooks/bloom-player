import React, { useEffect, useState } from "react";
import DeleteIcon from "@material-ui/icons/Delete";
import EditIcon from "@material-ui/icons/Edit";
import { CommentBox, FailedMessage, IHighlighter } from "./CommentBox";
import { draftKeys, IDrafts } from "./reviewDrafts";
import { IReviewComment, IReviewThread, ReviewApi } from "./reviewApi";
import { useReviewStrings } from "./reviewStrings";
import { IReview } from "./useReview";
import { useServerAction } from "./useServerAction";

/** One thread in the comments panel: a comment on a page, the replies, and a box for another. */
export const ReviewThread: React.FunctionComponent<{
    review: IReview;
    drafts: IDrafts;
    thread: IReviewThread;
    pageLabel: string | undefined;
    highlighterFor: (draftKey: string, pageId: string) => IHighlighter;
}> = ({ review, drafts, thread, pageLabel, highlighterFor }) => {
    const t = useReviewStrings();
    const { api, bookInstanceId, putThread } = review;
    const replyKey = draftKeys.reply(bookInstanceId, thread.id);
    const reply = drafts.get(replyKey);
    const showChanged = (changed: IReviewThread | null) =>
        putThread(thread.id, changed);
    const isResolved = !!thread.resolvedAt;
    const { busy, failed, run } = useServerAction();
    return (
        <section className={isResolved ? "resolved" : ""}>
            {(pageLabel || isResolved || thread.claimedByName) && (
                <div className="threadStatus">
                    {pageLabel && <strong>{pageLabel} </strong>}
                    {isResolved && (
                        <span className="resolvedBy">
                            {t("ResolvedBy", "Resolved by {name}", {
                                name: thread.resolvedByName ?? "",
                            })}
                        </span>
                    )}
                    {thread.claimedByName && (
                        <em>
                            {t("BeingWorkedOn", "{name} is working on this", {
                                name: thread.claimedByName,
                            })}
                        </em>
                    )}
                </div>
            )}
            {failed && <FailedMessage />}
            {review.idsOfThreadsWhosePageChanged.indexOf(thread.id) >= 0 && (
                <div className="threadStatus quiet">
                    {t(
                        "PageChanged",
                        "This page has changed since this comment.",
                    )}
                </div>
            )}
            {thread.comments.map((comment, index) => (
                <Comment
                    key={comment.id}
                    api={api}
                    drafts={drafts}
                    editKey={draftKeys.edit(bookInstanceId, comment.id)}
                    showChanged={showChanged}
                    thread={thread}
                    comment={comment}
                    isReply={index > 0}
                >
                    {index === 0 && (
                        <label className="resolve">
                            <input
                                type="checkbox"
                                checked={isResolved}
                                disabled={busy}
                                onChange={() =>
                                    run(() =>
                                        api
                                            .setResolved(thread.id, !isResolved)
                                            .then(showChanged),
                                    )
                                }
                            />
                            {t("Resolved", "Resolved")}
                        </label>
                    )}
                </Comment>
            ))}
            {(!isResolved || reply) && (
                <div className="reply">
                    <CommentBox
                        rows={1}
                        label={t("Reply", "Reply")}
                        buttonLabel={t("Reply", "Reply")}
                        hideButtonsUntilUsed={true}
                        highlighter={highlighterFor(replyKey, thread.pageId)}
                        draft={reply}
                        changeDraft={(changes) => {
                            const changed = { text: "", ...reply, ...changes };
                            if (changed.text === "" && !changed.screenshot) {
                                drafts.remove(replyKey);
                            } else drafts.change(replyKey, changes);
                        }}
                        onSent={() => drafts.remove(replyKey)}
                        send={(content) =>
                            api.reply(thread.id, content).then(showChanged)
                        }
                    />
                </div>
            )}
        </section>
    );
};

/** A comment. Its children are shown on the line with the author's name. */
const Comment: React.FunctionComponent<{
    api: ReviewApi;
    drafts: IDrafts;
    editKey: string; // of the draft that there is while the user edits the comment
    showChanged: (thread: IReviewThread | null) => void;
    thread: IReviewThread;
    comment: IReviewComment;
    isReply: boolean;
}> = ({
    api,
    drafts,
    editKey,
    showChanged,
    thread,
    comment,
    isReply,
    children,
}) => {
    const t = useReviewStrings();
    const edit = drafts.get(editKey);
    const { busy, failed, run } = useServerAction();
    // The server keeps a comment that people have replied to.
    const canDelete = isReply || thread.comments.length === 1;
    return (
        <div className={"comment" + (isReply ? " reply" : "")}>
            <div
                aria-hidden="true"
                className={"avatar" + (comment.authorIsBot ? " bot" : "")}
            >
                {comment.authorName[0]}
            </div>
            <div className="grow">
                <div className="commentTop">
                    <div className="grow">
                        <strong>{comment.authorName}</strong>{" "}
                        <span className="quiet small">
                            {new Date(comment.createdAt).toLocaleString([], {
                                month: "short",
                                day: "numeric",
                                hour: "numeric",
                                minute: "numeric",
                            })}{" "}
                            {comment.editedAt && t("Edited", "(edited)")}
                        </span>
                    </div>
                    {children}
                </div>
                {edit ? (
                    <CommentBox
                        rows={3}
                        takeFocus={true}
                        draft={edit}
                        changeDraft={(changes) =>
                            drafts.change(editKey, changes)
                        }
                        onSent={() => drafts.remove(editKey)}
                        label={t("EditComment", "Edit comment")}
                        buttonLabel={t("Save", "Save")}
                        onCancel={() => drafts.remove(editKey)}
                        send={({ body }) =>
                            api
                                .editComment(thread.id, comment.id, body)
                                .then(showChanged)
                        }
                    />
                ) : (
                    <div className="body">{comment.body}</div>
                )}
                {comment.hasScreenshot && (
                    <Screenshot
                        api={api}
                        threadId={thread.id}
                        commentId={comment.id}
                    />
                )}
                {failed && <FailedMessage />}
                {comment.isMine && !edit && (
                    <div className="commentButtons">
                        <button
                            className="iconButton"
                            title={t("Edit", "Edit")}
                            aria-label={t("Edit", "Edit")}
                            disabled={busy}
                            onClick={() =>
                                drafts.change(editKey, { text: comment.body })
                            }
                        >
                            <EditIcon fontSize="small" />
                        </button>
                        {canDelete && (
                            <button
                                className="iconButton"
                                title={t("Delete", "Delete")}
                                aria-label={t("Delete", "Delete")}
                                disabled={busy}
                                onClick={() =>
                                    run(() =>
                                        api
                                            .deleteComment(
                                                thread.id,
                                                comment.id,
                                            )
                                            .then(showChanged),
                                    )
                                }
                            >
                                <DeleteIcon fontSize="small" />
                            </button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

/** The picture that came with a comment. A click opens it at full size in a new tab. */
const Screenshot: React.FunctionComponent<{
    api: ReviewApi;
    threadId: string;
    commentId: string;
}> = ({ api, threadId, commentId }) => {
    const t = useReviewStrings();
    const [url, setUrl] = useState<string>();
    // An <img> cannot send the user's token, so we get the picture ourselves.
    useEffect(() => {
        let objectUrl: string | undefined;
        let isCurrent = true;
        api.getScreenshot(threadId, commentId).then(
            (picture) => {
                if (!isCurrent) return;
                objectUrl = URL.createObjectURL(picture);
                setUrl(objectUrl);
            },
            (error) => console.log(`Could not get a picture: ${error}`),
        );
        return () => {
            isCurrent = false;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [api, threadId, commentId]);
    return url ? (
        <a href={url} target="_blank" rel="noreferrer">
            <img src={url} alt={t("Picture", "The page, with highlighting")} />
        </a>
    ) : null;
};
