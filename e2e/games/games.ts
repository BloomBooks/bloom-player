import { expect, Locator, Page } from "@playwright/test";
import { PlayerPage } from "../playerPage";

// Playing a game page of a book the way a reader does: real mouse presses, moves and releases,
// and clicks on the page's own buttons. Each spec in this folder plays the games of one book in
// public/testBooks; these helpers do the work so that each test only says what the reader does and
// what should happen.
//
// The games are Bloom's: the drag games that its Game tool makes (dragActivityRuntime.ts plays
// them), the Game tool's Multiple Choice pages, and the choice and quiz pages of its Activity
// template (SimpleDomChoice.ts and SimpleCheckboxQuiz.ts).

/**
 * The state a game shows, which dragActivityRuntime.ts sets as a class around the page; Bloom's
 * Multiple Choice pages use the same classes.
 */
export type GameState = "start" | "correct" | "wrong" | "solution";

/**
 * The buttons of a game, by their class names. A page whose settings name any setting
 * (gamePagePlay.ts) shows Next and Play again once it is finished.
 */
const kGameButtonClasses = {
    check: "check-button",
    "try-again": "try-again-button",
    "show-correct": "show-correct-button",
    next: "game-next-button",
    "play-again": "game-play-again-button",
} as const;
type GameButton = keyof typeof kGameButtonClasses;

/**
 * A draggable item, by what the reader sees or hears (see GamePage.item). Where several items look
 * the same, `nth` says which of them, counting from 0 in the page's order.
 */
type ItemRef = string | { name: string; nth: number };
const nameOf = (ref: ItemRef) => (typeof ref === "string" ? ref : ref.name);
const labelOf = (ref: ItemRef) =>
    typeof ref === "string" ? ref : `${ref.name} ${ref.nth + 1}`;

interface Point {
    x: number;
    y: number;
}

/** One game page that the player is showing. */
export class GamePage {
    constructor(public readonly player: PlayerPage) {}

    public get page(): Page {
        return this.player.page;
    }

    /**
     * A picture of the shape `name`, for use inside another locator's filter. The player turns
     * each picture's file name into a full url.
     */
    private picture(name: string): Locator {
        return this.page.locator(pictureSelector(name));
    }

    /** The page itself, while the player shows it. */
    public element(): Locator {
        return this.player.activePage();
    }

    // ---------- drag games ----------

    /**
     * A draggable item, found by what the reader sees or hears: the name of its picture's file
     * without the extension ("circle" for circle.svg), its text, or the name of its sound's file.
     * Given { name, nth }, the nth of the items that look the same.
     */
    public item(ref: ItemRef): Locator {
        const name = nameOf(ref);
        const draggables = this.element().locator("[data-draggable-id]");
        const items = draggables
            .filter({ has: this.picture(name) })
            .or(draggables.and(this.page.locator(`[data-sound="${name}.mp3"]`)))
            .or(draggables.filter({ hasText: wholeText(name) }));
        return typeof ref === "string" ? items : items.nth(ref.nth);
    }

    /** The target that the draggable item named `name` belongs on. */
    public async targetOf(ref: ItemRef): Promise<Locator> {
        // Items that look the same may share a target, so the first of them says which it is.
        const id = await this.item(nameOf(ref))
            .first()
            .getAttribute("data-draggable-id");
        if (!id)
            throw new Error(`The item "${labelOf(ref)}" has no draggable id.`);
        return this.element().locator(`[data-target-of="${id}"]`);
    }

    /**
     * Drag an item with the real mouse to near the top right corner of the page, which is far
     * from every target in our books, and let go there. Returns where it let go.
     */
    public async dragAwayFromTargets(ref: ItemRef): Promise<Point> {
        const pageBox = await boxOf(this.element());
        const end = {
            x: pageBox.x + pageBox.width - 30,
            y: pageBox.y + 30,
        };
        await dragWithMouse(this.page, this.item(ref), end);
        return end;
    }

    /** Drag an item onto the target it belongs on, and check that it stays there. */
    public async dragToItsTarget(ref: ItemRef): Promise<void> {
        await this.dragToTargetOf(ref, nameOf(ref));
    }

