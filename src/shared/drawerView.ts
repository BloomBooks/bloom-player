// Shows a drawer of a game page scrolled, and scrolls it: by steps, by keys and the wheel, by a finger that pulls it, and by itself after
// that. It also makes what the drawer shows to scroll it with. gameDrawer.ts works out where everything stands. This is shared with Bloom.

import { moveOn, stretch, unstretch } from "./drawerGesture";
import { listenForPresses } from "./pressFeedback";
import {
    arrangeDrawer,
    DrawerArrangement,
    DrawerEntry,
    getBoxOf,
    getDrawerOptions,
    getDrawers,
    getOpeningLength,
    getPlaceInDrawer,
    getShownRank,
    getThingsInDrawer,
    isGone,
    isRoom,
    kDrawerControlClass,
    Place,
    putDrawersAsSaved,
    RoomInDrawer,
    showEntry,
    ShownThing,
} from "./gameDrawer";
import { makeSvgIcon } from "./svgIcon";

// What a screen reader says for the buttons and the stacks.
export type DrawerWords = { back: string; forward: string };

// The host (bloom-player, or Bloom's editor) sets those words. Until it does, they are English.
let getDrawerWords: () => DrawerWords = () => ({
    back: "Back",
    forward: "Show more",
});
export function setDrawerWords(getWords: () => DrawerWords) {
    getDrawerWords = getWords;
}

// Shows the drawers with what scrolls them, and not scrolled, on a page that is not being played: the reader may see it slide in, or away.
export function showDrawersAtRest(page: HTMLElement) {
    putDrawersAsSaved(page);
    getDrawers(page).forEach((drawer) =>
        new DrawerView(
            drawer,
            () => getThingsInDrawer(drawer),
            () => {},
        ).show(),
    );
}

const clamp = (value: number, most: number) =>
    Math.max(0, Math.min(value, most));

// Shows one drawer, scrolled as far as it is, with what scrolls it.
export class DrawerView {
    // How far it was last scrolled, which can be further than the row now goes, while a piece is out of it.
    private wantedScroll = 0;
    // How far past an end of the row it now shows, for the moment: less than 0 before the start.
    private past = 0;
    private arrangement: DrawerArrangement;
    private readonly controls: DrawerControlElements;
    private animation = 0;
    // Where a glide that a button or a key started, and that has not ended yet, is going.
    private glidesTo: number | undefined;
    private isMovingByItself = false;
    private lastWheelTime = -Infinity;

    // getItems gives what is in the row now. put makes the thing look as told.
    public constructor(
        public readonly drawer: HTMLElement,
        private readonly getItems: () => (HTMLElement | RoomInDrawer)[],
        private readonly put: (thing: HTMLElement, shown: ShownThing) => void,
        // Hears that the row has scrolled.
        private readonly scrolled: () => void = () => {},
        // Whether the row gives a little past its ends, and springs back. For the reader, not for the author.
        private readonly isElastic = false,
        // Whether it always shows something to scroll it with. For the author.
        needsControls = false,
    ) {
        this.arrangement = arrangeDrawer(drawer, []);
        this.controls = new DrawerControlElements(
            drawer,
            (isForward) => this.scrollStep(isForward),
            (scroll) => this.scrollTo(scroll),
            needsControls,
        );
    }

    // How far the row is scrolled.
    public get scroll() {
        return clamp(this.wantedScroll, this.arrangement.maxScroll);
    }
    private get shownScroll() {
        return this.scroll + this.past;
    }
    public get isUpright() {
        return this.arrangement.isUpright;
    }
    public get isReversed() {
        return this.arrangement.isReversed;
    }
    public get canScroll() {
        return this.arrangement.maxScroll > 0;
    }

    // Shows the drawer as it now is. Changes nothing on the page when nothing has changed.
    public show() {
        this.arrangement = arrangeDrawer(
            this.drawer,
            this.getItems().filter((item) => isRoom(item) || !isGone(item)),
        );
        this.arrangement.entries.forEach((entry) => {
            if (entry.thing) {
                this.put(
                    entry.thing,
                    showEntry(this.arrangement, entry, this.shownScroll),
                );
            }
        });
        this.controls.show(this.arrangement, this.scroll);
    }

