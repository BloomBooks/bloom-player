// Whether the page shows that an answer is right or wrong, or shows the answer itself. Then nothing on it
// is to be chosen or dragged. This is shared with Bloom.
export const isResultShowing = (page: HTMLElement): boolean =>
    [
        "drag-activity-correct",
        "drag-activity-wrong",
        "drag-activity-solution",
    ].some((state) => page.parentElement?.classList.contains(state));
