// What a tap on a piece does in a drag game whose pieces can be used by tapping (the drawer option "Tap" or "Tap or drag"). This is shared with Bloom.

// A target that could take the piece: whose target it is (data-target-of), and whether it has room.
export type TargetForTap = { targetOf: string | null; isFree: boolean };

/**
 * The index of the target that the tapped piece goes to, "ask" when the reader has to say which, or undefined when no target can take
 * it. The page never picks the right one of several different targets for the reader: it picks only where there is nothing to choose, because
 * one target is free, or because all that are free ask for the same piece.
 */
export function decideTapOnPiece(
    targets: TargetForTap[],
): number | "ask" | undefined {
    const free = targets.filter(({ isFree }) => isFree);
    if (free.length === 0) return undefined;
    const areAlike = free.every(
        ({ targetOf }) => targetOf !== null && targetOf === free[0].targetOf,
    );
    return free.length === 1 || areAlike ? targets.indexOf(free[0]) : "ask";
}