    public remove() {
        this.stopMoving();
        this.past = 0;
        this.controls.remove();
    }

    // Scrolls to there, or to the end that is nearest to it. Returns whether that moved anything.
    public scrollTo(scroll: number): boolean {
        this.stopMoving();
        return this.setScroll(scroll);
    }

    // Stops the row where it is, also past an end: let go of it with letGo().
    public stopMoving() {
        cancelAnimationFrame(this.animation);
        this.glidesTo = undefined;
        this.isMovingByItself = false;
    }

    // Whether the row is gliding or springing back.
    public get isMoving() {
        return this.isMovingByItself || this.glidesTo !== undefined;
    }

    private setScroll(scroll: number, past = 0): boolean {
        const before = this.shownScroll;
        const wanted = clamp(scroll, this.arrangement.maxScroll);
        // While a piece is out of it the row can be shorter than it was scrolled, and springing back must not make it forget how far.
        if (wanted !== this.scroll) this.wantedScroll = wanted;
        this.past = past;
        this.show();
        if (Math.abs(this.shownScroll - before) < 0.01) return false;
        this.scrolled();
        return true;
    }

    private get isStill(): boolean {
        return !!this.drawer.ownerDocument.defaultView?.matchMedia?.(
            "(prefers-reduced-motion: reduce)",
        ).matches;
    }

    // How far a finger has pulled the row to where it shows. What it adds to that goes to pullTo().
    public getPull(): number {
        return (
            this.scroll +
            unstretch(this.past, getOpeningLength(this.arrangement))
        );
    }

    // How far the row shows from its start when a finger has pulled it so far.
    private getScrollShownFor(pull: number): number {
        const end = clamp(pull, this.arrangement.maxScroll);
        if (!this.isElastic || this.isStill) return end;
        return end + stretch(pull - end, getOpeningLength(this.arrangement));
    }

    // Shows the row where a finger pulls it. It gives more and more slowly past its ends.
    public pullTo(pull: number) {
        this.stopMoving();
        const end = clamp(pull, this.arrangement.maxScroll);
        this.setScroll(end, this.getScrollShownFor(pull) - end);
    }

    // The finger has left the row, going at this speed in pixels each millisecond. The row glides on, and springs back from past its
    // ends.
    public letGo(speed = 0) {
        this.stopMoving();
        if (this.isStill || (speed === 0 && this.past === 0)) {
            this.straightenStack();
            return;
        }
        this.isMovingByItself = true;
        let motion = {
            position: this.shownScroll,
            // A faster flick than this is an accident.
            speed: Math.max(-4, Math.min(speed, 4)),
        };
        let lastTime = performance.now();
        const step = () => {
            const now = performance.now();
            const { maxScroll } = this.arrangement;
            const next = moveOn(motion, maxScroll, now - lastTime);
            lastTime = now;
            const end = clamp((next ?? motion).position, maxScroll);
            this.setScroll(
                end,
                next && this.isElastic ? next.position - end : 0,
            );
            if (!next || (!this.isElastic && end !== next.position)) {
                this.isMovingByItself = false;
                this.straightenStack();
                return;
            }
            motion = next;
            this.animation = requestAnimationFrame(step);
        };
        this.animation = requestAnimationFrame(step);
    }

    // Cards come to rest with a whole one beside the stack at the start, and not half over it.
    private straightenStack() {
        const { isStacking, ranks, gapAtEnds, maxScroll } = this.arrangement;
        if (!isStacking || this.scroll > maxScroll - 0.5) return;
        const distanceTo = (scroll: number) => Math.abs(scroll - this.scroll);
        const nearest = ranks
            .map(({ start }) => Math.min(start - gapAtEnds, maxScroll))
            .reduce(
                (best, scroll) =>
                    distanceTo(scroll) < distanceTo(best) ? scroll : best,
                0,
            );
        if (distanceTo(nearest) > 0.5) this.glideTo(nearest);
    }

