import { expect, Locator, Page } from "@playwright/test";
import { PlayerPage } from "../playerPage";

// Playing a game page of a book the way a reader does: real mouse presses, moves and releases,
// and clicks on the page's own buttons. Each spec in this folder plays the games of one book in
// public/testBooks; these helpers do the work so that each test only says what the reader does and
// what should happen.
//
// The games are Bloom's: the drag games that its Game tool makes (dragActivityRuntime.ts plays
// them), and the choice and quiz pages of its Activity template (SimpleDomChoice.ts and
// SimpleCheckboxQuiz.ts).

/** The state a drag game shows, which dragActivityRuntime.ts sets as a class around the page. */
export type GameState = "start" | "correct" | "wrong" | "solution";

/** The buttons of a drag game, by the start of their class names ("check-button"). */
const kGameButtons = ["check", "try-again", "show-correct"] as const;
type GameButton = (typeof kGameButtons)[number];

/** One game page that the player is showing. */
export class GamePage {
    constructor(public readonly player: PlayerPage) {}

    public get page(): Page {
        return this.player.page;
    }

    /**
     * A picture, for use inside another locator's filter: the shape `name` (circle.svg for
     * "circle"), or the file `name` when it has an extension ("image1.png"). The player turns
     * each picture's file name into a full url.
     */
    private picture(name: string): Locator {
        const file = name.includes(".") ? name : `${name}.svg`;
        return this.page.locator(`img[src$="/${file}"], img[src="${file}"]`);
    }

    /** The page itself, while the player shows it. */
    public element(): Locator {
        return this.player.activePage();
    }

    // ---------- drag games ----------

    /**
     * A draggable item, found by what the reader sees or hears: its picture, named as `picture`
     * takes it ("circle" for circle.svg, or "image1.png"), its text, the name of its sound's
     * file, or the name of its video's file.
     */
    public item(name: string): Locator {
        const draggables = this.element().locator("[data-draggable-id]");
        return draggables
            .filter({ has: this.picture(name) })
            .or(draggables.and(this.page.locator(`[data-sound="${name}.mp3"]`)))
            .or(
                draggables.filter({
                    has: this.page.locator(`video source[src$="/${name}.mp4"]`),
                }),
            )
            .or(draggables.filter({ hasText: wholeText(name) }));
    }

    /** The target that the draggable item named `name` belongs on. */
    public async targetOf(name: string): Promise<Locator> {
        const id = await this.item(name).getAttribute("data-draggable-id");
        if (!id) throw new Error(`The item "${name}" has no draggable id.`);
        return this.element().locator(`[data-target-of="${id}"]`);
    }

    /**
     * Drag an item with the real mouse to near the top right corner of the page, which is far
     * from every target in our books, and let go there.
     */
    public async dragAwayFromTargets(name: string): Promise<void> {
        const pageBox = await boxOf(this.element());
        await dragWithMouse(this.page, this.item(name), {
            x: pageBox.x + pageBox.width - 30,
            y: pageBox.y + 30,
        });
    }

    /** Drag an item onto the target it belongs on, and check that it stays there. */
    public async dragToItsTarget(name: string): Promise<void> {
        await this.dragToTargetOf(name, name);
    }

    /**
     * Drag an item with the real mouse onto the target of an item (itself or another), and check
     * that it stays there: the game snaps an item let go near a target onto that target.
     */
    public async dragToTargetOf(
        name: string,
        otherName: string,
    ): Promise<void> {
        const target = await this.targetOf(otherName);
        await dragWithMouse(
            this.page,
            this.item(name),
            middleOf(await boxOf(target)),
        );
        await this.expectItemOn(name, target);
    }

    /**
     * Check that the target of an item shows its picture as a shadow: the picture is there,
     * fully opaque, and drawn black (the book's CSS gives the picture's wrapper
     * `grayscale(100%) brightness(0%)`).
     */
    public async expectTargetShowsShadow(name: string): Promise<void> {
        const wrapper = (await this.targetOf(name)).locator(
            ".bloom-targetWrapper",
        );
        await expect(
            wrapper.filter({ has: this.picture(name) }),
            `the target of the ${name} should hold its picture`,
        ).toBeVisible();
        await expect(wrapper).toHaveCSS("filter", /brightness\(0\)/);
        await expect(wrapper).toHaveCSS("opacity", "1");
    }

