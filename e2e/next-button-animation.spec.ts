import { expect, Locator, test } from "@playwright/test";
import {
    buttonsOfShownPage,
    dragPieceToTarget,
    giveWrongAnswer,
    kDragImagesPageId,
    openDragImagesPage,
    pressButton,
} from "./gameBook";

// Next asks for attention when it is the next thing to press (src/shared/nextButtonAnimation.ts). The unit tests cover when. Here the page has real sounds.

const isMoving = (button: Locator) =>
    button.evaluate((elt) =>
        elt.getAnimations().some((a) => !(a instanceof CSSTransition)),
    );

test("Next pulses as soon as the page is finished, during the sound of the answer, and nothing does before", async ({
    page,
}) => {
    await openDragImagesPage(page, [
        [
            `id="${kDragImagesPageId}"`,
            `id="${kDragImagesPageId}" data-next-button-animation="gentle-pulse" data-game-settings='{"allowTriesPerTask":3}'`,
        ],
    ]);
    const { check, tryAgain, showAnswer, next, playAgain } =
        buttonsOfShownPage(page);
    await giveWrongAnswer(page);
    await expect(tryAgain).toBeVisible();
    // Longer than Next waits.
    await page.waitForFunction(() =>
        Array.from(document.querySelectorAll("audio")).every(
            (a) => a.paused || a.ended || a.loop,
        ),
    );
    await expect(tryAgain).not.toHaveAttribute("data-waits");
    for (const button of [tryAgain, showAnswer])
        expect(await isMoving(button)).toBe(false);
    await pressButton(tryAgain);

    const count = await page
        .locator(".swiper-slide-active [data-draggable-id]")
        .count();
    for (let i = 0; i < count; i++) await dragPieceToTarget(page, i, "right");
    // Whether a sound of the page plays each time that Next moves.
    await page.evaluate(() => {
        const w = window as unknown as { movedInSound: boolean };
        w.movedInSound = false;
        setInterval(() => {
            const button = document.querySelector(".game-next-button");
            const moves = button
                ?.getAnimations()
                .some((a) => !(a instanceof CSSTransition));
            const plays = Array.from(document.querySelectorAll("audio")).some(
                (a) => !a.paused && !a.ended && !a.loop,
            );
            if (moves && plays) w.movedInSound = true;
        }, 20);
    });
    await pressButton(check);
    await expect.poll(() => isMoving(next)).toBe(true);
    expect(await isMoving(playAgain)).toBe(false);
    await expect
        .poll(() =>
            page.evaluate(
                () =>
                    (window as unknown as { movedInSound: boolean })
                        .movedInSound,
            ),
        )
        .toBe(true);
});
