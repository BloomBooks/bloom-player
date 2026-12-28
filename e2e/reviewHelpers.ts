import { createHash } from "node:crypto";
import { expect } from "@playwright/test";
import type {
    FrameLocator,
    JSHandle,
    Locator,
    Page,
    Route,
} from "@playwright/test";
import type { IReviewComment, IReviewThread } from "../src/review/reviewApi";

// Driving the comments panel, in a player that a host page embeds and tells who is signed in.
// FakeReviewServer stands in for the Bloom API's reviewComments function.

/** The player, in the host page's iframe. */
export function player(page: Page): FrameLocator {
    return page.frameLocator("#player");
}

export function shownPage(page: Page): Locator {
    return player(page).locator(".swiper-slide-active .bloom-page");
}

/**
 * Open the book in the host page's iframe. When the player asks who is signed in, the host answers
 * with `login`, or with nobody when there is none.
 */
export async function openBookInHost(
    page: Page,
    bookUrl: string,
    login?: Record<string, string>,
    extraButtons: { id: string; iconUrl: string }[] = [],
): Promise<void> {
    // Not host.html, whose own book sometimes asks who is signed in before this one replaces it.
    await page.goto("/analytics-host.html?player=about:blank");
    await page.evaluate(
        ({ bookUrl, login, extraButtons }) => {
            const iframe = document.getElementById(
                "player",
            ) as HTMLIFrameElement;
            document.body.style.margin = "0";
            iframe.style.cssText =
                "display: block; border: 0; width: 100vw; height: 100vh";
            window.addEventListener("message", (event) => {
                if (!String(event.data).includes('"requestReviewLogin"'))
                    return;
                iframe.contentWindow!.postMessage(
                    JSON.stringify({ messageType: "reviewLogin", ...login }),
                    "*",
                );
            });
            iframe.src =
                "/bloomplayer.htm?initiallyShowAppBar=true&allowToggleAppBar=true&useOriginalPageSize=true&centerVertically=false&url=" +
                encodeURIComponent(bookUrl) +
                "&extraButtons=" +
                encodeURIComponent(JSON.stringify(extraButtons));
        },
        { bookUrl, login, extraButtons },
    );
    await expect(shownPage(page)).toBeVisible();
    // Let the player's 500ms startup window pass (see PlayerPage.waitForPlayerToSettle).
    await page.waitForTimeout(800);
}

export async function turnToNextPage(page: Page): Promise<void> {
    const before = await shownPage(page).getAttribute("id");
    await player(page).locator(".swiper-button-next").click();
    await expect(shownPage(page)).not.toHaveAttribute("id", before!);
    // The slide takes 300ms, and a page is only where it seems to be once it stops.
    await page.waitForTimeout(500);
}

type Sent = { path: string; body: any };

export class FakeReviewServer {
    public threads: IReviewThread[] = [];
    /** What the player has posted, in order. */
    public posts: Sent[] = [];
    /** How many times the player has asked for the threads. */
    public timesAsked = 0;
    /** What part of the address names the book, in the latest request. */
    public bookAsked = "";
    /** The session token in the latest request. */
    public tokenSent = "";
    /** Refuse everything, as for someone who may not comment on the book. */
    public refuses = false;
    private idCount = 0;
    private hold: Promise<void> | undefined;

    /** Make the next post wait for its answer until the returned function is called. */
    holdNextPost(): () => void {
        let release = () => {};
        this.hold = new Promise((resolve) => (release = resolve));
        return release;
    }

    static async install(page: Page): Promise<FakeReviewServer> {
        const server = new FakeReviewServer();
        await page.route(
            (url) =>
                url.hostname === "api.bloomlibrary.org" &&
                url.pathname.includes("/reviewComments/"),
            (route) => server.answer(route),
        );
        return server;
    }

    /** Add a thread that is on the server already. */
    add(
        page: { pageId: string; pageNumber: string; html?: string },
        body: string,
        more: Partial<IReviewThread> = {},
    ): IReviewThread {
        const comment = this.newComment(body, "ana");
        const thread: IReviewThread = {
            id: comment.id,
            pageId: page.pageId,
            pageNumber: page.pageNumber,
            pageHtmlSha256: page.html
                ? createHash("sha256").update(page.html, "utf8").digest("hex")
                : null,
            languageTag: "en",
            claimedByName: null,
            resolvedByName: null,
            resolvedAt: null,
            comments: [comment],
            ...more,
        };
        this.threads.push(thread);
        return thread;
    }

