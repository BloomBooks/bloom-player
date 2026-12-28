import { expect, test } from "@playwright/test";
import { startBookServer } from "./bookServer";
import {
    choosePanelFilter,
    commentButton,
    chooseTool,
    dragOnPage,
    findRedInk,
    finishDrawing,
    FakeReviewServer,
    highlightAcrossPage,
    drawingOverlay,
    lookAtPicture,
    newCommentBox,
    openBookInHost,
    openReviewPanel,
    player,
    reviewPanel,
    reviewThread,
    shownPage,
    takePictureOfShownPage,
    turnToNextPage,
} from "./reviewHelpers";

// Commenting on the pages of a book (src/review).

const kGames = "/testBooks/Bloom 6.6 Games/Bloom 6.6 Games.htm";
const kTwoLanguages = "/testBooks/drag and drop games/index.htm";
const kPictureOnCover =
    "/testBooks/image-description-talking-book/image-description-talking-book.htm";
const kLogin = {
    sessionToken: "a-token",
    email: "reviewer@example.com",
    parseEnvironment: "dev",
};
const kOtherPage = { pageId: "a-later-page", pageNumber: "9" };

test("someone comments, highlights, replies, edits, resolves and deletes", async ({
    page,
}) => {
    const server = await FakeReviewServer.install(page);
    await openBookInHost(page, kGames, kLogin);
    await expect(commentButton(page)).toBeVisible();
    // Nothing is unresolved, so the panel waits to be asked for.
    await expect(reviewPanel(page)).toBeHidden();
    await turnToNextPage(page);
    const pageId = await shownPage(page).getAttribute("id");

    await openReviewPanel(page);
    await expect(newCommentBox(page)).toBeFocused();
    // Elsewhere in the player, the space bar is Play and Pause.
    await page.keyboard.type("A misspelled word");
    await expect(newCommentBox(page)).toHaveValue("A misspelled word");
    const pageAsShown = await takePictureOfShownPage(page);
    await highlightAcrossPage(page);
    await finishDrawing(page);
    // Turning the page while writing leaves the comment about the page it was begun on.
    await turnToNextPage(page);
    await newCommentBox(page).press("Enter");
    // The panel now shows the other page's comments.
    await reviewPanel(page).getByRole("button", { name: "All pages" }).click();
    const thread = reviewThread(page, "A misspelled word");
    await expect(thread.getByRole("img")).toBeVisible();
    await expect(newCommentBox(page)).toHaveValue("");

    const sent = server.posts[0].body;
    expect(server.tokenSent).toBe("a-token");
    expect(sent.pageId).toBe(pageId);
    expect(sent.pageNumber).toBe("1");
    expect(sent.languageTag).toBe("en");
    expect(sent.playerVersion).toMatch(/^\d+\./);
    expect(sent.playerSize).toBe("1280x720");
    expect(sent.pageHtml).toContain(`id="${pageId}"`);
    // The picture has everything where the page has it, and see-through orange where the line was
    // drawn, across the middle.
    const picture = await lookAtPicture(page, sent.screenshot);
    const original = await lookAtPicture(page, pageAsShown);
    // The color of the page itself.
    original.background.forEach((value, i) =>
        expect(Math.abs(picture.background[i] - value)).toBeLessThan(6),
    );
    expect(original.contentBox[2]).toBeGreaterThan(original.contentBox[0]);
    original.contentBox.forEach((edge, i) =>
        expect(Math.abs(picture.contentBox[i] - edge)).toBeLessThan(0.02),
    );
    const orange = [255, 106, 0];
    picture.middle.forEach((value, i) =>
        expect(
            Math.abs(value - (0.4 * original.middle[i] + 0.6 * orange[i])),
        ).toBeLessThan(15),
    );

    const replyBox = thread.getByRole("textbox", { name: "Reply" });
    await replyBox.fill("In two places");
    await replyBox.press("Enter");
    // A textarea's text is part of the thread's text, so the thread contains "In two places" from
    // the moment it is typed. The reply gets an Edit button of its own once the server has taken it.
    await expect(thread.getByRole("button", { name: "Edit" })).toHaveCount(2);
    await expect(thread).toContainText("In two places");

    // `thread` finds the thread by the first comment's body, "A misspelled word", which an open
    // edit box replaces, so the test edits the reply, the last comment.
    await thread.getByRole("button", { name: "Edit" }).last().click();
    const editBox = thread.getByRole("textbox", { name: "Edit comment" });
    await editBox.fill("In three places");
    await thread.getByRole("button", { name: "Save" }).click();
    // The edit box holds "In three places", so the thread contains it before the server has taken
    // the change; the box goes once the server has.
    await expect(editBox).toBeHidden();
    await expect(thread).toContainText("In three places");
    await expect(thread).toContainText("(edited)");

    // The comment that started the thread has a reply, so only the reply can be deleted.
    const deleteButton = thread.getByRole("button", { name: "Delete" });
    await expect(deleteButton).toHaveCount(1);
    await deleteButton.click();
    await expect(thread).not.toContainText("In three places");

    const resolved = thread.getByRole("checkbox", { name: "Resolved" });
    await expect(resolved).not.toBeChecked();
    await resolved.click();
    await expect(thread).toBeHidden();
    await choosePanelFilter(page, "Resolved");
    await expect(thread).toContainText("Resolved by reviewer");
    await expect(resolved).toBeChecked();
    await resolved.click();
    await choosePanelFilter(page, "Unresolved");
    await expect(thread).toBeVisible();

    await deleteButton.click();
    await expect(thread).toBeHidden();
    expect(server.threads).toEqual([]);
});

