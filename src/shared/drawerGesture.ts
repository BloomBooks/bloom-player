// What a finger, a pen or the mouse means in a drawer of a game page (gameDrawerPlay.ts), and how the row moves with it and after it. All of
// it is arithmetic, with no page. This is shared with Bloom.

// How far something moves before it is no tap. A finger is less steady than a mouse.
export const kTouchSlop = 8;
export const kMouseSlop = 4;
// A movement at least this far off the direction of the row, in degrees, pulls the thing out. It is less than half of a right angle, because
// pulling something to a target is seldom straight, while a swipe along the row mostly is.
export const kPullAngle = 35;
// Holding still for this long picks the thing up, for a target that lies in the direction of the row.
export const kHoldMs = 300;

// Where the pointer is: along the row and across it, in pixels of the screen, and when, in milliseconds.
export type GesturePoint = { along: number; across: number; time: number };

export type GestureRules = {
    // Whether the thing under the pointer is a piece that can come out.
    canPickUp: boolean;
    // False when the author has turned off that a swipe scrolls.
    swipeScrolls: boolean;
    slop: number;
    // The long edges of the drawer, in the pixels of `across`.
    edges: { from: number; to: number };
};

// "none": it means nothing yet, or, at the end, nothing at all.
export type GestureMeaning = "none" | "tap" | "scroll" | "pickUp";

// What the movement means, given all its points so far, from where the pointer went down. "pickUp" can follow "scroll", when
// the pointer leaves the drawer. isReleased says that the last point is where it went up.
export function decideGesture(
    points: GesturePoint[],
    rules: GestureRules,
    isReleased = false,
): GestureMeaning {
    const [down] = points;
    const last = points[points.length - 1];
    // The first point that was no longer near where the pointer went down decides, whatever comes after.
    const decisive = points.find(
        (point) => getDistance(down, point) >= rules.slop,
    );
    const heldUntil = (decisive ?? last).time - down.time;
    if (rules.canPickUp && heldUntil >= kHoldMs) return "pickUp";
    if (!decisive) return isReleased ? "tap" : "none";
    if (!rules.swipeScrolls) return rules.canPickUp ? "pickUp" : "none";
    if (!rules.canPickUp) return "scroll";
    const angle =
        (Math.atan2(
            Math.abs(decisive.across - down.across),
            Math.abs(decisive.along - down.along),
        ) *
            180) /
        Math.PI;
    if (angle >= kPullAngle) return "pickUp";
    const hasLeft = points.some(
        ({ across }) => across < rules.edges.from || across > rules.edges.to,
    );
    return hasLeft ? "pickUp" : "scroll";
}

const getDistance = (a: GesturePoint, b: GesturePoint) =>
    Math.hypot(a.along - b.along, a.across - b.across);

// How fast the pointer was going along the row as it left, in pixels each millisecond: 0 when it had come to rest.
export function getSpeedAlong(points: GesturePoint[]): number {
    const last = points[points.length - 1];
    const recent = points.filter(({ time }) => last.time - time <= 80);
    const first = recent[0];
    return last.time > first.time
        ? (last.along - first.along) / (last.time - first.time)
        : 0;
}

// Past its ends the row goes on with the finger, but less and less, as on an iPhone: 0.55 of the way at first, and never as far as the
// drawer is long.
const kPull = 0.55;

/** How far past the end the row shows when the finger has pulled it this far past. */
export function stretch(pulled: number, lengthOfDrawer: number): number {
    if (!lengthOfDrawer) return 0;
    const size = Math.abs(pulled);
    const shown =
        (1 - 1 / ((size * kPull) / lengthOfDrawer + 1)) * lengthOfDrawer;
    return pulled < 0 ? -shown : shown;
}

/** How far a finger has pulled a row that shows this far past its end: what stretch() turns round. */
export function unstretch(shown: number, lengthOfDrawer: number): number {
    const size = Math.min(Math.abs(shown), lengthOfDrawer * 0.95);
    const pulled =
        ((1 / (1 - size / lengthOfDrawer) - 1) * lengthOfDrawer) / kPull;
    return shown < 0 ? -pulled : pulled;
}

// A row that moves by itself: where it is, and how fast it goes, in pixels each millisecond.
export type Motion = { position: number; speed: number };

// How long a glide takes to lose most of its speed, in milliseconds.
const kGlideMs = 325;
// How stiff the spring at the ends is. The row is back in about a quarter of a second, without swinging.
const kSpring = 0.02;

/**
 * The motion this many milliseconds later: gliding and slowing down between the ends of the row, 0 and maxScroll, and pulled back by a spring past
 * them. Undefined when it has come to rest between the ends.
 */
export function moveOn(
    { position, speed }: Motion,
    maxScroll: number,
    ms: number,
): Motion | undefined {
    const endNear = (at: number) => Math.max(0, Math.min(at, maxScroll));
    // In steps of a millisecond, because a slow frame would otherwise throw the row about.
    for (let i = 0; i < Math.min(ms, 100); i++) {
        const past = position - endNear(position);
        if (past !== 0) {
            speed += -kSpring * kSpring * past - 2 * kSpring * speed;
            const next = position + speed;
            // The spring brings it to its end, and not past that into the row again.
            if (
                next !== endNear(next) &&
                Math.sign(next - endNear(next)) === Math.sign(past)
            ) {
                position = next;
            } else {
                return undefined;
            }
            if (Math.abs(past) < 0.3 && Math.abs(speed) < 0.01)
                return undefined;
        } else {
            speed *= Math.exp(-1 / kGlideMs);
            if (Math.abs(speed) < 0.02) return undefined;
            position += speed;
        }
    }
    return { position, speed };
}
