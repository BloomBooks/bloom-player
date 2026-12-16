import $ from "jquery";
import "jquery.nicescroll";
import {
    IsRunningOnBloomDesktop,
    kLegacyCanvasElementSelector,
} from "./dragActivityRuntime";

export const kSelectorForPotentialNiceScrollElements =
    ".bloom-translationGroup:not(.bloom-imageDescription) .bloom-editable.bloom-visibility-code-on, " +
    ".scrollable"; // we added .scrollable for branding cases where the boilerplate text also needs to scroll

// A cell of a table that Bloom Desktop's Insert Table makes.
const kTableCellSelector = ".bloom-cell";

// Add a "nice" scrollbar to the page if the content overflows.
export function addScrollbarsToPage(
    bloomPage: Element,
    pointerEventHandler?: (e: PointerEvent) => void,
): void {
    // Expected behavior for cover: "on the cover, which is has a very dynamic layout, we just don't do scrollbars"
    if (bloomPage.classList.contains("cover")) {
        return;
    }
    const isRunningOnBloomDesktop = IsRunningOnBloomDesktop(bloomPage);

    // on a browser so obsolete that it doesn't have IntersectionObserver (e.g., IE or Safari before 12.2),
    // we just won't get scrolling.
    if ("IntersectionObserver" in window) {
        // Attach overlaid scrollbar to all editables except canvas elements (e.g. comics)
        // Expected behavior for comic bubbles:  "we want overflow to show, but not generate scroll bars"
        let scrollBlocks: HTMLElement[] = [];
        let countOfObserversExpectedToReport = 0;
        let countOfObserversThatHaveReported = 0;
        $(bloomPage)
            .find(kSelectorForPotentialNiceScrollElements)
            .each((index, elt) => {
                // Process the blocks that are possibly overflowing.
                // Blocks that are overflowing will be configured to use niceScroll
                // so the user can scroll and see everything. That is costly, because
                // niceScroll leaks event listeners every time it is called. So we don't
                // want to use it any more than we need to.  (Is this true?) Also, niceScroll
                // somehow fails to work when our vertical alignment classes are applied;
                // probably something to do with the bloom-editables being display:flex
                // to achieve vertical positioning. We can safely remove those classes
                // if the block is overflowing, because there's no excess white space
                // to distribute.
                // Note: there are complications Bloom desktop handles in determining
                // accurately whether a block is overflowing. We don't handle those here.
                // If it is close enough to overflow to get a scroll bar, it's close
                // enough not to care whether extra white space is at the top, bottom,
                // or split (hence we can safely remove classes used for that).
                // And we'll risk sometimes adding niceScroll when we could (just)
                // have done without it.  Using the same code in Bloom Desktop and bloom-player
                // ensures consistent scrollbar behavior between the two.
                const firstChild = elt.firstElementChild;
                const lastChild = elt.lastElementChild;
                if (!firstChild || !lastChild) {
                    // no children, can't be overflowing
                    return;
                }

                // We need to know the scale of the page, because nicescroll doesn't handle
                // scaling when it comes to the padding that we add to the top and left of
                // the translationGroup element.  See BL-13796.
                let scale = 1;
                // bloom-player approach to setting the scale
                const scaleStyle = document.querySelector(
                    "style#scale-style-sheet",
                );
                if (scaleStyle) {
                    const match = scaleStyle.innerHTML.match(
                        /transform:[a-z0-9, ()]* scale\((\d+(\.\d+)?)\)/,
                    );
                    if (match) {
                        scale = parseFloat(match[1]);
                    }
                } else {
                    // Bloom Desktop approach to setting the scale
                    const scaleContainer = elt.closest(
                        "#page-scaling-container",
                    ) as HTMLElement;
                    if (scaleContainer) {
                        const scaleValue = scaleContainer.style.transform;
                        if (scaleValue && scaleValue.startsWith("scale(")) {
                            scale = parseFloat(
                                scaleValue.substring(6, scaleValue.length - 1),
                            );
                        }
                    }
                }
                // nicescroll doesn't provide a way to adjust the height of the scrollbar
                // ("rail"). Adjusting the height of the thumb ("cursor") is counterproductive
                // if the scrollbar height doesn't change, so we don't try to adjust that
                // aspect of the thumb.
                const { topAdjust, leftAdjust, thumbWidth } =
                    ComputeNiceScrollOffsets(scale, elt as HTMLElement);

                // A box is a bubble when the nearest canvas element or table cell around it is
                // a canvas element. A table can be a canvas element too, but a cell of one is
                // sized like any other text box, not to fit its text as a bubble is, so its
                // text gets a scroll bar on the same terms as any other box's.
                // (Bloom Desktop's isInCanvasElementOutsideTableCell is the same rule.)
                const isBubble = !!elt
                    .closest(
                        `${kTableCellSelector}, ${kLegacyCanvasElementSelector}`,
                    )
                    ?.matches(kLegacyCanvasElementSelector);

                // We don't really want continuous observation, but this is an elegant
                // way to find out whether each child is entirely contained within its
                // parent. Unlike computations involving coordinates, we don't have to
                // worry about whether borders, margins, and padding are included in
                // various measurements. We do need to check the first as well as the
                // last child, because if text is aligned bottom, any overflow will be
                // at the top.
                const observer = new IntersectionObserver(
                    (entries, ob) => {
                        // called more-or-less immediately for each child, but after the
                        // loop creates them all.
                        entries.forEach((entry) => {
                            countOfObserversThatHaveReported++;
                            ob.unobserve(entry.target); // don't want to keep getting them, or leak observers
                            if (!entry.target.parentElement) {
                                // We can't do anything with this target.  It must be in another DOM.  (BL-15508)
                                // I'm not sure how that can happen, but with iframes around, who knows?
                                return;
                            }
                            // In bloom desktop preview, we set width to 200% and then scale down by 50%.
                            // This can lead to intersection ratios very slightly less than 1, probably due
                            // to pixel rounding of some sort, when in fact the content fits comfortably.
                            // For example, in one case we got a boundingClientRect 72.433 high
                            // and an intersectionRect 72.416, for a ratio of 0.9998.
                            // If a block is 1000 pixels high and really overflowing by 1 pixel, the ratio
                            // will be 0.999. I think it's safe to take anything closer to 1 than that as
                            // 'not overflowing'.
                            let overflowing = entry.intersectionRatio < 0.999;

                            if (overflowing && isBubble) {
                                // We want to be less aggressive about putting scroll bars on bubbles.
                                // Most of the time, a bubble is very carefully sized to just fit the
                                // text. But the intersection observer wants it to fit a certain amount
                                // of white space as well. We want a scroll bar if it's overflowing
                                // really badly for some reason, but that's much more the exception
                                // than the rule, so better a little clipping when the bubble is badly
                                // sized than a scroll bar that isn't needed in one that is just right.
                                // Example: a bubble which appears to fit perfectly, 3 lines high:
                                // its clientHeight is 72; containing bloom-editable's is 59;
                                // lineHeight is 24px. IntersectionRatio computes to 59/72,
                                // which makes the 'overflow' 13. A ratio of 0.5 as we originally
                                // proposed would give us a scroll bar we don't want.
                                let maxBubbleOverflowLineFraction = 0.6;
                                if (
                                    entry.target !=
                                        entry.target.parentElement
                                            ?.firstElementChild ||
                                    entry.target !=
                                        entry.target.parentElement!
                                            .lastElementChild
                                ) {
                                    // Bubbles are center-aligned vertically. If this is not the only
                                    // child,the first and last will overflow above and below by about the
                                    // same amount. So we're only really looking at half the overflow on this para,
                                    // and should reduce the threshold.
                                    maxBubbleOverflowLineFraction /= 2;
                                }
                                const overflow =
                                    (1 - entry.intersectionRatio) *
                                    entry.target.clientHeight;
                                const lineHeightPx = window.getComputedStyle(
                                    entry.target,
                                ).lineHeight;
                                const lineHeight = parseFloat(
                                    // remove the trailing "px"
                                    lineHeightPx.substring(
                                        0,
                                        lineHeightPx.length - 2,
                                    ),
                                );
                                overflowing =
                                    overflow >
                                    lineHeight * maxBubbleOverflowLineFraction;
                            }
                            if (
                                overflowing &&
                                scrollBlocks.indexOf(
                                    entry.target.parentElement!,
                                ) < 0
                            ) {
                                scrollBlocks.push(entry.target.parentElement!);
                                // remove classes incompatible with niceScroll
                                const group =
                                    entry.target.parentElement!.parentElement!;
                                if (
                                    group.classList.contains(
                                        "bloom-vertical-align-center",
                                    )
                                ) {
                                    group.classList.remove(
                                        "bloom-vertical-align-center",
                                    );
                                    if (isRunningOnBloomDesktop)
                                        group.classList.add(
                                            "bloom-vertical-align-center-removed",
                                        );
                                }
                                if (
                                    group.classList.contains(
                                        "bloom-vertical-align-bottom",
                                    )
                                ) {
                                    group.classList.remove(
                                        "bloom-vertical-align-bottom",
                                    );
                                    if (isRunningOnBloomDesktop)
                                        group.classList.add(
                                            "bloom-vertical-align-bottom-removed",
                                        );
                                }
                                if (isBubble) {
                                    // This is a way of forcing it not to be display-flex, which doesn't
                                    // work with the nice-scroll-bar library we're using.
                                    // That library messes with the element style, so it seemed safer
                                    // not to do that myself.
                                    entry.target.parentElement!.classList.add(
                                        "scrolling-bubble",
                                    );
                                }
                            }
                            if (
                                countOfObserversThatHaveReported ===
                                countOfObserversExpectedToReport
                            ) {
                                // configure nicescroll...ideally only once for all of them
                                $(scrollBlocks).niceScroll({
                                    autohidemode: false,
                                    railoffset: {
                                        top: -topAdjust,
                                        left: -leftAdjust,
                                    },
                                    cursorwidth: thumbWidth,
                                    cursorcolor: "#000000",
                                    cursoropacitymax: 0.1,
                                    cursorborderradius: thumbWidth, // Make the corner more rounded than the 5px default.
                                });
                                scrollBlocks.forEach((block) =>
                                    placeRailAsScaled(
                                        // The type definition is not correct for getNiceScroll; it returns an array.
                                        (
                                            $(
                                                block,
                                            ).getNiceScroll() as unknown as INiceScrollInstance[]
                                        )[0],
                                    ),
                                );
                                setupSpecialMouseTrackingForNiceScroll(
                                    bloomPage,
                                    pointerEventHandler,
                                );
                                scrollBlocks = []; // Just in case it's possible to get callbacks before we created them all.
                            }
                        });
                    },
                    { root: elt },
                );
                countOfObserversExpectedToReport++;
                observer.observe(firstChild);
                if (firstChild !== lastChild) {
                    countOfObserversExpectedToReport++;
                    observer.observe(lastChild);
                }
            });
    }
}

