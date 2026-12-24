import { expect, Page, test } from "@playwright/test";
import { PlayerPage } from "./playerPage";

// What the reader sees when the player cannot show a book: one that it cannot fetch, and one
// that needs a newer player than this one.

const kBook = "/testBooks/multibook-target1/index.htm";

// Opens the player on a book url without waiting for a page, since these books show none.
async function openPlayer(
    page: Page,
    bookUrl: string,
    params: Record<string, string> = {},
): Promise<void> {
    const query = new URLSearchParams({ url: bookUrl, ...params });
    await page.goto(`/bloomplayer.htm?${query.toString()}`);
}

test.describe("a book that cannot be fetched shows the load-failed icon and message", () => {
    const cases: {
        name: string;
        bookUrl: string;
        // Makes the fetch fail, when the server alone would not.
        breakFetch?: (page: Page) => Promise<unknown>;
        message: string;
        // The url that the message names as missing, if it names one.
        detail?: string;
    }[] = [
        {
            name: "a book folder that is not on the server",
            bookUrl: "/testBooks/no-such-book/index.htm",
            message: "This book (or some part of it) was not found.",
            detail: "/testBooks/no-such-book/index.htm",
        },
        {
            // The book's htm is there, but its meta.json is not.
            name: "a book that lacks one of its files",
            bookUrl: kBook,
            breakFetch: (page) =>
                page.route(/multibook-target1\/meta\.json/, (route) =>
                    route.fulfill({ status: 404, body: "" }),
                ),
            message: "This book (or some part of it) was not found.",
            detail: "/testBooks/multibook-target1/meta.json",
        },
        {
            // A /book/<id> url is how a link names another book on Bloom Library.
            name: "a /book/ url that names no book",
            bookUrl: "/book/no-such-book-id/index.htm",
            message: "We could not find that book.",
        },
        {
            // The browser gets no answer at all, so the message gives the raw error.
            name: "a book whose server does not answer",
            bookUrl: kBook,
            breakFetch: (page) =>
                page.route(/multibook-target1\/index\.htm/, (route) =>
                    route.abort("connectionrefused"),
                ),
            message: "There was a problem displaying this book: Network Error",
        },
    ];
    for (const c of cases) {
        test(c.name, async ({ page }) => {
            await c.breakFetch?.(page);
            await openPlayer(page, c.bookUrl);
            await expect(page.locator(".loadFailedIcon")).toBeVisible();
            const message = page.locator(".loadErrorMessage");
            await expect(message).toContainText(c.message);
            if (c.detail) {
                await expect(message.locator(".errorDetails")).toContainText(
                    c.detail,
                );
            } else {
                await expect(message.locator(".errorDetails")).toHaveCount(0);
            }
            // The player shows the failure in place of the book: no page, and no spinner.
            await expect(page.locator(".bloom-page")).toHaveCount(0);
            await expect(page.locator(".loadingSpinner")).toHaveCount(0);
        });
    }
});