test("a box, an arrow and a pen line go in one picture, and Undo takes the last one away", async ({
    page,
}) => {
    const server = await FakeReviewServer.install(page);
    await openBookInHost(page, kGames, kLogin);
    await openReviewPanel(page);
    await chooseTool(page, "Draw a box on the page");
    await dragOnPage(page, [0.1, 0.4], [0.3, 0.8]);
    await chooseTool(page, "Draw an arrow on the page");
    await dragOnPage(page, [0.4, 0.6], [0.6, 0.6]);
    await chooseTool(page, "Draw on the page");
    await dragOnPage(page, [0.7, 0.5], [0.9, 0.5]);
    await dragOnPage(page, [0.5, 0.2], [0.5, 0.2]); // a dot
    await dragOnPage(page, [0.7, 0.9], [0.9, 0.9]);
    await drawingOverlay(page).getByRole("button", { name: "Undo" }).click();
    // A tap with the arrow draws nothing, so there is nothing of it to undo or to see.
    await chooseTool(page, "Draw an arrow on the page");
    await dragOnPage(page, [0.8, 0.3], [0.8, 0.3]);
    await finishDrawing(page);
    await newCommentBox(page).fill("Look here");
    await newCommentBox(page).press("Enter");
    await expect.poll(() => server.posts.length).toBe(1);

    const picture = server.posts[0].body.screenshot;
    const inked: [number, number][] = [
        [0.1, 0.6], // the box's sides
        [0.3, 0.6],
        [0.2, 0.4],
        [0.2, 0.8],
        [0.5, 0.6], // the arrow
        [0.8, 0.5], // the line
        [0.5, 0.2], // the dot
    ];
    const clear: [number, number][] = [
        [0.2, 0.6], // inside the box
        [0.8, 0.9], // the line that was undone
        [0.8, 0.3], // the tap
    ];
    expect(await findRedInk(page, picture, inked)).toEqual(
        inked.map(() => true),
    );
    expect(await findRedInk(page, picture, clear)).toEqual(
        clear.map(() => false),
    );
});

