import { afterEach, describe, expect, it, vi } from "vitest";
import { doesPlayerVersionMeet } from "./playerVersion";

describe("doesPlayerVersionMeet", () => {
    it.each([
        "2.23.0-single-and-multiple-choice-games.2",
        "2.23.0-alpha.9",
        "2.23.0",
        "2.24.1-alpha.1",
    ])("%s plays a book that needs 2.23", (playerVersion) => {
        expect(doesPlayerVersionMeet(playerVersion, "2.23")).toBe(true);
    });

    it.each(["2.22.0-alpha.3", "2.22.0", "2.22.9"])(
        "%s refuses a book that needs 2.23",
        (playerVersion) => {
            expect(doesPlayerVersionMeet(playerVersion, "2.23")).toBe(false);
        },
    );
});

describe("a development build", () => {
    afterEach(() => {
        vi.doUnmock("../package.json");
    });

    it("whose package version is 0.0.0 counts as 99.99.99, as before", async () => {
        vi.resetModules();
        vi.doMock("../package.json", () => ({ default: { version: "0.0.0" } }));
        const { getBloomPlayerVersion } =
            await import("./diagnostic-info-control");

        expect(doesPlayerVersionMeet(getBloomPlayerVersion(), "2.23")).toBe(
            true,
        );
        expect(getBloomPlayerVersion()).toBe("99.99.99-dev");
        expect(doesPlayerVersionMeet(getBloomPlayerVersion(), "100.0")).toBe(
            false,
        );
    });
});