    /**
     * Drag an item with the real mouse onto the target of an item (itself or another), and check
     * that it stays there: the game snaps an item let go near a target onto that target.
     */
    public async dragToTargetOf(
        ref: ItemRef,
        otherName: string,
    ): Promise<void> {
        const target = await this.dropOnTargetOf(ref, otherName);
        await this.expectItemOn(ref, target);
    }

    /**
     * Drag an item with the real mouse onto the middle of the target of an item and let go, with
     * no check of where it ends up: a target may refuse it. Returns the target.
     */
    public async dropOnTargetOf(
        ref: ItemRef,
        otherName: string,
    ): Promise<Locator> {
        const target = await this.targetOf(otherName);
        await dragWithMouse(
            this.page,
            this.item(ref),
            middleOf(await boxOf(target)),
        );
        return target;
    }

    /** Check that the target of an item shows the item's picture, as a shadow does. */
    public async expectTargetShowsPicture(name: string): Promise<void> {
        await expect(
            (await this.targetOf(name)).filter({ has: this.picture(name) }),
            `the target of the ${name} should show its picture`,
        ).toBeVisible();
    }

    /**
     * Check that the item sits on the target where the game puts it when it snaps: in the middle,
     * or, on a target that holds several items (data-target-holds), in a place of its own inside it.
     */
    public async expectItemOn(ref: ItemRef, target: Locator): Promise<void> {
        const item = this.item(ref);
        await expect(
            item,
            `"${labelOf(ref)}" should be marked as on a target`,
        ).toHaveClass(/\bbloom-draggedToTarget\b/);
        if ((await target.getAttribute("data-target-holds")) !== null) {
            await expect
                .poll(() => isInside(item, target), {
                    message: `"${labelOf(ref)}" should be inside the target`,
                })
                .toBe(true);
            return;
        }
        expect(
            await distanceBetweenMiddles(item, target),
            `"${labelOf(ref)}" should sit in the middle of the target (pixels off)`,
        ).toBeLessThanOrEqual(1);
    }

    /** Check that the middle of an item is where the mouse let go of it. */
    public async expectItemWhereLetGo(ref: ItemRef, at: Point): Promise<void> {
        expect(
            offBy(middleOf(await boxOf(this.item(ref))), at),
            `"${labelOf(ref)}" should stay where it was let go (pixels off)`,
        ).toBeLessThanOrEqual(1);
    }

    /**
     * Check that an item is shown in the middle of its target, as Show Answer puts it. It moves
     * there without the mark that a drag onto a target gives it.
     */
    public async expectItemShownOnItsTarget(name: string): Promise<void> {
        const target = await this.targetOf(name);
        await expect
            .poll(() => distanceBetweenMiddles(this.item(name), target), {
                message: `"${name}" should be shown in the middle of its target (pixels off)`,
            })
            .toBeLessThanOrEqual(1);
    }

    /** Check that an item is back where the page started it, off every target. */
    public async expectItemAtStart(ref: ItemRef, start: Box): Promise<void> {
        await expect(this.item(ref)).not.toHaveClass(
            /\bbloom-draggedToTarget\b/,
        );
        expect(
            await distanceFrom(this.item(ref), start),
            `"${labelOf(ref)}" should be back where it started (pixels off)`,
        ).toBeLessThanOrEqual(1);
    }

    /** Where an item is on the screen now. */
    public async whereIs(ref: ItemRef): Promise<Box> {
        return boxOf(this.item(ref));
    }

    /** The state the game is showing. */
    public async state(): Promise<GameState> {
        const classes =
            (await this.element().locator("xpath=..").getAttribute("class")) ??
            "";
        if (classes.includes("drag-activity-solution")) return "solution";
        if (classes.includes("drag-activity-correct")) return "correct";
        if (classes.includes("drag-activity-wrong")) return "wrong";
        return "start";
    }

    public async expectState(state: GameState): Promise<void> {
        await expect
            .poll(() => this.state(), {
                message: `The game should show its ${state} state`,
            })
            .toBe(state);
    }

    private gameButton(kind: GameButton): Locator {
        return this.element().locator(`.${kGameButtonClasses[kind]}`);
    }

    /**
     * Click one of the game's buttons. A button that never shows fails the test in the time an
     * expect allows, with the button's name, rather than in the test's whole time.
     */
    private async clickGameButton(kind: GameButton): Promise<void> {
        const button = this.gameButton(kind);
        await expect(button, `${kind} should show`).toBeVisible();
        await button.click();
    }