test.describe("a book that needs a newer player says which feature needs it", () => {
    // A book lists what it needs in a FeatureRequirement meta element, which Bloom writes. The
    // player compares each BloomPlayerMinVersion with its own version, which is far below 100.
    async function serveBookRequiring(
        page: Page,
        requirements: { minVersion: string; featureId: string }[],
        // Where to fetch the book's htm from, when not from the url that the player asked for.
        fetchUrl?: (url: string) => string,
    ): Promise<void> {
        const content = JSON.stringify(
            requirements.map((r) => ({
                BloomDesktopMinVersion: "6.0",
                BloomPlayerMinVersion: r.minVersion,
                FeatureId: r.featureId,
                FeaturePhrase: `The ${r.featureId} feature`,
            })),
        );
        await page.route(/multibook-target1\/index\.htm/, async (route) => {
            const response = await route.fetch(
                fetchUrl ? { url: fetchUrl(route.request().url()) } : {},
            );
            const html = await response.text();
            if (!html.includes("<head>")) {
                throw new Error("test setup: the book's htm has no <head>");
            }
            await route.fulfill({
                response,
                body: html.replace(
                    "<head>",
                    `<head><meta name="FeatureRequirement" content='${content}' />`,
                ),
            });
        });
    }

    const kOneFeature = [{ minVersion: "100.0.0", featureId: "futureFeature" }];

    const hosts: { host?: string; wording: string }[] = [
        {
            host: "bloomreader",
            wording:
                "This book uses the feature futureFeature and requires a newer version of Bloom Reader to read it.",
        },
        {
            host: "bloompubviewer",
            wording:
                "This book uses the feature futureFeature and requires a newer version of BloomPUB Viewer to read it.",
        },
        {
            // A host that the player does not know by name is named as the host parameter gives it.
            host: "someOtherApp",
            wording:
                "This book uses the feature futureFeature and requires a newer version of someOtherApp to read it.",
        },
        {
            // A Reading App Builder app's name is not known, so the message names no program.
            host: "readerapp",
            wording:
                "This book uses the feature futureFeature and requires a newer version of the program you are using to read it.",
        },
        {
            wording:
                "This book uses the feature futureFeature and requires a newer version of the program you are using to read it.",
        },
    ];
    for (const h of hosts) {
        test(`with host=${h.host ?? "(none)"}`, async ({ page }) => {
            await serveBookRequiring(page, kOneFeature);
            await openPlayer(page, kBook, h.host ? { host: h.host } : {});
            const message = page.locator(".requiredVersionMessage");
            await expect(message).toContainText(h.wording);
            await expect(message).toContainText(
                "Please upgrade to the latest version.",
            );
            await expect(page.locator(".bloom-page")).toHaveCount(0);
        });
    }

    test("on Bloom Library, where the reader cannot upgrade anything", async ({
        page,
    }) => {
        // The player gives another message when its page is on bloomlibrary.org. The browser
        // never reaches that site: each request to it is answered from the e2e server.
        const e2eServer = new URL(test.info().project.use.baseURL!);
        const onE2eServer = (address: string) => {
            const url = new URL(address);
            url.protocol = e2eServer.protocol;
            url.host = e2eServer.host;
            return url.toString();
        };
        await page.route("http://bloomlibrary.org/**", async (route) => {
            await route.fulfill({
                response: await route.fetch({
                    url: onE2eServer(route.request().url()),
                }),
            });
        });
        // Registered last, so it answers for the book's htm before the route above.
        await serveBookRequiring(page, kOneFeature, onE2eServer);
        const query = new URLSearchParams({
            url: kBook,
            host: "bloomreader",
        });
        await page.goto(`http://bloomlibrary.org/bloomplayer.htm?${query}`);
        await expect(page.locator(".requiredVersionMessage")).toContainText(
            "This book uses the feature futureFeature. Unfortunately, bloomlibrary.org is not ready to display this book yet.",
        );
    });

    test("names the feature that needs the newest player, of several", async ({
        page,
    }) => {
        await serveBookRequiring(page, [
            { minVersion: "1.0.0", featureId: "oldFeature" },
            { minVersion: "200.0.0", featureId: "newestFeature" },
            { minVersion: "100.0.0", featureId: "newerFeature" },
        ]);
        await openPlayer(page, kBook, { host: "bloomreader" });
        await expect(page.locator(".requiredVersionMessage")).toContainText(
            "This book uses the feature newestFeature and requires a newer version of Bloom Reader",
        );
    });

    test("a book whose features this player has reads as usual", async ({
        page,
    }) => {
        await serveBookRequiring(page, [
            { minVersion: "1.0.0", featureId: "oldFeature" },
        ]);
        const player = new PlayerPage(page);
        await player.gotoBook(kBook, { host: "bloomreader" });
        await expect(page.locator(".requiredVersionMessage")).toHaveCount(0);
    });
});
