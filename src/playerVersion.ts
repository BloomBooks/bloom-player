import { compareVersions } from "compare-versions";

/**
 * Whether a Bloom Player of version `playerVersion` can play a book that needs `requiredVersion`
 * (the BloomPlayerMinVersion that Bloom writes into the book's FeatureRequirement).
 *
 * A prerelease (2.23.0-alpha.9, 2.23.0-games-2027.1) is built from the code that will become that
 * release, so it counts as that release: semver alone ranks 2.23.0-alpha.9 below 2.23, and would
 * have every prerelease of 2.23 refuse a book that needs 2.23.
 */
export function doesPlayerVersionMeet(
    playerVersion: string,
    requiredVersion: string,
): boolean {
    const release = playerVersion.split(/[-+]/)[0];
    return compareVersions(release, requiredVersion) >= 0;
}