    /** Click the Check button, as a reader does when they think they have the answer. */
    public async check(): Promise<void> {
        await this.clickGameButton("check");
    }

    /** Click Try Again, which shows after a wrong answer. */
    public async tryAgain(): Promise<void> {
        await this.clickGameButton("try-again");
    }

    /** Click Show Answer, which shows after a wrong answer. */
    public async showAnswer(): Promise<void> {
        await this.clickGameButton("show-correct");
    }

    /** Click Next, which a finished page shows; it goes to the next page, or the one the page names. */
    public async next(): Promise<void> {
        await this.clickGameButton("next");
    }

    /** Click Play again, which a finished page shows; it starts the page over. */
    public async playAgain(): Promise<void> {
        await this.clickGameButton("play-again");
    }

    /** Check which of the game's buttons the reader can see. */
    public async expectButtonsShowing(showing: GameButton[]): Promise<void> {
        for (const kind of Object.keys(kGameButtonClasses) as GameButton[]) {
            const button = this.gameButton(kind);
            if (showing.includes(kind)) {
                await expect(button, `${kind} should show`).toBeVisible();
            } else {
                await expect(button, `${kind} should not show`).toBeHidden();
            }
        }
    }

    /**
     * Check the score that the reader sees, and that it sits just above the page, as wide as the
     * page and not over it.
     */
    public async expectScore(score: string): Promise<void> {
        const shownScore = this.element()
            .locator("xpath=..")
            .locator(".game-score");
        await expect(shownScore).toBeVisible();
        await expect(shownScore.locator(".game-score-numbers")).toHaveText(
            score,
        );
        // Polled, since the page may still be sliding in or changing size.
        await expect
            .poll(
                async () => {
                    const scoreBox = await boxOf(shownScore);
                    const pageBox = await boxOf(this.element());
                    return Math.max(
                        Math.abs(scoreBox.y + scoreBox.height - pageBox.y),
                        Math.abs(scoreBox.x - pageBox.x),
                        Math.abs(scoreBox.width - pageBox.width),
                    );
                },
                {
                    message:
                        "the score should fill the room just above the page (pixels off)",
                },
            )
            .toBeLessThanOrEqual(1);
    }

    // ---------- Order Words ----------

    /** The words of an Order Words game, in the order the reader sees them. */
    public async words(): Promise<string[]> {
        return this.element()
            .locator(".drag-item-random-sentence .drag-item-order-word")
            .evaluateAll((words) =>
                words
                    .filter((w) => (w as HTMLElement).style.display !== "none")
                    .map((w) => w.textContent ?? ""),
            );
    }

    /**
     * Put the words of an Order Words game in the given order with the real mouse: for each
     * place from the start, drag the word that belongs there onto the word now in that place,
     * which slides it in before that word.
     */
    public async arrangeWords(order: string[]): Promise<void> {
        for (let place = 0; place < order.length; place++) {
            const current = await this.words();
            if (current[place] === order[place]) continue;
            const sentence = this.element().locator(
                ".drag-item-random-sentence",
            );
            const word = sentence
                .locator(".drag-item-order-word")
                .nth(current.indexOf(order[place]));
            const wordNowThere = sentence
                .locator(".drag-item-order-word")
                .nth(place);
            // Aim at the start of the word (its left, or its right in a right-to-left sentence),
            // so that the pointer is still over it once it slides toward the end.
            const there = await boxOf(wordNowThere);
            const fromStart = Math.min(6, there.width / 4);
            const isRightToLeft = await sentence.evaluate(
                (elt) => getComputedStyle(elt).direction === "rtl",
            );
            await dragWithMouse(
                this.page,
                word,
                {
                    x: isRightToLeft
                        ? there.x + there.width - fromStart
                        : there.x + fromStart,
                    y: middleOf(there).y,
                },
                // The words slide aside in a 200ms animation as the dragged word passes over
                // them, and the game ignores moves of the pointer until it ends; so it may stop
                // at a word that the pointer passed on the way. A small move after the
                // animation, over the word now in that place, slides it there.
                { nudgeAfterAnimation: true },
            );
            await expect
                .poll(() => this.words().then((w) => w[place]), {
                    message: `"${order[place]}" should now be word ${place + 1}`,
                })
                .toBe(order[place]);
        }
        expect(await this.words()).toEqual(order);
    }