test("the picture of a colored cover has its color", async ({ page }) => {
    const server = await FakeReviewServer.install(page);
    await openBookInHost(page, kGames, kLogin);
    const cover = await lookAtPicture(page, await takePictureOfShownPage(page));
    expect(Math.min(...cover.background)).toBeLessThan(200);
    await openReviewPanel(page);
    await highlightAcrossPage(page);
    await newCommentBox(page).fill("Too green");
    await newCommentBox(page).press("Enter");
    await expect.poll(() => server.posts.length).toBe(1);
    const sent = await lookAtPicture(page, server.posts[0].body.screenshot);
    cover.background.forEach((value, i) =>
        expect(Math.abs(sent.background[i] - value)).toBeLessThan(6),
    );
});

test("the picture of a page has the page's images when the book is on another site", async ({
    page,
}) => {
    const books = await startBookServer();
    try {
        await openBookInHost(page, books.url + kPictureOnCover, {
            ...kLogin,
            apiUrl: books.url,
        });
        const shown = await lookAtPicture(
            page,
            await takePictureOfShownPage(page),
        );
        const difference = (a: number[], b: number[]) =>
            Math.max(...a.map((value, i) => Math.abs(value - b[i])));
        // The middle of this cover is in its image.
        expect(difference(shown.middle, shown.background)).toBeGreaterThan(40);
        await openReviewPanel(page);
        await chooseTool(page, "Draw on the page");
        await dragOnPage(page, [0.1, 0.95], [0.2, 0.95]);
        await finishDrawing(page);
        const picture = reviewPanel(page).getByRole("img", {
            name: "The page, with drawing on it",
        });
        const made = await lookAtPicture(
            page,
            (await picture.getAttribute("src"))!,
        );
        expect(difference(made.middle, shown.middle)).toBeLessThan(20);
    } finally {
        books.stop();
    }
});

test("a drawing goes with its comment when the user does not press Done", async ({
    page,
}) => {
    const server = await FakeReviewServer.install(page);
    await openBookInHost(page, kGames, kLogin);
    await openReviewPanel(page);
    await highlightAcrossPage(page);
    await newCommentBox(page).fill("Look here");
    await newCommentBox(page).press("Enter");
    await expect(
        reviewThread(page, "Look here").getByRole("img"),
    ).toBeVisible();
    await expect(drawingOverlay(page)).toBeHidden();
    expect(server.posts[0].body.screenshot).toMatch(/^data:image\/jpeg/);
    await expect(newCommentBox(page)).toHaveValue("");
});

test("what is typed while drawing is kept, and closing the panel keeps the drawing", async ({
    page,
}) => {
    await FakeReviewServer.install(page);
    await openBookInHost(page, kGames, kLogin);
    await openReviewPanel(page);
    await highlightAcrossPage(page);
    await newCommentBox(page).fill("Look here");
    await reviewPanel(page).getByRole("button", { name: "Close" }).click();
    await expect(reviewPanel(page)).toBeHidden();
    await expect(drawingOverlay(page)).toBeHidden();
    await openReviewPanel(page);
    await expect(newCommentBox(page)).toHaveValue("Look here");
    await expect(reviewPanel(page).getByRole("img")).toBeVisible();

    await reviewPanel(page)
        .getByRole("button", { name: "Delete picture" })
        .click();
    await expect(reviewPanel(page).getByRole("img")).toHaveCount(0);
    await expect(newCommentBox(page)).toHaveValue("Look here");
});

test("a comment is not sent without its drawing when the picture cannot be made", async ({
    page,
}) => {
    const server = await FakeReviewServer.install(page);
    await openBookInHost(page, kGames, kLogin);
    await openReviewPanel(page);
    await highlightAcrossPage(page);
    await shownPage(page).evaluate(() => {
        HTMLCanvasElement.prototype.toDataURL = () => {
            throw new Error("no picture");
        };
    });
    await newCommentBox(page).fill("Look here");
    await newCommentBox(page).press("Enter");
    await expect(drawingOverlay(page).getByRole("alert")).toContainText(
        "The picture could not be made",
    );
    await expect(newCommentBox(page)).toHaveValue("Look here");
    expect(server.posts).toEqual([]);
});