// This method is copied from the nicescroll source code, albeit with some renamings and
// getting rid of jquery as much as possible.  This is how nicescroll determines the parent
// element that should have the inserted scrollbar elements.  If nothing is found by this
// method, nicescroll uses the body element.  Since the nicescroll release hasn't been updated
// since 2017, I feel safe in copying this method here in January 2025.
function getNiceScrollParent(elt: HTMLElement): HTMLElement | null {
    var parentElt =
        elt && elt.parentNode ? (elt.parentNode as HTMLElement) : null;
    while (
        parentElt &&
        parentElt.nodeType === Node.ELEMENT_NODE &&
        !/^BODY|HTML/.test(parentElt.nodeName)
    ) {
        const computed = window.getComputedStyle(parentElt);
        const position = computed.getPropertyValue("position");
        if (/fixed|absolute/.test(position)) return parentElt;
        const ov =
            computed.getPropertyValue("overflow-y") ||
            computed.getPropertyValue("overflow-x") ||
            computed.getPropertyValue("overflow") ||
            "";
        if (
            /scroll|auto/.test(ov) &&
            parentElt.clientHeight != parentElt.scrollHeight
        )
            return parentElt;
        if (($(parentElt).getNiceScroll() as any).length > 0) return parentElt;
        parentElt = parentElt.parentNode
            ? (parentElt.parentNode as HTMLElement)
            : null;
    }
    return null;
}