    // ---------- choice pages ----------
    // The Activity template's Choose Word from Image and Choose Image from Word pages, whose
    // answers are buttons, and the Game tool's Multiple Choice pages, whose answers are canvas
    // elements (game-choice) that the reader selects before clicking Check.

    /** An answer button of an Activity choice page, found by its word or by its picture's name. */
    public choice(name: string): Locator {
        const buttons = this.element().locator("button.player-button");
        return buttons.filter({ has: this.picture(name) }).or(
            // The correct answer's button also holds a hidden note for the author, so
            // match the text of the button's own text box.
            buttons.filter({
                has: this.page.locator(".bloom-editable", {
                    hasText: wholeText(name),
                }),
            }),
        );
    }

    /** An answer of a Multiple Choice page (a game-choice), found by its word or picture's name. */
    public gameChoice(name: string): Locator {
        const answers = this.element().locator(".game-choice");
        return answers
            .filter({ has: this.picture(name) })
            .or(answers.filter({ hasText: wholeText(name) }))
            .or(
                // In a book in several languages, each has its own text box in the answer.
                answers.filter({
                    has: this.page.locator(".bloom-visibility-code-on", {
                        hasText: wholeText(name),
                    }),
                }),
            );
    }

    /** Click each answer of a Multiple Choice page, as a reader does to select it. */
    public async choose(...names: string[]): Promise<void> {
        for (const name of names) await this.gameChoice(name).click();
    }

    /** Check that these answers of a Multiple Choice page, and no others, are selected. */
    public async expectChosen(names: string[]): Promise<void> {
        for (const name of names) {
            await expect(
                this.gameChoice(name),
                `"${name}" should be selected`,
            ).toHaveClass(/\bgame-choice-selected\b/);
        }
        await expect(
            this.element().locator(".game-choice-selected"),
            `only ${names.join(", ") || "nothing"} should be selected`,
        ).toHaveCount(names.length);
    }

    // ---------- moving between pages ----------

    /** Check that the player shows the page with this id, and wait until it has slid into place. */
    public async expectPlayerOnPage(pageId: string): Promise<void> {
        await expect(
            this.player.activePage(),
            `the player should show the page ${pageId}`,
        ).toHaveAttribute("id", pageId);
        await this.page
            .locator(".swiper-wrapper")
            .evaluate((pages) =>
                Promise.all(
                    pages.getAnimations().map((slide) =>
                        // A slide that another one replaces never finishes.
                        slide.finished.catch(() => {}),
                    ),
                ).then(() => undefined),
            );
    }

    // ---------- pictures that are not draggable items ----------
    // A page whose play comes from a script has pictures that the script, not Bloom, lets the
    // reader drag.

    /** The canvas elements that show the picture `name`. */
    public pictures(name: string): Locator {
        return this.element()
            .locator(".bloom-canvas-element")
            .filter({ has: this.picture(name) });
    }

    /** Drag with the real mouse from the middle of `from` to the middle of `onto`, and let go. */
    public async dragOnto(from: Locator, onto: Locator): Promise<void> {
        await dragWithMouse(this.page, from, middleOf(await boxOf(onto)));
    }

    /** How many pictures of `name` the reader sees with their middle inside `area`. */
    public async countPicturesInside(
        name: string,
        area: Locator,
    ): Promise<number> {
        const areaBox = await boxOf(area);
        const middles = await this.element()
            .locator(pictureSelector(name))
            .evaluateAll((imgs) =>
                imgs
                    .filter(
                        (img) => getComputedStyle(img).visibility !== "hidden",
                    )
                    .map((img) => img.getBoundingClientRect())
                    .filter((r) => r.width > 0)
                    .map((r) => ({
                        x: r.x + r.width / 2,
                        y: r.y + r.height / 2,
                    })),
            );
        return middles.filter((m) => contains(areaBox, m)).length;
    }

    // ---------- Comprehension Quiz ----------

    /** An answer of a comprehension quiz, found by its text. */
    public quizAnswer(text: string): Locator {
        return this.element()
            .locator(".checkbox-and-textbox-choice:not(.empty)")
            .filter({ hasText: wholeText(text) });
    }
}

/**
 * Open a book on one of its game pages, found by the page's id, and wait until the player has
 * settled on it. Sounds are recorded from the start (see startRecordingSounds).
 */