test("keys that turn pages do not turn them from the panel, or while drawing", async ({
    page,
}) => {
    await FakeReviewServer.install(page);
    await openBookInHost(page, kGames, kLogin);
    await turnToNextPage(page);
    const pageId = (await shownPage(page).getAttribute("id"))!;
    await openReviewPanel(page);
    await newCommentBox(page).fill("bc");
    await page.keyboard.press("Home");
    await page.keyboard.type("a");
    await expect(newCommentBox(page)).toHaveValue("abc");
    await reviewPanel(page).getByRole("button", { name: "All pages" }).focus();
    for (const key of ["End", "ArrowRight"]) await page.keyboard.press(key);

    await highlightAcrossPage(page);
    for (const key of ["End", "ArrowRight"]) await page.keyboard.press(key);
    // The player makes another page the shown one as soon as it takes such a key.
    expect(await shownPage(page).getAttribute("id")).toBe(pageId);
    // Escape cancels, also after a change of tool.
    await chooseTool(page, "Draw on the page");
    await page.keyboard.press("Escape");
    await expect(drawingOverlay(page)).toBeHidden();
    await highlightAcrossPage(page);
    await drawingOverlay(page).getByRole("button", { name: "Cancel" }).click();
    await turnToNextPage(page);
});

test("an unsent reply survives a page turn and someone else resolving the thread", async ({
    page,
}) => {
    const server = await FakeReviewServer.install(page);
    await openBookInHost(page, kGames, kLogin);
    const thread = server.add(
        {
            pageId: (await shownPage(page).getAttribute("id"))!,
            pageNumber: "",
        },
        "Too fast",
    );
    await openReviewPanel(page);
    const reply = reviewThread(page, "Too fast").getByRole("textbox", {
        name: "Reply",
    });
    await reply.fill("Which part?");
    await turnToNextPage(page);
    await expect(reply).toBeHidden();
    await player(page).locator(".swiper-button-prev").click();
    await expect(reply).toHaveValue("Which part?");

    thread.resolvedAt = "2026-12-22T16:00:00Z";
    thread.resolvedByName = "ana";
    await reviewPanel(page).getByRole("button", { name: "Close" }).click();
    await openReviewPanel(page);
    await expect(reviewThread(page, "Too fast")).toContainText(
        "Resolved by ana",
    );
    await expect(reply).toHaveValue("Which part?");
});

test("an answer that comes after the reader has gone to another book stays out of it", async ({
    page,
}) => {
    const server = await FakeReviewServer.install(page);
    await openBookInHost(
        page,
        "/testBooks/multibook-index/index.htm#653f29c1-665b-4d63-a061-086401abc106",
        kLogin,
    );
    await openReviewPanel(page);
    await newCommentBox(page).fill("About the index");
    const letAnswerGo = server.holdNextPost();
    await newCommentBox(page).press("Enter");
    await expect.poll(() => server.posts.length).toBe(1);
    // The address of this book names a page of it too.
    expect(server.posts[0].body.pageHtml).toContain("another book");
    const firstBook = server.bookAsked;
    server.threads = [];
    // The reader follows a link to another book.
    await player(page)
        .locator(".swiper-slide-active a", { hasText: "Crab Page" })
        .first()
        .click();
    await expect.poll(() => server.bookAsked).not.toBe(firstBook);
    // The host is asked about that book too, by an address from which it can tell that this one
    // came from a link.
    const asked = await page.evaluate(() =>
        ((window as any).__messagesFromPlayer as string[])
            .filter((m) => m.includes('"requestReviewLogin"'))
            .map((m) => JSON.parse(m)),
    );
    expect(asked).toHaveLength(2);
    expect(asked[0].bookUrl).not.toContain("/book/");
    expect(asked[1].bookUrl).toContain(`/book/${asked[1].bookInstanceId}`);
    letAnswerGo();
    await openReviewPanel(page);
    await choosePanelFilter(page, "All");
    await reviewPanel(page).getByRole("button", { name: "All pages" }).click();
    await expect(reviewPanel(page)).toContainText("No comments to show here.");
});

