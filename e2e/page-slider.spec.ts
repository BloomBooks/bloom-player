import { expect, Locator, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// [Test Case ID 195] Bloom Reader Page Slider: the bar under the page that
// shows the page number (the "page chooser bar", a MUI Slider in
// bloom-player-controls.tsx) takes the reader to a page both when they drag
// its knob and when they click a spot on it. Bloom Reader, BloomPUB Viewer
// and Bloom Library's READ view all show this same bar from bloom-player.
//
// multibook-target1's pages, in order: front cover (1), inside front cover
// (2), title page (3), credits (4), the crab content page (5), inside back
// cover (6), outside back cover (7). The bar's values are those positions.

const pageCount = 7;

function pageChooserBar(page: Page): Locator {
    return page.locator("#pageNumberControl .MuiSlider-root");
}

function knob(page: Page): Locator {
    return page.locator("#pageNumberControl [role=slider]");
}

// The point on the bar that stands for the given page position. MUI lays the
// values out evenly from the bar's left edge (min) to its right edge (max).
async function pointForPosition(
    page: Page,
    position: number,
): Promise<{ x: number; y: number }> {
    const box = await pageChooserBar(page).boundingBox();
    if (!box) throw new Error("the page chooser bar has no box");
    return {
        x: box.x + ((position - 1) / (pageCount - 1)) * box.width,
        y: box.y + box.height / 2,
    };
}

async function openBookWithBar(page: Page): Promise<PlayerPage> {
    const player = new PlayerPage(page);
    await player.gotoBook("/testBooks/multibook-target1/index.htm");
    await expect(
        player.activePage(),
        "test setup: the book should open on its cover",
    ).toHaveClass(/outsideFrontCover/);
    await expect(knob(page)).toHaveAttribute(
        "aria-valuemax",
        String(pageCount),
    );
    await expect(knob(page)).toHaveAttribute("aria-valuenow", "1");
    return player;
}

test("[Test Case ID 195] dragging the page slider's knob goes to the page where it is let go", async ({
    page,
}) => {
    const player = await openBookWithBar(page);

    const knobBox = await knob(page).boundingBox();
    if (!knobBox) throw new Error("the page slider's knob has no box");
    const target = await pointForPosition(page, 5);

    await page.mouse.move(
        knobBox.x + knobBox.width / 2,
        knobBox.y + knobBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 15 });

    // While the knob is held, the bar shows where it is, and the page waits
    // for the reader to let go (onChangeCommitted).
    await expect(knob(page)).toHaveAttribute("aria-valuenow", "5");
    await expect(player.activePage()).toHaveClass(/outsideFrontCover/);

    await page.mouse.up();
    await player.shouldSeePageText("This is the crab page the green book");
    await expect(knob(page)).toHaveAttribute("aria-valuenow", "5");

    // Dragging back toward the start goes back.
    const knobBox2 = await knob(page).boundingBox();
    if (!knobBox2) throw new Error("the page slider's knob has no box");
    const back = await pointForPosition(page, 3);
    await page.mouse.move(
        knobBox2.x + knobBox2.width / 2,
        knobBox2.y + knobBox2.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(back.x, back.y, { steps: 15 });
    await page.mouse.up();
    await expect(player.activePage()).toHaveClass(/titlePage/);
    await expect(knob(page)).toHaveAttribute("aria-valuenow", "3");
});

test("[Test Case ID 195] clicking a spot on the page slider goes to that page", async ({
    page,
}) => {
    const player = await openBookWithBar(page);

    const last = await pointForPosition(page, pageCount);
    await page.mouse.click(last.x, last.y);
    await player.shouldSeePageText("This is the back cover of the green book");
    await expect(knob(page)).toHaveAttribute(
        "aria-valuenow",
        String(pageCount),
    );

    const credits = await pointForPosition(page, 4);
    await page.mouse.click(credits.x, credits.y);
    await expect(player.activePage()).toHaveClass(/credits/);
    await expect(knob(page)).toHaveAttribute("aria-valuenow", "4");
});

test("[Test Case ID 195] the page slider follows pages turned another way", async ({
    page,
}) => {
    const player = await openBookWithBar(page);

    await player.goToNextPage();
    await expect(player.activePage()).toHaveClass(/insideFrontCover/);
    await expect(knob(page)).toHaveAttribute("aria-valuenow", "2");

    await player.goToNextPage();
    await expect(player.activePage()).toHaveClass(/titlePage/);
    await expect(knob(page)).toHaveAttribute("aria-valuenow", "3");
});
