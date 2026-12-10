import { expect, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// Test Case 575, "Bloom Reader Description Highlight": while the recording of
// a picture's image description plays, the player highlights that picture
// (front cover included) with a yellow border, and it does not highlight the
// picture while other text on the page plays.
//
// The fixture has a recorded description on two pictures, one for each
// layout that Bloom has saved pictures in:
// - the front cover's picture, in the layout before Bloom 6.2, where the
//   description is inside the picture's .bloom-imageContainer;
// - the content page's picture, in the layout of Bloom 6.2 and later, where
//   the description is beside the picture in its .bloom-canvas.
// Each page also has a recorded text that is not a description: the cover's
// title, and a sentence under the content page's picture.

const kBookUrl =
    "/testBooks/image-description-talking-book/image-description-talking-book.htm";

// The narration highlight color, @audioHighlighting in bloom-player-content.less.
const kHighlightYellow = "rgb(254, 191, 0)";

interface HighlightedPicture {
    // "cover" or "content": the page that the highlighted element is on.
    page: string;
    // The highlighted element's own class: bloom-imageContainer or bloom-canvas.
    kind: string;
    containsPicture: boolean;
    borderWidth: string;
    borderColor: string;
}

interface Moment {
    // The id of the recording that has the narration highlight.
    playing: string;
    pictures: HighlightedPicture[];
}

// Runs in the page before the player starts. Each time the narration
// highlight moves, it notes which recording now has it and which pictures
// carry the picture highlight, with how they are drawn, in
// window.__narrationMoments.
function recordWhatIsHighlighted() {
    const moments: Moment[] = [];
    (window as any).__narrationMoments = moments;
    const kRecordings = [
        "cover-title",
        "cover-description",
        "page-description",
        "page-text",
    ];
    let last = "";
    new MutationObserver(() => {
        const playing = kRecordings.filter((id) =>
            document.getElementById(id)?.classList.contains("ui-audioCurrent"),
        );
        const pictures = Array.from(
            document.querySelectorAll(".ui-audioCurrentImg"),
        ).map((element) => {
            const style = getComputedStyle(element);
            return {
                page: element
                    .closest(".bloom-page")
                    ?.classList.contains("outsideFrontCover")
                    ? "cover"
                    : "content",
                kind: element.classList.contains("bloom-canvas")
                    ? "bloom-canvas"
                    : element.classList.contains("bloom-imageContainer")
                      ? "bloom-imageContainer"
                      : element.className,
                containsPicture: !!element.querySelector("img"),
                borderWidth: style.borderTopWidth,
                borderColor: style.borderTopColor,
            };
        });
        const moment = { playing: playing.join(","), pictures };
        const key = JSON.stringify(moment);
        if (key !== last && playing.length) {
            last = key;
            moments.push(moment);
        }
    }).observe(document, {
        attributes: true,
        attributeFilter: ["class"],
        subtree: true,
    });
}

async function momentsWhile(
    page: import("@playwright/test").Page,
    recording: string,
): Promise<Moment[]> {
    await expect
        .poll(
            () =>
                page.evaluate(
                    (id) =>
                        ((window as any).__narrationMoments as Moment[]).some(
                            (m) => m.playing === id,
                        ),
                    recording,
                ),
            {
                message: `the narration highlight reaches ${recording}`,
                timeout: 15_000,
            },
        )
        .toBe(true);
    return page.evaluate(
        (id) =>
            ((window as any).__narrationMoments as Moment[]).filter(
                (m) => m.playing === id,
            ),
        recording,
    );
}

function expectOnlyPictureHighlighted(
    moments: Moment[],
    page: string,
    kind: string,
) {
    for (const moment of moments) {
        expect(moment.pictures, `while ${moment.playing} plays`).toEqual([
            {
                page,
                kind,
                containsPicture: true,
                borderWidth: "5px",
                borderColor: kHighlightYellow,
            },
        ]);
    }
}

function expectNoPictureHighlighted(moments: Moment[]) {
    for (const moment of moments) {
        expect(moment.pictures, `while ${moment.playing} plays`).toEqual([]);
    }
}

test("[Test Case ID 575] each picture with a recorded image description, front cover included, is highlighted in yellow while its description plays", async ({
    page,
}) => {
    await page.addInitScript(recordWhatIsHighlighted);
    const player = new PlayerPage(page);
    await player.gotoBook(kBookUrl);

    // The front cover: the picture is highlighted while its description
    // plays, and not while the title plays.
    expectOnlyPictureHighlighted(
        await momentsWhile(page, "cover-description"),
        "cover",
        "bloom-imageContainer",
    );
    expectNoPictureHighlighted(await momentsWhile(page, "cover-title"));

    // The content page.
    for (let turns = 0; turns < 6; turns++) {
        if (await player.activePage().locator("#page-description").count()) {
            break;
        }
        await player.goToNextPage();
    }
    await expect(player.activePage().locator("#page-description")).toHaveCount(
        1,
    );
    expectOnlyPictureHighlighted(
        await momentsWhile(page, "page-description"),
        "content",
        "bloom-canvas",
    );
    expectNoPictureHighlighted(await momentsWhile(page, "page-text"));
});