test("someone can draw only on the page that the comment is about, and for one comment at a time", async ({
    page,
}) => {
    const server = await FakeReviewServer.install(page);
    await openBookInHost(page, kGames, kLogin);
    server.add(
        {
            pageId: (await shownPage(page).getAttribute("id"))!,
            pageNumber: "",
        },
        "Too fast",
    );
    await openReviewPanel(page);
    await reviewThread(page, "Too fast")
        .getByRole("textbox", { name: "Reply" })
        .focus();
    const highlighters = reviewPanel(page).getByRole("button", {
        name: "Highlight on the page",
    });
    await expect(highlighters).toHaveCount(2);
    await highlightAcrossPage(page);
    // The reply's tools wait, and the new comment's can be changed for one another.
    await expect(highlighters.first()).toBeDisabled();
    await expect(highlighters.last()).toBeEnabled();
    await drawingOverlay(page).getByRole("button", { name: "Done" }).click();
    await expect(highlighters.last()).toBeEnabled();

    // Something else turns the page while the user draws, so there is no right picture to take.
    await highlightAcrossPage(page);
    await page.evaluate(() =>
        (
            document.getElementById("player") as HTMLIFrameElement
        ).contentWindow!.postMessage(
            JSON.stringify({
                messageType: "control",
                controlAction: "navigate-to-next-page",
            }),
            "*",
        ),
    );
    await page.waitForTimeout(600);
    // Another tool goes on with the same drawing, and does not move it to the page shown now.
    await chooseTool(page, "Draw a box on the page");
    await drawingOverlay(page).getByRole("button", { name: "Done" }).click();
    await expect(drawingOverlay(page).getByRole("alert")).toBeVisible();
    await drawingOverlay(page).getByRole("button", { name: "Cancel" }).click();
    await player(page).locator(".swiper-button-prev").click();
    await expect(highlighters.last()).toBeEnabled();

    // The new comment stays about the page that it was begun on.
    await turnToNextPage(page);
    await expect(highlighters.last()).toBeDisabled();
});

test("a comment that is being sent cannot be changed, even in a panel that was closed and opened", async ({
    page,
}) => {
    const server = await FakeReviewServer.install(page);
    await openBookInHost(page, kGames, kLogin);
    await openReviewPanel(page);
    await newCommentBox(page).fill("Look here");
    const letAnswerGo = server.holdNextPost();
    await newCommentBox(page).press("Enter");
    await reviewPanel(page).getByRole("button", { name: "Close" }).click();
    await openReviewPanel(page);
    await expect(newCommentBox(page)).toHaveValue("Look here");
    await expect(newCommentBox(page)).not.toBeEditable();
    // It was sent at once, and still has its page.
    await expect.poll(() => server.posts.length).toBe(1);
    expect(server.posts[0].body.pageHtml).toContain("bloom-page");
    letAnswerGo();
    await expect(newCommentBox(page)).toHaveValue("");
    await expect(newCommentBox(page)).toBeEditable();
});

test("a drawing stays on what it marks when the window changes its size", async ({
    page,
}) => {
    const server = await FakeReviewServer.install(page);
    await openBookInHost(page, kGames, kLogin);
    await turnToNextPage(page);
    await openReviewPanel(page);
    await highlightAcrossPage(page);
    await page.setViewportSize({ width: 1000, height: 560 });
    await page.waitForTimeout(900);
    await newCommentBox(page).fill("Look here");
    await newCommentBox(page).press("Enter");
    await expect.poll(() => server.posts.length).toBe(1);
    const { middle } = await lookAtPicture(
        page,
        server.posts[0].body.screenshot,
    );
    // Orange, over whatever is in the middle of the page.
    expect(middle[0] - middle[2]).toBeGreaterThan(80);
});