    newComment(
        body: string,
        authorName: string,
        more: Partial<IReviewComment> = {},
    ): IReviewComment {
        return {
            id: `comment${++this.idCount}`,
            body,
            hasScreenshot: false,
            authorName,
            authorIsBot: false,
            isMine: false,
            createdAt: "2026-12-22T15:00:00Z",
            editedAt: null,
            ...more,
        };
    }

    private async answer(route: Route) {
        const request = route.request();
        const headers = {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers":
                "authentication-token, content-type",
        };
        if (request.method() === "OPTIONS")
            return route.fulfill({ status: 204, headers });
        const path = new URL(request.url()).pathname.split(
            "/reviewComments/",
        )[1];
        const [book, threadPart, commentPart] = path.split("/");
        this.bookAsked = book;
        this.tokenSent = request.headers()["authentication-token"];
        if (this.refuses) return route.fulfill({ status: 403, headers });
        if (request.method() === "GET" && commentPart) {
            // The picture that came with the comment, as the player sent it.
            const picture = this.posts.find((p) => p.body.screenshot)!.body
                .screenshot as string;
            return route.fulfill({
                headers,
                contentType: "image/jpeg",
                body: Buffer.from(picture.split(",")[1], "base64"),
            });
        }
        if (request.method() === "GET") {
            this.timesAsked++;
            return route.fulfill({ headers, json: { threads: this.threads } });
        }
        const body = request.postDataJSON();
        this.posts.push({ path, body });
        const answer = this.change(threadPart, commentPart, body);
        const { hold } = this;
        this.hold = undefined;
        await hold;
        return route.fulfill({
            headers,
            json: answer,
        });
    }

    private change(
        threadPart: string | undefined,
        commentPart: string | undefined,
        body: any,
    ): IReviewThread | null {
        const newOwnComment = () =>
            this.newComment(body.body, "reviewer", {
                isMine: true,
                hasScreenshot: !!body.screenshot,
            });
        if (!threadPart) {
            const thread = this.add(body, body.body);
            thread.comments = [{ ...newOwnComment(), id: thread.id }];
            return thread;
        }
        const [threadId, action] = threadPart.split(":");
        const thread = this.threads.find((t) => t.id === threadId)!;
        if (commentPart) {
            const [commentId, commentAction] = commentPart.split(":");
            const comment = thread.comments.find((c) => c.id === commentId)!;
            if (commentAction === "edit") {
                comment.body = body.body;
                comment.editedAt = "2026-12-22T16:00:00Z";
            } else {
                thread.comments = thread.comments.filter((c) => c !== comment);
                if (thread.comments.length === 0) {
                    this.threads = this.threads.filter((t) => t !== thread);
                    return null;
                }
            }
        } else if (action) {
            const resolved = action === "resolve";
            thread.resolvedAt = resolved ? "2026-12-22T16:00:00Z" : null;
            thread.resolvedByName = resolved ? "reviewer" : null;
        } else thread.comments.push(newOwnComment());
        return thread;
    }
}

/** The comment button in the player's bar. */
export function commentButton(page: Page): Locator {
    return player(page).locator(".commentButton");
}

export function reviewPanel(page: Page): Locator {
    return player(page).getByRole("complementary", { name: "Comments" });
}

/** The thread in the panel that has a comment with this text in it. A box's text is part of the
 * thread's text, so the thread is found by its comments, and not by what is typed in a box. */
export function reviewThread(page: Page, text: string): Locator {
    return reviewPanel(page)
        .locator("section")
        .filter({
            has: player(page).locator(".comment .body", { hasText: text }),
        });
}

export async function openReviewPanel(page: Page): Promise<void> {
    await commentButton(page).click();
    await expect(reviewPanel(page)).toBeVisible();
}

export function newCommentBox(page: Page): Locator {
    return reviewPanel(page).getByRole("textbox", { name: /^New comment/ });
}

export async function choosePanelFilter(
    page: Page,
    filter: "All" | "Resolved" | "Unresolved",
): Promise<void> {
    await reviewPanel(page)
        .getByRole("combobox", { name: "Which comments to show" })
        .selectOption({ label: filter });
}

