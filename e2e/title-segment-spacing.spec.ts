import { expect, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// Test Case 185, "Playback Spacing With Segments" (BL-12675): a cover title
// recorded as one text box and split into phrases keeps the space between
// its phrases while each phrase is highlighted. The player shows the
// highlighted phrase of a Title-On-Cover-style title as an inline-block,
// which on its own drops a space at the start or end of the phrase, so
// "A berete |ae" read as "A bereteae" while the first phrase played.
//
// The fixture is in the Device 16x9 Portrait layout, as the case asks, and
// its cover title is two segments of one text-box recording,
// "A berete " and "ae a iana", with data-audiorecordingendtimes "1 2". A
// route moves the space into the second segment for the case where the
// segment marker came after the space instead of before it.

const kBookUrl = "/testBooks/segmented-title-talking-book";

const kSegmentPlacements = [
    { marker: "A berete |ae a iana", first: "A berete ", second: "ae a iana" },
    { marker: "A berete| ae a iana", first: "A berete", second: " ae a iana" },
];

interface Measurement {
    // From the right edge of "berete" to the left edge of "ae", in px.
    gap: number;
    // One space's width in the title's font, in px.
    spaceWidth: number;
    // Whether "berete" and "ae" are on the same line.
    sameLine: boolean;
}

// Runs in the page before the player starts. The first time each segment of
// the cover title gets the narration highlight, it measures the gap between
// the two phrases in the same task, before the next segment can take the
// highlight, and keeps it in window.__titleGaps by the segment's id.
function recordGapsWhenSegmentsAreHighlighted() {
    const gaps: Record<string, Measurement> = {};
    (window as any).__titleGaps = gaps;
    const textNodeOf = (span: Element) =>
        document
            .createTreeWalker(span, NodeFilter.SHOW_TEXT)
            .nextNode() as Text;
    const widthOf = (box: Element, text: string) => {
        const probe = document.createElement("span");
        probe.style.whiteSpace = "pre";
        probe.textContent = text;
        box.appendChild(probe);
        const width = probe.getBoundingClientRect().width;
        probe.remove();
        return width;
    };
    const measure = (box: Element): Measurement => {
        const first = textNodeOf(box.querySelector("#title-seg-1")!);
        const second = textNodeOf(box.querySelector("#title-seg-2")!);
        const lastWord = document.createRange();
        const lastWordStart = first.data.indexOf("berete");
        lastWord.setStart(first, lastWordStart);
        lastWord.setEnd(first, lastWordStart + 6);
        const firstWord = document.createRange();
        const firstWordStart = second.data.indexOf("ae");
        firstWord.setStart(second, firstWordStart);
        firstWord.setEnd(second, firstWordStart + 2);
        const lastRect = lastWord.getBoundingClientRect();
        const firstRect = firstWord.getBoundingClientRect();
        return {
            gap: firstRect.left - lastRect.right,
            spaceWidth: widthOf(box, "x x") - widthOf(box, "xx"),
            sameLine:
                Math.abs(firstRect.top - lastRect.top) < lastRect.height / 2,
        };
    };
    new MutationObserver(() => {
        const box = document.querySelector(".swiper-slide-active #title-box");
        if (!box) return;
        for (const id of ["title-seg-1", "title-seg-2"]) {
            if (
                !gaps[id] &&
                box
                    .querySelector(`#${id}`)
                    ?.classList.contains("ui-audioCurrent")
            ) {
                gaps[id] = measure(box);
            }
        }
    }).observe(document, {
        attributes: true,
        attributeFilter: ["class"],
        subtree: true,
    });
}

for (const placement of kSegmentPlacements) {
    test(`[Test Case ID 185] a cover title split as "${placement.marker}" keeps the space between its phrases while each plays`, async ({
        page,
    }) => {
        await page.route(
            "**/segmented-title-talking-book/segmented-title-talking-book.htm",
            async (route) => {
                const response = await route.fetch();
                const html = (await response.text()).replace(
                    '<span id="title-seg-1" class="bloom-highlightSegment">A berete </span><span id="title-seg-2" class="bloom-highlightSegment">ae a iana</span>',
                    `<span id="title-seg-1" class="bloom-highlightSegment">${placement.first}</span><span id="title-seg-2" class="bloom-highlightSegment">${placement.second}</span>`,
                );
                await route.fulfill({ response, body: html });
            },
        );
        await page.addInitScript(recordGapsWhenSegmentsAreHighlighted);

        const player = new PlayerPage(page);
        await player.gotoBook(kBookUrl);
        // The route gave the title the segments that this test is about.
        expect(
            await player
                .activePage()
                .locator("#title-seg-1")
                .evaluate((span) => span.textContent),
        ).toBe(placement.first);

        const gapWhile = async (id: string) => {
            await expect
                .poll(
                    () =>
                        page.evaluate(
                            (segment) => !!(window as any).__titleGaps[segment],
                            id,
                        ),
                    { timeout: 15_000 },
                )
                .toBe(true);
            return page.evaluate(
                (segment) =>
                    (window as any).__titleGaps[segment] as Measurement,
                id,
            );
        };
        for (const id of ["title-seg-1", "title-seg-2"]) {
            const measured = await gapWhile(id);
            expect(measured.sameLine, `${id}: same line`).toBe(true);
            expect(measured.spaceWidth, `${id}: space width`).toBeGreaterThan(
                2,
            );
            // The space between "berete" and "ae" is drawn: at least most of
            // a space's width separates the two words.
            expect(measured.gap, `${id}: gap`).toBeGreaterThan(
                measured.spaceWidth * 0.75,
            );
        }
    });
}