for (const { width, height } of [
    { width: 533, height: 320 },
    { width: 667, height: 375 },
    { width: 360, height: 640 },
])
    test(`existing comments can be read and answered on a phone of ${width}x${height}`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height });
        const server = await FakeReviewServer.install(page);
        server.add(kOtherPage, "Too fast");
        await openBookInHost(page, kGames, kLogin);
        const thread = reviewThread(page, "Too fast");
        const canBeRead = () =>
            expect(thread.getByText("Too fast")).toBeInViewport({ ratio: 1 });
        await canBeRead();
        // It opened by itself. Opening it with the button shows the comments first, too.
        await reviewPanel(page).getByRole("button", { name: "Close" }).click();
        await openReviewPanel(page);
        await canBeRead();

        const panel = (await reviewPanel(page).boundingBox())!;
        const isSideways = width > height;
        expect(panel.x > 0).toBe(isSideways);
        expect(panel.y > 0).toBe(!isSideways);

        const reply = thread.getByRole("textbox", { name: "Reply" });
        await reply.fill("Which part?");
        await reply.press("Enter");
        await expect.poll(() => server.posts.length).toBe(1);
        await newCommentBox(page).fill("Another thing");
        await reviewPanel(page)
            .getByRole("button", { name: "Comment", exact: true })
            .click();
        await expect.poll(() => server.posts.length).toBe(2);
    });

for (const { width, height } of [
    { width: 360, height: 640 },
    { width: 533, height: 320 },
    { width: 520, height: 700 },
])
    test(`a comment with a picture can be sent in a window of ${width}x${height}`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height });
        const server = await FakeReviewServer.install(page);
        await openBookInHost(page, kGames, kLogin);
        await openReviewPanel(page);
        await highlightAcrossPage(page);
        // The bar with Done leaves all of the page free to draw on.
        const bar = (await player(page).locator(".drawingBar").boundingBox())!;
        const book = (await shownPage(page).boundingBox())!;
        expect(bar.y + bar.height).toBeLessThanOrEqual(book.y + 1);
        await finishDrawing(page);
        await newCommentBox(page).fill("Look here");
        const send = reviewPanel(page).getByRole("button", {
            name: "Comment",
            exact: true,
        });
        await send.scrollIntoViewIfNeeded();
        const box = (await send.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(height);
        await send.click();
        await expect.poll(() => server.posts.length).toBe(1);
    });