    /**
     * Check that the target of an item shows as an outlined box, and gives away nothing of the
     * item: it holds none of the item's content.
     */
    public async expectTargetShowsEmptyBox(name: string): Promise<void> {
        const target = await this.targetOf(name);
        await expect(target).toBeVisible();
        await expect(
            target,
            `the target of "${name}" should have a visible outline`,
        ).toHaveCSS("border-top-style", /^(dashed|solid|dotted)$/);
        await expect(target).not.toHaveCSS("border-top-width", "0px");
        await expect(target).not.toHaveCSS(
            "border-top-color",
            /rgba\(0, 0, 0, 0\)|transparent/,
        );
        await expect(target.locator("*")).toHaveCount(0);
    }

    /** Check that the item sits in the middle of the target, as the game puts it when it snaps. */
    public async expectItemOn(name: string, target: Locator): Promise<void> {
        await expect(
            this.item(name),
            `"${name}" should be marked as on a target`,
        ).toHaveClass(/\bbloom-draggedToTarget\b/);
        expect(
            await distanceBetweenMiddles(this.item(name), target),
            `"${name}" should sit in the middle of the target (pixels off)`,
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
    public async expectItemAtStart(name: string, start: Box): Promise<void> {
        await expect(this.item(name)).not.toHaveClass(
            /\bbloom-draggedToTarget\b/,
        );
        expect(
            await distanceFrom(this.item(name), start),
            `"${name}" should be back where it started (pixels off)`,
        ).toBeLessThanOrEqual(1);
    }

    /** Where an item is on the screen now. */
    public async whereIs(name: string): Promise<Box> {
        return boxOf(this.item(name));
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
        return this.element().locator(`.${kind}-button`);
    }

    /** Click the Check button, as a reader does when they think they have the answer. */
    public async check(): Promise<void> {
        await this.gameButton("check").click();
    }

    /** Click Try Again, which shows after a wrong answer. */
    public async tryAgain(): Promise<void> {
        await this.gameButton("try-again").click();
    }

    /** Click Show Answer, which shows after a wrong answer. */
    public async showAnswer(): Promise<void> {
        await this.gameButton("show-correct").click();
    }

    /** Check which of the Check, Try Again and Show Answer buttons the reader can see. */
    public async expectButtonsShowing(showing: GameButton[]): Promise<void> {
        for (const kind of kGameButtons) {
            const button = this.gameButton(kind);
            if (showing.includes(kind)) {
                await expect(button, `${kind} should show`).toBeVisible();
            } else {
                await expect(button, `${kind} should not show`).toBeHidden();
            }
        }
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
     * place from the left, drag the word that belongs there onto the word now in that place,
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
            // Aim at the left part of the word, so that the pointer is still over it once it
            // slides right.
            const there = await boxOf(wordNowThere);
            await dragWithMouse(
                this.page,
                word,
                {
                    x: there.x + Math.min(6, there.width / 4),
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

    // ---------- choice pages (Choose Word from Image, Choose Image from Word) ----------

    /** An answer button of a choice page, found by its word or by its picture's name. */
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

async function boxOf(element: Locator): Promise<Box> {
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

async function distanceBetweenMiddles(a: Locator, b: Locator): Promise<number> {
    const [boxA, boxB] = [await boxOf(a), await boxOf(b)];
    const [ma, mb] = [middleOf(boxA), middleOf(boxB)];
    return Math.max(Math.abs(ma.x - mb.x), Math.abs(ma.y - mb.y));
}

async function distanceFrom(element: Locator, start: Box): Promise<number> {
    const box = await boxOf(element);
    return Math.max(Math.abs(box.x - start.x), Math.abs(box.y - start.y));
}