    // Says that there is nothing more that way.
    private nudge(isForward: boolean) {
        if (this.isElastic && !this.isMoving) {
            // Only a few pixels.
            this.past = isForward ? 0.5 : -0.5;
            this.letGo(isForward ? 0.35 : -0.35);
        }
    }

    // Goes on or back by as many whole things as the drawer shows, so that the first one that was cut off, or out of sight, is
    // the first (or last) in sight.
    public scrollStep(isForward: boolean) {
        const length = getOpeningLength(this.arrangement);
        const { ranks, maxScroll, gapAtEnds, isStacking } = this.arrangement;
        // The stacks take their room from what is in sight.
        const stackRoom = isStacking ? gapAtEnds : 0;
        // A second press while the first is still gliding goes on from where that is going.
        const from = this.glidesTo ?? this.scroll;
        if (isForward ? from > maxScroll - 0.5 : from < 0.5) {
            this.nudge(isForward);
            return;
        }
        let to: number;
        if (isForward) {
            const next = ranks.find(
                ({ start, length: own }) =>
                    start + own > from + length - stackRoom + 1 &&
                    start - gapAtEnds > from + 1,
            );
            to = next ? next.start - gapAtEnds : from + length;
        } else {
            const before = ranks
                .filter(
                    ({ start, length: own }) =>
                        start < from + stackRoom - 1 &&
                        start + own + gapAtEnds < from + length - 1,
                )
                .pop();
            to = before
                ? before.start + before.length + gapAtEnds - length
                : from - length;
        }
        this.glideTo(to);
    }

    private glideTo(scroll: number) {
        this.stopMoving();
        const from = this.scroll;
        const to = clamp(scroll, this.arrangement.maxScroll);
        if (this.isStill) {
            this.setScroll(to);
            return;
        }
        this.glidesTo = to;
        const started = performance.now();
        const step = () => {
            const part = Math.min(1, (performance.now() - started) / 250);
            this.setScroll(from + (to - from) * (1 - Math.pow(1 - part, 3)));
            if (part < 1) {
                this.animation = requestAnimationFrame(step);
            } else {
                this.glidesTo = undefined;
                this.straightenStack();
            }
        };
        this.animation = requestAnimationFrame(step);
    }

    private findEntry(thing: HTMLElement): DrawerEntry | undefined {
        return this.arrangement.entries.find((e) => e.thing === thing);
    }

    // Scrolls just as far as it takes for all of the thing to show.
    public reveal(thing: HTMLElement) {
        const entry = this.findEntry(thing);
        if (!entry) return;
        const length = getOpeningLength(this.arrangement);
        const { gapAtEnds } = this.arrangement;
        const { start, length: own } = entry.rank;
        const last = start - gapAtEnds;
        const first = start + own + gapAtEnds - length;
        if (this.scroll > last || first > last) this.scrollTo(last);
        else if (this.scroll < first) this.scrollTo(first);
    }

    // Where the thing is shown.
    public getPlaceOf(thing: HTMLElement): Place | undefined {
        const entry = this.findEntry(thing);
        return (
            entry && getPlaceInDrawer(this.arrangement, entry, this.shownScroll)
        );
    }

    // The part of the row that is in sight, from its start. A stack is not.
    private getPartInSight(): { from: number; to: number } {
        const { isStacking, gapAtEnds } = this.arrangement;
        const stackRoom = isStacking ? gapAtEnds : 0;
        const length = getOpeningLength(this.arrangement);
        return {
            from: this.scroll + stackRoom,
            to: this.scroll + length - stackRoom,
        };
    }

    // Whether the middle of the thing shows.
    public isInSight(thing: HTMLElement): boolean {
        const entry = this.findEntry(thing);
        if (!entry) return false;
        const middle = entry.start + entry.length / 2;
        const { from, to } = this.getPartInSight();
        return middle > from && middle < to;
    }