export async function finishDrawing(page: Page): Promise<void> {
    await drawingOverlay(page).getByRole("button", { name: "Done" }).click();
    await expect(drawingOverlay(page)).toBeHidden();
}

export function drawingOverlay(page: Page): Locator {
    return player(page).getByRole("dialog", { name: "Drawing on the page" });
}

/**
 * Press the new comment's highlighter button, and draw a line across the middle of the page that the
 * player shows.
 */
export async function highlightAcrossPage(page: Page): Promise<void> {
    await chooseTool(page, "Highlight on the page");
    await dragOnPage(page, [0.2, 0.5], [0.8, 0.5]);
}

/** Press this drawing tool's button for the new comment. */
export async function chooseTool(page: Page, name: string): Promise<void> {
    await reviewPanel(page).getByRole("button", { name }).last().click();
}

/** Drag between two places on the shown page, given as fractions of its width and height. */
export async function dragOnPage(
    page: Page,
    from: [number, number],
    to: [number, number],
): Promise<void> {
    const shown = (await shownPage(page).boundingBox())!;
    const at = ([x, y]: [number, number]) =>
        [shown.x + shown.width * x, shown.y + shown.height * y] as const;
    await page.mouse.move(...at(from));
    await page.mouse.down();
    await page.mouse.move(...at(to), { steps: 10 });
    await page.mouse.up();
}

/** A picture given as a data URL, on a canvas in the page. */
function openPicture(
    page: Page,
    dataUrl: string,
): Promise<JSHandle<CanvasRenderingContext2D>> {
    return page.evaluateHandle(async (dataUrl) => {
        const image = new Image();
        image.src = dataUrl;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d")!;
        context.drawImage(image, 0, 0);
        return context;
    }, dataUrl);
}

/**
 * Whether there is red ink at each of these places in a picture given as a data URL. A place is
 * fractions of the picture's width and height, and ink a few pixels away counts.
 */
export async function findRedInk(
    page: Page,
    dataUrl: string,
    places: [number, number][],
): Promise<boolean[]> {
    const picture = await openPicture(page, dataUrl);
    return picture.evaluate((context, places) => {
        const { width, height } = context.canvas;
        return places.map(([x, y]) => {
            const { data } = context.getImageData(
                Math.round(x * width) - 4,
                Math.round(y * height) - 4,
                9,
                9,
            );
            for (let i = 0; i < data.length; i += 4) {
                if (data[i] > 180 && data[i + 1] < 60 && data[i + 2] < 60)
                    return true;
            }
            return false;
        });
    }, places);
}

/** The page that the player shows, as the browser draws it, as a data URL. */
export async function takePictureOfShownPage(page: Page): Promise<string> {
    const picture = await page
        .frameLocator("iframe")
        .locator(".swiper-slide-active .bloom-page")
        .screenshot();
    return `data:image/png;base64,${picture.toString("base64")}`;
}

/**
 * The colors in the middle and of the background of a picture given as a data URL, and where its blue and dark things
 * are: the edges of the box around them, as fractions of the picture's width and height.
 */
export async function lookAtPicture(
    page: Page,
    dataUrl: string,
): Promise<{ middle: number[]; background: number[]; contentBox: number[] }> {
    const picture = await openPicture(page, dataUrl);
    return picture.evaluate((context) => {
        const image = context.canvas;
        const { data } = context.getImageData(0, 0, image.width, image.height);
        let [left, top, right, bottom] = [1, 1, 0, 0];
        for (let i = 0; i < data.length; i += 4) {
            if (data[i] > 100) continue;
            const x = ((i / 4) % image.width) / image.width;
            const y = Math.floor(i / 4 / image.width) / image.height;
            // A screenshot of the page can have the player's dark background at its very edge.
            if (Math.min(x, y, 1 - x, 1 - y) < 0.01) continue;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
        }
        const middle = context.getImageData(
            Math.round(image.width / 2),
            Math.round(image.height / 2),
            1,
            1,
        ).data;
        // Near the top left corner, where the pages of the test books have nothing.
        const background = context.getImageData(
            Math.round(image.width * 0.04),
            Math.round(image.height * 0.04),
            1,
            1,
        ).data;
        return {
            background: Array.from(background).slice(0, 3),
            middle: Array.from(middle).slice(0, 3),
            contentBox: [left, top, right, bottom],
        };
    });
}
