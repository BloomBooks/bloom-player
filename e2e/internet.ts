import { BrowserContext, Page, Request } from "@playwright/test";

// The player loads its analytics script from bloomlibrary.org as it starts, and the browser reports the page as loaded only after that. So without this, a test is as fast
// as that server, and fails when it does not answer. analytics.spec.ts, which is about that script, does not use this.

const kAnalyticsScript = /^https:\/\/bloomlibrary\.org\/analytics[^/]*\.js/;

const contexts = new WeakSet<BrowserContext>();

// Answers the analytics script with an empty one, so that nothing is reported. Says it on the console when the test asks anything else of the internet. Call it before the
// player opens.
export async function stayOffTheInternet(page: Page): Promise<void> {
    const context = page.context();
    if (contexts.has(context)) return;
    contexts.add(context);
    await context.route(kAnalyticsScript, (route) =>
        route.fulfill({ contentType: "text/javascript", body: "" }),
    );
    const report = (request: Request, how: string) => {
        const { protocol, hostname, host, pathname } = new URL(request.url());
        if (
            protocol.startsWith("http") &&
            !["localhost", "127.0.0.1"].includes(hostname)
        ) {
            console.log(
                `A test asked the internet for ${host}${pathname} (${how})`,
            );
        }
    };
    context.on("response", async (response) => {
        // What the test answers itself has no server.
        const server = await response.serverAddr().catch(() => null);
        if (server) report(response.request(), `${response.status()}`);
    });
    context.on("requestfailed", (request) => report(request, "failed"));
}