// nicescroll doesn't scale at all when nicescroll cannot find a scrollable area containing the
// element under the scaling div, and puts its scrollbar directly under the body. This method
// computes offset values to correct for that.  See BL-14112. When nicescroll does find such an
// area, placeRailAsScaled corrects the position instead, and this returns no offsets.
function ComputeNiceScrollOffsets(
    scale: number,
    elt: HTMLElement,
): { topAdjust: number; leftAdjust: number; thumbWidth: string } {
    let topAdjust = 0;
    let leftAdjust = 0;
    let thumbWidth = "12px"; // nicescroll calls the thumb a "cursor", but it's really a thumb
    if (scale !== 1) {
        const translationGroupDiv = elt.parentElement;
        if (
            !translationGroupDiv ||
            !translationGroupDiv.classList.contains("bloom-translationGroup")
        ) {
            // We don't know how to deal with this case, so we'll just return the default values.
            return { topAdjust, leftAdjust, thumbWidth };
        }
        if (!getNiceScrollParent(elt)) {
            // The nicescroll elements are added directly under the body element, which is presumably
            // outside the element that sets the scaling.  We need to adjust for the scaling of the
            // scrollbar position and size ourselves. See BL-14112.
            const splitPageComponentInner = translationGroupDiv.parentElement;
            if (!splitPageComponentInner) {
                // This should never happen, but if it does, we'll just return the default values.
                return { topAdjust, leftAdjust, thumbWidth };
            }
            // This seems to apply only to text-only pages which don't have any additional padding
            // to worry about: only the basic page dimensions given by the splitPageComponentInner
            // element.
            thumbWidth = `${12 * scale}px`;
            const top = splitPageComponentInner?.offsetTop;
            const right =
                splitPageComponentInner.offsetLeft +
                splitPageComponentInner.offsetWidth;
            topAdjust = -(top * (scale - 1));
            leftAdjust = -(right * (scale - 1));
        }
    }
    return { topAdjust, leftAdjust, thumbWidth };
}