    // Whether the thing shows and nothing of it is cut off.
    public isWhollyInSight(thing: HTMLElement): boolean {
        const entry = this.findEntry(thing);
        const { from, to } = this.getPartInSight();
        return (
            !!entry &&
            entry.start >= from - 1 &&
            entry.start + entry.length <= to + 1
        );
    }

    // How many things are before the point (in the pixels of the canvas) in the row, which is where something dropped there goes.
    public countThingsBefore(point: Place): number {
        const { isUpright, isReversed, opening, entries, gap } =
            this.arrangement;
        const { lines, areLinesReversed } = this.arrangement;
        let along: number;
        if (isUpright) along = point.y - opening.top;
        else if (isReversed) along = opening.left + opening.width - point.x;
        else along = point.x - opening.left;
        along += this.scroll;
        let across = isUpright
            ? (point.x - opening.left) / opening.width
            : (point.y - opening.top) / opening.height;
        if (areLinesReversed) across = 1 - across;
        const isBefore = ({ rank, line, start, length }: DrawerEntry) => {
            if (lines === 1) return start + length / 2 < along;
            if (along > rank.start + rank.length + gap / 2) return true;
            if (along < rank.start - gap / 2) return false;
            return (line + 0.5) / lines < across;
        };
        return entries.filter((entry) => entry.thing && isBefore(entry)).length;
    }

    // Moves the row by the turn of a mouse wheel. Returns whether the row takes it: not when all of it shows.
    public turnWheel(e: WheelEvent): boolean {
        if (!this.canScroll) return false;
        // One line or one page of a wheel that counts so.
        const unit = [1, 30, getOpeningLength(this.arrangement)][e.deltaMode];
        const isSideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
        const delta =
            (isSideways ? e.deltaX : e.deltaY) *
            unit *
            (isSideways && this.isReversed ? -1 : 1);
        const isFirstTurn = performance.now() - this.lastWheelTime > 250;
        this.lastWheelTime = performance.now();
        if (this.isMovingByItself) return true;
        if (!this.scrollTo(this.scroll + delta) && isFirstTurn && delta) {
            this.nudge(delta > 0);
        }
        return true;
    }

    // Moves the row by a key. Returns whether the key is one that does.
    public pressKey(key: string): boolean {
        const [backKey, forwardKey] = this.isUpright
            ? ["ArrowUp", "ArrowDown"]
            : this.isReversed
              ? ["ArrowRight", "ArrowLeft"]
              : ["ArrowLeft", "ArrowRight"];
        if (key === backKey || key === "PageUp") this.scrollStep(false);
        else if (key === forwardKey || key === "PageDown")
            this.scrollStep(true);
        else if (key === "Home") this.glideTo(0);
        else if (key === "End") this.glideTo(this.arrangement.maxScroll);
        else return false;
        return true;
    }
}

type Side = "left" | "right" | "up" | "down";

// What a drawer shows to scroll it with: buttons at its ends, or a scrollbar, and a button over each stack of cards. None of it is saved.
class DrawerControlElements {
    private readonly back: HTMLElement;
    private readonly forward: HTMLElement;
    private readonly startStack: HTMLElement;
    private readonly endStack: HTMLElement;
    private readonly bar: HTMLElement;
    private readonly thumb: HTMLElement;
    private arrangement: DrawerArrangement | undefined;