test("the panel leaves room for all of the bar's buttons on a small phone", async ({
    page,
}) => {
    await page.setViewportSize({ width: 533, height: 320 });
    await FakeReviewServer.install(page);
    // With this one, there are as many as a book with several languages and image descriptions has.
    await openBookInHost(page, kTwoLanguages, kLogin, [
        { id: "extra", iconUrl: "data:," },
    ]);
    await openReviewPanel(page);
    const panel = (await reviewPanel(page).boundingBox())!;
    const buttons = player(page).locator("#control-bar button");
    await expect(buttons).toHaveCount(6);
    let end = 0;
    for (const button of await buttons.all()) {
        const box = (await button.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(end - 1);
        end = box.x + box.width;
    }
    expect(end).toBeLessThanOrEqual(panel.x);
});

test("a comment records the language that the reader chose", async ({
    page,
}) => {
    const server = await FakeReviewServer.install(page);
    await openBookInHost(page, kTwoLanguages, kLogin);
    await player(page).getByRole("button", { name: "Choose Language" }).click();
    await player(page).locator("label", { hasText: "English" }).click();
    await openReviewPanel(page);
    await newCommentBox(page).fill("Odd wording");
    await newCommentBox(page).press("Enter");
    await expect(reviewThread(page, "Odd wording")).toBeVisible();
    expect(server.posts[0].body.languageTag).toBe("en");
});

for (const viewport of [
    { width: 1280, height: 720 },
    { width: 420, height: 800 },
    { width: 533, height: 320 },
])
    test(`unresolved comments open the panel by themselves, clear of the book, at ${viewport.width}x${viewport.height}`, async ({
        page,
    }) => {
        await page.setViewportSize(viewport);
        const server = await FakeReviewServer.install(page);
        server.add(kOtherPage, "Too fast");
        await openBookInHost(page, kGames, kLogin);

        // Only another page has a comment, so the panel shows all pages.
        await expect(reviewThread(page, "Too fast")).toBeVisible();
        await expect(newCommentBox(page)).not.toBeFocused();
        const gap = async () => {
            const book = (await shownPage(page).boundingBox())!;
            const panel = (await reviewPanel(page).boundingBox())!;
            return Math.max(
                panel.x - (book.x + book.width),
                panel.y - (book.y + book.height),
            );
        };
        await expect.poll(gap).toBeGreaterThanOrEqual(-1);
        // The page slider goes across all the space beside or above the panel.
        const slider = (await player(page)
            .locator("#pageNumberControl")
            .boundingBox())!;
        const panel = (await reviewPanel(page).boundingBox())!;
        const isBeside = panel.x > 0;
        expect(slider.x + slider.width).toBeCloseTo(
            (isBeside ? panel.x : viewport.width) - 12,
            0,
        );
        expect(slider.y + slider.height).toBeLessThanOrEqual(
            (isBeside ? viewport.height : panel.y) + 1,
        );

        // Opening and closing the panel leaves the book where it was, and what was typed.
        await turnToNextPage(page);
        const pageId = await shownPage(page).getAttribute("id");
        await newCommentBox(page).fill("Half a thought");
        await reviewPanel(page).getByRole("button", { name: "Close" }).click();
        await expect(reviewPanel(page)).toBeHidden();
        await openReviewPanel(page);
        await expect(newCommentBox(page)).toHaveValue("Half a thought");
        await expect(shownPage(page)).toHaveAttribute("id", pageId!);
    });

test("a thread says when its page has changed and when it is being worked on", async ({
    page,
}) => {
    const server = await FakeReviewServer.install(page);
    server.add({ ...kOtherPage, html: "<div>As it was</div>" }, "Old", {
        claimedByName: "Book worker",
    });
    server.add(kOtherPage, "Unknown");
    await openBookInHost(page, kGames, kLogin);

    const changed = "This page has changed since this comment.";
    await expect(reviewThread(page, "Old")).toContainText(changed);
    await expect(reviewThread(page, "Old")).toContainText(
        "Book worker is working on this",
    );
    await expect(reviewThread(page, "Unknown")).not.toContainText(changed);
});

test("the server is asked for the book by the host's id, or else by its instance id", async ({
    page,
}) => {
    const server = await FakeReviewServer.install(page);
    await openBookInHost(page, kGames, kLogin);
    await expect(commentButton(page)).toBeVisible();
    const bookInstanceId = server.bookAsked;
    expect(bookInstanceId).toMatch(/^[0-9a-f-]{36}$/);

    await openBookInHost(page, kGames, {
        ...kLogin,
        bookInstanceId,
        bookId: "abcde12345",
    });
    await expect(commentButton(page)).toBeVisible();
    expect(server.bookAsked).toBe("abcde12345");

    // The answer about another book is not taken for this one's.
    server.bookAsked = "";
    await openBookInHost(page, kGames, {
        ...kLogin,
        bookInstanceId: "another-book",
        bookId: "abcde12345",
    });
    await turnToNextPage(page);
    await expect(commentButton(page)).toBeHidden();
    expect(server.bookAsked).toBe("");
});

test("there is no button for someone signed out, or whom the server refuses", async ({
    page,
}) => {
    const server = await FakeReviewServer.install(page);
    server.add(kOtherPage, "Private");
    await openBookInHost(page, kGames);
    await turnToNextPage(page);
    await expect(commentButton(page)).toBeHidden();
    expect(server.timesAsked).toBe(0);

    server.refuses = true;
    await openBookInHost(page, kGames, kLogin);
    await expect.poll(() => server.tokenSent).toBe("a-token");
    await turnToNextPage(page);
    await expect(commentButton(page)).toBeHidden();
    await expect(reviewPanel(page)).toBeHidden();
});