// When nicescroll finds an element around the box to put its scrollbar ("rail") in, its viewport,
// it places the rail at the box's distance from the viewport as measured on screen. When the page
// is scaled, as Bloom Desktop's zoom and bloom-player's fit to the window scale it, that distance
// is already scaled, and the scaling then scales the rail's position again, so the rail lands too
// far from the viewport's corner: by a translation group's padding for most boxes, by much more
// for a box in a table cell (BL-17458). nicescroll measures the distance each time it places the
// rail, so this makes each measurement come out in the viewport's own, unscaled pixels.
function placeRailAsScaled(scroller: INiceScrollInstance | undefined) {
    if (
        !scroller ||
        !scroller.viewport ||
        scroller.isfixed ||
        scroller.bloomPlacesRailAsScaled
    )
        return;
    scroller.bloomPlacesRailAsScaled = true;
    const viewport = scroller.viewport[0];
    const screenOffset = scroller.getOffset;
    scroller.getOffset = () => {
        const offset = screenOffset();
        const scale =
            viewport.getBoundingClientRect().width / viewport.offsetWidth || 1;
        return { top: offset.top / scale, left: offset.left / scale };
    };
    // Not resize(), which places nothing when the box has not moved since it last looked.
    scroller.updateScrollBar(scroller.view);
}

// The parts of the object that nicescroll makes for each scrolling box (what
// $(box).getNiceScroll()[0] returns) that placeRailAsScaled uses. nicescroll has no type
// definition for this object.
interface INiceScrollInstance {
    // The element that holds the rail; false when nicescroll puts the rail under the body.
    viewport: JQuery<HTMLElement> | false | undefined;
    // True when the box itself has position: fixed; nicescroll then has no viewport.
    isfixed: boolean;
    // The box's visible size, which updateScrollBar uses to size the rail.
    view: { w: number; h: number };
    // The box's offset from the viewport, which updateScrollBar uses to place the rail.
    getOffset: () => { top: number; left: number };
    // Places and sizes the rail.
    updateScrollBar: (view: { w: number; h: number }) => void;
    // Set by placeRailAsScaled so that it wraps getOffset only once.
    bloomPlacesRailAsScaled?: boolean;
}

export function setupSpecialMouseTrackingForNiceScroll(
    bloomPage: Element,
    pointerEventHandler?: (e: PointerEvent) => void,
) {
    bloomPage.removeEventListener(
        "pointerdown",
        listenForPointerDown as EventListener,
    ); // only want one!
    bloomPage.addEventListener(
        "pointerdown",
        listenForPointerDown as EventListener,
    );
    if (!pointerEventHandler) {
        return;
    }
    // The purpose of this is to prevent Swiper causing the page to be moved or
    // flicked when the user is trying to scroll on the page.  See BL-14079.
    for (const eventName of ["pointermove", "pointerup"]) {
        bloomPage.ownerDocument.body.addEventListener(
            eventName,
            pointerEventHandler as EventListener,
            {
                capture: true,
            },
        );
    }
}