    public constructor(
        private readonly drawer: HTMLElement,
        step: (isForward: boolean) => void,
        private readonly scrollTo: (scroll: number) => void,
        private readonly areNeeded: boolean,
    ) {
        const doc = drawer.ownerDocument;
        listenForPresses(doc);
        const words = getDrawerWords();
        const makeButton = (label: string, isForward: boolean) => {
            const button = doc.createElement("button");
            button.type = "button";
            button.setAttribute("aria-label", label);
            button.addEventListener("click", (e) => {
                // In bloom-player, a click would otherwise also toggle the toolbars.
                e.preventDefault();
                e.stopPropagation();
                step(isForward);
            });
            return button;
        };
        const makeArrow = (label: string, isForward: boolean) => {
            // Not disabled at its end, where it still answers with a nudge.
            const arrow = makeButton(label, isForward);
            // It points right, and the stylesheet turns it.
            const icon = makeSvgIcon(
                doc,
                "M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6z",
                32,
            );
            icon.setAttribute("aria-hidden", "true");
            arrow.appendChild(icon);
            return arrow;
        };
        this.back = makeArrow(words.back, false);
        this.forward = makeArrow(words.forward, true);
        this.startStack = makeButton(words.back, false);
        this.endStack = makeButton(words.forward, true);
        this.bar = doc.createElement("div");
        this.thumb = doc.createElement("div");
        this.thumb.className = "game-drawer-thumb";
        this.bar.appendChild(this.thumb);
        // The keyboard scrolls the drawer itself.
        this.bar.setAttribute("aria-hidden", "true");
        this.bar.addEventListener("pointerdown", this.takeThumb);
        this.bar.addEventListener("click", (e) => e.stopPropagation());
    }

    public remove() {
        [
            this.back,
            this.forward,
            this.startStack,
            this.endStack,
            this.bar,
        ].forEach((elt) => elt.remove());
    }

    public show(arrangement: DrawerArrangement, scroll: number) {
        this.arrangement = arrangement;
        const { isUpright, isReversed, isStacking, maxScroll } = arrangement;
        const { controls } = getDrawerOptions(this.drawer);
        const canScroll = maxScroll > 0;
        // When the reader has only swiping, the author gets buttons over the row, which take no room from it.
        const areOver = this.areNeeded && controls === "none" && !isStacking;
        const hasButtons = canScroll && (controls === "buttons" || areOver);
        let sides: [Side, Side] = ["left", "right"];
        if (isUpright) sides = ["up", "down"];
        else if (isReversed) sides = ["right", "left"];
        const setArrow = (arrow: HTMLElement, side: Side, isOff: boolean) => {
            this.setClass(
                arrow,
                "game-drawer-arrow",
                `game-drawer-arrow-${side}`,
                isOff && "game-drawer-arrow-off",
                areOver && "game-drawer-arrow-over",
            );
            if (arrow.getAttribute("aria-disabled") !== `${isOff}`) {
                arrow.setAttribute("aria-disabled", `${isOff}`);
            }
            this.setShown(arrow, hasButtons);
        };
        setArrow(this.back, sides[0], scroll < 0.5);
        setArrow(this.forward, sides[1], scroll > maxScroll - 0.5);
        this.showStacks(arrangement, scroll);
        this.showBar(canScroll && controls === "scrollbar", scroll);
    }

    // Each stack is one button, which covers whatever of it shows: up to the first card that is in none.
    private showStacks(arrangement: DrawerArrangement, scroll: number) {
        const { ranks, maxScroll, isStacking } = arrangement;
        const length = getOpeningLength(arrangement);
        let from: number | undefined;
        let to = length;
        ranks.forEach((rank) => {
            const shown = getShownRank(arrangement, rank, scroll);
            if (shown.cardsOver > 0.02) return;
            from = from ?? shown.along;
            to = shown.along + rank.length;
        });
        const isShown = isStacking && maxScroll > 0;
        this.setClass(this.startStack, "game-drawer-stack");
        this.setClass(this.endStack, "game-drawer-stack");
        this.placeAlong(this.startStack, 0, from ?? 0);
        this.placeAlong(this.endStack, to, length - to);
        this.setShown(this.startStack, isShown && scroll > 0.5);
        this.setShown(this.endStack, isShown && scroll < maxScroll - 0.5);
    }

