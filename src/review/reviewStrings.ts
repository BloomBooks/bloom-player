import { createContext, useContext } from "react";
import { LocalizationManager } from "../l10n/localizationManager";

/** The languages to show the comments panel in, the most wanted first. */
export const ReviewLanguages = createContext<string[]>(["en"]);

/**
 * Gives a function that translates one of the "Review." strings in l10n/en/messages.json. Its last
 * argument gives the value for each {name} in the string.
 */
export function useReviewStrings(): (
    id: string,
    english: string,
    values?: { [name: string]: string },
) => string {
    const languages = useContext(ReviewLanguages);
    return (id, english, values = {}) =>
        LocalizationManager.getTranslation(
            `Review.${id}`,
            languages,
            english,
        ).replace(/\{(\w+)\}/g, (all, name) => values[name] ?? all);
}