// nicescroll doesn't properly scale the padding at the top and left of the
// scrollable area of the languageGroup divs when the page is scaled.  This
// method sets offset values to correct for this.  It is called whenever the
// entire window resizes, which also scales the page before this is called.
// See BL-13796.
export function fixNiceScrollOffsets(page: HTMLElement, scale: number) {
    page.querySelectorAll(kSelectorForPotentialNiceScrollElements).forEach(
        (group) => {
            // The type definition is not correct for getNiceScroll; we expect it to return an array.
            const groupNiceScroll = $(group).getNiceScroll() as any;
            if (groupNiceScroll && groupNiceScroll.length > 0) {
                let { topAdjust, leftAdjust, thumbWidth } =
                    ComputeNiceScrollOffsets(scale, group as HTMLElement);
                groupNiceScroll[0].opt.railoffset.top = -topAdjust;
                groupNiceScroll[0].opt.railoffset.left = -leftAdjust;
                groupNiceScroll[0].opt.cursorwidth = thumbWidth;
                groupNiceScroll[0].resize();
            }
        },
    );
}

// If the mouse down is in the thumb of a NiceScroll, we don't want to get a click
// event later even if the mouse up is outside that element.  Also, we want the
// scrolling to follow the mouse movement even if the mouse cursor leaves the thumb
// before the mouse button is released.
function listenForPointerDown(ev: PointerEvent) {
    if (
        ev.target instanceof HTMLDivElement &&
        (ev.target as HTMLDivElement).classList.contains("nicescroll-cursors")
    ) {
        (ev.target as HTMLDivElement).setPointerCapture(ev.pointerId);
        if (ev.pointerType === "mouse") {
            // Investigation shows that Swiper uses pointer event handlers and NiceScroll
            // uses mouse event handlers, so stopping the propagation of pointer events
            // doesn't effect the scrolling, but does stop the swiping.  See BL-14079.
            // Pointer capture affects mouse events as well as pointer events.
            ev.stopPropagation();
        }
    }
}

export function cleanupNiceScroll() {
    // Doing this cleanup is unfortunate overhead, but niceScrolls stick around too much,
    // including when the page divs they are on are removed because the page is not the
    // current page. This leads to performance issues, including the scrollbar getting darker
    // and darker as the nicescroll elements build up in the HTML.  This may also be the source
    // of the event listener leaks that was mentioned in an earlier comment.
    $("div.bloom-page")[0]
        ?.querySelectorAll(kSelectorForPotentialNiceScrollElements)
        .forEach((group) => {
            // The "as" cast is crucial here for this code to work.  For some reason,
            // the type returned by getNiceScroll() is not interpreted correctly and
            // the code silently fails to work, with length always being 0.
            // (bloom-player uses "as any" in this context, but "as JQuery" seems to
            // work as well and doesn't trigger an eslint warning.)
            const groupNiceScroll = $(
                group,
            ).getNiceScroll() as unknown as JQuery;
            if (groupNiceScroll && groupNiceScroll.length > 0) {
                groupNiceScroll.remove();
            }
            // Remove classes added to make the niceScroll work, and restore
            // classes that were removed to make the niceScroll work.
            if (group.classList.contains("scrolling-bubble")) {
                group.classList.remove("scrolling-bubble");
            }
            const groupParent = group.parentElement;
            if (!groupParent) return; // this should never happen, but just in case
            if (
                groupParent.classList.contains(
                    "bloom-vertical-align-center-removed",
                )
            ) {
                groupParent.classList.remove(
                    "bloom-vertical-align-center-removed",
                );
                groupParent.classList.add("bloom-vertical-align-center");
            }
            if (
                groupParent.classList.contains(
                    "bloom-vertical-align-bottom-removed",
                )
            ) {
                groupParent.classList.remove(
                    "bloom-vertical-align-bottom-removed",
                );
                groupParent.classList.add("bloom-vertical-align-bottom");
            }
            // Remove more debris left by niceScroll. See BL-14052.
            (group as HTMLElement).style.overflow = "";
            (group as HTMLElement).style.outline = "";
            (group as HTMLElement).style.width = "";
        });
}
