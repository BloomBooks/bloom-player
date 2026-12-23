import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import path from "node:path";

/**
 * Serves the test books from an origin of its own, as Amazon S3 serves the books of Bloom Library: a
 * browser may keep a file, and only the answer to a request that names its origin says that scripts
 * may read the file. It also answers for the reviewComments function, that no book has comments,
 * because a test that uses page.route, as FakeReviewServer does, gets no browser cache.
 */
export async function startBookServer(): Promise<{
    url: string;
    stop: () => void;
}> {
    const server = createServer(async (request, response) => {
        const { pathname } = new URL(request.url!, "http://localhost");
        if (request.headers.origin || request.method === "OPTIONS") {
            response.setHeader("Access-Control-Allow-Origin", "*");
            response.setHeader("Access-Control-Allow-Headers", "*");
        }
        if (request.method === "OPTIONS") {
            response.writeHead(204).end();
        } else if (pathname.startsWith("/reviewComments/")) {
            response.setHeader("Content-Type", "application/json");
            response.end(JSON.stringify({ threads: [] }));
        } else {
            response.setHeader("Cache-Control", "max-age=3600");
            if (pathname.endsWith(".svg")) {
                response.setHeader("Content-Type", "image/svg+xml");
            }
            const file = path.join("public", decodeURIComponent(pathname));
            await readFile(file).then(
                (content) => response.end(content),
                () => response.writeHead(404).end(),
            );
        }
    });
    await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
    );
    return {
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        stop: () => {
            server.close();
            server.closeAllConnections();
        },
    };
}
