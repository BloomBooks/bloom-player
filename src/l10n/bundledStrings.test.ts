// Tests of the strings that the player bundles, with the real data.
// localizationManager.test.ts sets the manager up with its own sample data instead.
import { LocalizationManager } from "./localizationManager";

test("an English reader of a book whose other languages are Spanish and French gets English", () => {
    LocalizationManager.setUp();
    expect(
        LocalizationManager.getTranslation(
            "Audio.Pause",
            ["en", "es", "fr"],
            "x",
        ),
    ).toBe("Pause");
    expect(
        LocalizationManager.getTranslation("Button.Next", ["en", "es"], "x"),
    ).toBe("Next Page");
    // A Spanish reader still gets Spanish.
    expect(
        LocalizationManager.getTranslation("Audio.Pause", ["es", "en"], "x"),
    ).toBe("Pausar");
});