export async function openGamePage(
    page: Page,
    bookUrl: string,
    pageId: string,
): Promise<GamePage> {
    await startRecordingSounds(page);
    const player = new PlayerPage(page);
    // The player opens a book at the page whose id follows "#".
    await player.gotoBook(`${bookUrl}#${pageId}`);
    await expect(
        player.activePage(),
        "test setup: the player should show the game page",
    ).toHaveAttribute("id", pageId);
    return new GamePage(player);
}

/** A picture of the shape `name` (circle.svg). The player turns each picture's file name into a full url. */
function pictureSelector(name: string): string {
    return `img[src$="/${name}.svg"], img[src="${name}.svg"]`;
}

/** Matches an element whose whole text is `text`. */
function wholeText(text: string): RegExp {
    return new RegExp(`^\\s*${text}\\s*$`);
}

// ---------- sounds ----------

type PlayedSounds = { soundsPlayed: string[] };

/**
 * Note the file name of every sound that starts playing from here on. It must run before the book
 * opens: it wraps HTMLMediaElement.play in each document the page loads.
 */
async function startRecordingSounds(page: Page): Promise<void> {
    await page.addInitScript(() => {
        const w = window as unknown as PlayedSounds;
        w.soundsPlayed = [];
        const realPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
            const url = this.currentSrc || this.src;
            w.soundsPlayed.push(decodeURIComponent(url.split("/").pop() ?? ""));
            return realPlay.call(this);
        };
    });
}

/** Forget the sounds played so far. */
export async function clearSounds(page: Page): Promise<void> {
    await page.evaluate(() => {
        (window as unknown as PlayedSounds).soundsPlayed = [];
    });
}

/** The file names of the sounds played since recording started or was cleared. */
async function soundsPlayed(page: Page): Promise<string[]> {
    return page.evaluate(
        () => (window as unknown as PlayedSounds).soundsPlayed,
    );
}

/** Wait until a sound whose file name matches has started playing. */
export async function expectSoundPlayed(
    page: Page,
    fileName: RegExp,
): Promise<void> {
    await expect
        .poll(() => soundsPlayed(page), {
            message: `A sound matching ${fileName} should have played`,
        })
        .toContainEqual(expect.stringMatching(fileName));
}

// ---------- the mouse ----------

export interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

export async function boxOf(element: Locator): Promise<Box> {
    const box = await element.boundingBox();
    if (!box) throw new Error(`${element} is not on the screen`);
    return box;
}

const middleOf = (box: Box) => ({
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
});

/** Drag with the real mouse from the middle of `from` to the point `end`, in steps, as a hand does. */
async function dragWithMouse(
    page: Page,
    from: Locator,
    end: { x: number; y: number },
    options: { nudgeAfterAnimation?: boolean } = {},
): Promise<void> {
    const start = middleOf(await boxOf(from));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    try {
        await page.mouse.move(end.x, end.y, { steps: 12 });
        if (options.nudgeAfterAnimation) {
            await page.waitForTimeout(300);
            await page.mouse.move(end.x + 1, end.y);
            await page.waitForTimeout(300);
        }
    } finally {
        await page.mouse.up();
    }
}

/** How far apart two points are, in pixels, along whichever axis they are further apart. */
const offBy = (a: Point, b: Point) =>
    Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

async function distanceBetweenMiddles(a: Locator, b: Locator): Promise<number> {
    const [boxA, boxB] = [await boxOf(a), await boxOf(b)];
    return offBy(middleOf(boxA), middleOf(boxB));
}

/** Whether the point is inside the box, or within `slack` pixels of it. */
function contains(box: Box, point: Point, slack = 0): boolean {
    return (
        point.x >= box.x - slack &&
        point.x <= box.x + box.width + slack &&
        point.y >= box.y - slack &&
        point.y <= box.y + box.height + slack
    );
}

/** Whether the whole of `inner` is inside `outer`, to within a pixel. */
async function isInside(inner: Locator, outer: Locator): Promise<boolean> {
    const [a, b] = await Promise.all([boxOf(inner), boxOf(outer)]);
    return (
        contains(b, a, 1) &&
        contains(b, { x: a.x + a.width, y: a.y + a.height }, 1)
    );
}

async function distanceFrom(element: Locator, start: Box): Promise<number> {
    return offBy(await boxOf(element), start);
}