    private showBar(isShown: boolean, scroll: number) {
        const { isUpright, maxScroll } = this.arrangement!;
        this.setClass(
            this.bar,
            "game-drawer-bar",
            isUpright && "game-drawer-bar-upright",
        );
        this.setShown(this.bar, isShown);
        if (!isShown) return;
        const { room, length } = this.getThumb();
        this.placeAlong(this.bar, 0, room);
        this.placeAlong(
            this.thumb,
            (scroll / maxScroll) * (room - length),
            length,
            true,
        );
    }

    // The length of the bar, and of its thumb, which is never too short for a finger.
    private getThumb() {
        const room = getOpeningLength(this.arrangement!);
        const total = room + this.arrangement!.maxScroll;
        return {
            room,
            length: Math.min(room, Math.max(44, (room * room) / total)),
        };
    }

    // The thumb follows the pointer. A press beside it brings its middle there.
    private takeThumb = (down: PointerEvent) => {
        if (down.button !== 0) return;
        down.preventDefault();
        down.stopPropagation();
        const { bar } = this;
        const { isUpright, isReversed, maxScroll } = this.arrangement!;
        // Places on the screen, in the direction in which the row goes on.
        const at = (e: PointerEvent) => {
            if (isUpright) return e.clientY;
            return isReversed ? -e.clientX : e.clientX;
        };
        const startOf = (elt: HTMLElement) => {
            const box = elt.getBoundingClientRect();
            if (isUpright) return box.top;
            return isReversed ? -box.right : box.left;
        };
        const { room, length } = this.getThumb();
        const barBox = bar.getBoundingClientRect();
        const zoom = (isUpright ? barBox.height : barBox.width) / room || 1;
        const onThumb = at(down) - startOf(this.thumb);
        const grip =
            onThumb >= 0 && onThumb <= length * zoom
                ? onThumb
                : (length * zoom) / 2;
        const follow = (e: PointerEvent) => {
            const along = (at(e) - grip - startOf(bar)) / zoom;
            this.scrollTo((along / Math.max(1, room - length)) * maxScroll);
        };
        const stop = () => {
            bar.removeEventListener("pointermove", follow);
            bar.removeEventListener("pointerup", stop);
            bar.removeEventListener("pointercancel", stop);
        };
        bar.setPointerCapture(down.pointerId);
        bar.addEventListener("pointermove", follow);
        bar.addEventListener("pointerup", stop);
        bar.addEventListener("pointercancel", stop);
        follow(down);
    };

    // Puts something at this place along the opening of the drawer, or, for the thumb, along the bar that it is in.
    private placeAlong(
        elt: HTMLElement,
        along: number,
        length: number,
        isInBar = false,
    ) {
        const { isUpright, isReversed, opening } = this.arrangement!;
        const box = getBoxOf(this.drawer);
        let side = "left";
        let before = opening.left - box.left;
        if (isUpright) {
            side = "top";
            before = opening.top - box.top;
        } else if (isReversed) {
            side = "right";
            before = box.left + box.width - opening.left - opening.width;
        }
        const wanted: Record<string, string> = {
            top: "",
            left: "",
            right: "",
            width: "",
            height: "",
            [side]: toPx((isInBar ? 0 : before) + along),
            [isUpright ? "height" : "width"]: toPx(length),
        };
        for (const name of Object.keys(wanted)) {
            if (elt.style.getPropertyValue(name) !== wanted[name]) {
                elt.style.setProperty(name, wanted[name]);
            }
        }
    }

    private setClass(elt: HTMLElement, ...names: (string | false)[]) {
        // bloom-ui keeps it out of anything Bloom saves.
        const className = ["bloom-ui", kDrawerControlClass, ...names]
            .filter((name) => name)
            .join(" ");
        if (elt.className !== className) elt.className = className;
    }

    private setShown(elt: HTMLElement, isShown: boolean) {
        if (!isShown) {
            if (elt.parentElement) elt.remove();
        } else if (elt.parentElement !== this.drawer) {
            this.drawer.appendChild(elt);
        }
    }
}

const toPx = (n: number) => `${Math.round(n * 10) / 10}px`;
