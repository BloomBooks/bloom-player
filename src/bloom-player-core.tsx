/*
bloom-player-core is responsible for all the behavior of working through a book, but without any UI controls
(other than page turning).
*/
import * as React from "react";
import axios from "axios";
import Swiper, { SwiperInstance } from "react-id-swiper";
// This loads some JS right here that is a polyfill for the (otherwise discontinued) scoped-styles html feature.
// We use a patched version that fixes a bug with comma-separated selectors containing attribute selectors.
import "./scoped-styles-polyfill.js";
import "swiper/dist/css/swiper.min.css";
import "./bloom-player-ui.less";
import "./bloom-player-content.less";
import { kButtonsOfReader, listenForPresses } from "./shared/pressFeedback";
import "./bloom-player-pre-appearance-system-book.less";
import LiteEvent from "./shared/event";
import { Animation } from "./shared/animation";
import { IPageVideoComplete, Video } from "./video";
import { Music } from "./music";
import { LocalizationManager } from "./l10n/localizationManager";
import {
    reportAnalytics,
    reportPlaybackComplete,
    setAmbientAnalyticsProperties,
    updateBookProgressReport,
} from "./externalContext";
import {
    clearSoundLog,
    reportSoundsLogged,
    sendStringToBloomApi,
} from "./videoRecordingSupport";
import LangData from "./langData";

// Used to force the app bar (part of the controls) to be displayed,
// e.g. when we need to force the back button to appear when there is an error loading a book.
export const ForceShowAppBar = new LiteEvent<void>();

// See related comments in controlBar.tsx
import IconButton from "@material-ui/core/IconButton";
import ArrowBack from "@material-ui/icons/ArrowBackIosRounded";
import ArrowForward from "@material-ui/icons/ArrowForwardIosRounded";
import LoadFailedIcon from "@material-ui/icons/SentimentVeryDissatisfied";

import { ActivityManager } from "./activities/activityManager";
import { LegacyQuestionHandler } from "./activities/legacyQuizHandling/LegacyQuizHandler";
import { CircularProgress } from "@material-ui/core";
import { BookInfo } from "./bookInfo";
import {
    getThingUnderArrow,
    hasThingsToPress,
    isThingToPressNear,
} from "./thingsToPress";
import { BookInteraction } from "./bookInteraction";
import $ from "jquery";
import { getQueryStringParamAndUnencode } from "./utilities/urlUtils";
import {
    kLocalStorageDurationKey,
    kLocalStorageBookUrlKey,
} from "./bloomPlayerAnalytics";
import { autoPlayType } from "./bloom-player-controls";
import {
    setCurrentPage as setCurrentNarrationPage,
    currentPlaybackMode,
    setCurrentPlaybackMode,
    PlaybackMode,
    listenForPlayDuration,
    setTestIsSwipeInProgress,
    setLogNarration,
    setPlayerUrlPrefix,
    computeDuration,
    PageNarrationComplete,
    PlayFailed,
    PlayUnblocked,
    PlayCompleted,
    ToggleImageDescription,
    pauseNarration,
    getCurrentNarrationPage,
    playNarration,
    resumeUnfinishedNarration,
    hidingPage as hidingNarrationPage,
    pageHasAudio,
    setIncludeImageDescriptions,
    playAllSentences,
    abortNarrationPlayback,
} from "./shared/narration";
import { logSound } from "./videoRecordingSupport";
import {
    kLegacyCanvasElementSelector,
    playSoundOf,
    setStopVideosOfPage,
} from "./shared/dragActivityRuntime";
import {
    addScrollbarsToPage,
    kSelectorForPotentialNiceScrollElements,
} from "./shared/scrolling";
import {
    forgetGameScores,
    getValuesOfLastGame,
    isPlayerKeptOnPage,
    setLeaveGame,
    setReportGamePageChange,
    startScoreAgainForLinkTo,
} from "./shared/gamePagePlay";
import { showValuesOnPage } from "./shared/gameValues";
import { findGamesWithMenu, GameWithMenu } from "./gamesInBook";
import {
    chooseLevel,
    forgetChosenLevelsExceptOf,
    kGameAttribute,
    kGameButtonAttribute,
    kKindOfPageAttribute,
    kScorePage,
    numberLevelButtons,
    setPagesOfBook,
    kGameScriptAttribute,
    kLevelAttribute,
    readGamesOfBook,
    setGamesOfBook,
    writeScriptsOnPages,
} from "./shared/gamePageSettings";
import { setScriptedPageMediaPaused } from "./shared/scriptedGamePlay";
import { assembleStyleSheets } from "./stylesheets";
import {
    computeBookUrlParts,
    fixRelativeUrls,
    getBodyAttributes,
    loadBook,
} from "./bookLoader";
import { getPageSizeClass, setPageSizeClass } from "./pageSizing";
import {
    registerCurrentPlayer,
    unregisterCurrentPlayer,
} from "./currentPlayer";
import {
    showOrHideL1OnlyText,
    updateDivVisibilityByLangCode,
    updateOverlayPositionsByLangCode,
} from "./langVisibility";
import {
    canGoBack,
    checkClickForBookOrPageJump,
    tryPopPlayerHistory,
} from "./navigation";
import { getBloomPlayerVersion } from "./diagnostic-info-control";
import { compareVersions } from "compare-versions";
import { doesPlayerVersionMeet } from "./playerVersion";
import { ExpandLessSharp } from "@material-ui/icons";

// BloomPlayer takes a URL param that directs it to Bloom book.
// (See comment on sourceUrl for exactly how.)
// It displays pages from the book and allows them to be turned by dragging.
// On a wide screen, an option may be used to show the next and previous pages
// beside the current one.

interface IProps {
    // Url of the bloom book (folder). Should be a valid, well-formed URL
    // e.g. any special chars in the path or book title should be appropriately encoded
    // e.g. if title is C#, url should be http://localhost:8089/bloom/C:/PathToTemp/PlaceForStagingBook/C%23
    url: string;
    landscape: boolean; // whether viewing as landscape or portrait
    // ``paused`` allows the parent to control pausing of audio. We expect we may supply
    // a click/touch event callback if needed to support pause-on-touch.
    paused?: boolean;
    preferredUiLanguages: string[];

    pageStylesAreNowInstalled: () => void;
    onContentClick?: (event: any) => void;

    // reportBookProperties is called when book loaded enough to determine these properties.
    // Some of this is probably obsolete, since if the player is embedded in a iframe as we currently
    // require, only the containing BloomPlayerControls can make use of it. However, it's just
    // possible we might want it if we end up with rotation-related controls. Note that the
    // same information is made available via postMessage if the control's window has a parent.
    reportBookProperties?: (properties: {
        isRtl: boolean;
        landscape: boolean;
        // Logical additions, but we don't need them yet and they cost something to compute
        // hasActivities: boolean;
        // hasAnimation: boolean;
        canRotate: boolean;
        preferredLanguages: string[];
        pageNumbers: string[]; // one per page, from data-page-number; some empty
        internalUrl: string; // the URL the player is actually using (may change after following internal link)
    }) => void;

    // 'controlsCallback' feeds information about the book's contents and other things
    /// BloomPlayerControls needs back to it.
    // So far:
    // - the book's languages for the LanguageMenu to use
    // - whether the book has image descriptions or not.
    controlsCallback?: (
        bookLanguages: LangData[],
        bookHasImageDescriptions: boolean,
        // Provides the client a way to switch page numbers. It would feel more natural and React-y to
        // just pass current page number to bloom-player-controls as a property, but I don't think regenerating the whole
        // bloom-player-core to switch page numbers is a great idea.
        setCurrentPage?: (pageNo: number) => void,
    ) => void;

    // A callback the client may supply to be notified whether navigation buttons are being hidden for this page.
    hidingNavigationButtonsCallback?: (hiding: boolean) => void;

    // Allows the core to inform the controls that we have been forced to pause.
    // We use this when trying to play initially and that playback fails,
    // usually because the browser doesn't think the user has interacted with the page.
    // We set it false if we can detect that the user interacted, e.g., by clicking next.
    // Though we are no longer forced to be paused, we will stay paused unless the user
    // indicates he wants sound.
    // See BL-8864.
    setForcedPausedCallback?: (paused: boolean) => void;

    // Set by BloomPlayerControls -> ControlBar -> LanguageMenu
    // Changing this should modify bloom-visibility-code-on stuff in the DOM.
    activeLanguageCode: string;

    useOriginalPageSize?: boolean;

    reportPageProperties?: (properties: {
        hasAudio: boolean;
        hasMusic: boolean;
        hasVideo: boolean;
    }) => void;

    // Called each time a page is shown, once the page is really there.
    pageShown?: (page: {
        bookInstanceId: string;
        pageId: string;
        pageNumber: string; // empty for a page that shows no number, such as the cover
    }) => void;

    locationOfDistFolder: string;

    // may be "largeOutsideButtons" or "smallOutsideButtons" or empty.
    outsideButtonPageClass: string;

    hideSwiperButtons?: boolean;

    autoplay?: autoPlayType;

    extraClassNames?: string;

    skipActivities?: boolean;

    shouldReadImageDescriptions: boolean;

    imageDescriptionCallback: (inImageDescription: boolean) => void;

    // A callback the client may provide in order to be notified when the current page changes.
    pageChanged?: (n: number) => void;

    // Send a report to Bloom API about sounds that have been played (when we reach the end
    // of the book in autoplay).
    shouldReportSoundLog?: boolean;
    startPageIndex?: number; // the FIRST book opens at this page (0-based index into the list of pages, ignores visible page numbers)
    // count of pages to autoplay (only applies to autoplay=yes or motion) before stopping and reporting done.
    autoplayCount?: number;
}
export interface IPlayerState {
    pages: string[]; // of the book. First and last are empty in context mode.
    pageIdToIndexMap: { [key: string]: number }; // map from page id to page index

    // concatenated stylesheets the book references or embeds.
    // Make sure these are only set once per book or else
    // it wreaks havoc on scoped styles. See BL-9504.
    styleRules: string;

    importedBodyAttributes: {};

    // indicates current page, though typically not corresponding to the page
    // numbers actually on the page. This is an index into pages, and in context
    // mode it's the index of the left context page, not the main page.
    currentSwiperIndex: number;
    isLoading: boolean;
    loadFailed: boolean;
    loadErrorHtml: string;

    //When in touch mode (in chrome debugger at least), a touch on a navigation button
    //causes a click to be raised after the onTouchEnd(). This would normally try and
    //toggle the app bar. So we have onTouchStart() set this to true and then set to
    // false in the onClick handler. Sigh.
    ignorePhonyClick: boolean;

    // True if finishUp has completed when isNewBook is true.
    // I couldn't find any other way to know if the change in the landscape prop
    // should trigger a load of the current slide. Without this, we were trying
    // to load the initial slide multiple times when a book was landscape when
    // it was loaded the first time.
    isFinishUpForNewBookComplete: boolean;

    // Works in tandem with props.setForcedPausedCallback. If true, we need to call the callback
    // whenever something happens that would end the forced pause.
    // True represents a state where we wanted to be playing but cannot (see setPausedCallback).
    // If the user interacts, which we detect as anything that makes us change page,
    // we're no longer in a FORCED pause, though we may still be paused.
    inPauseForced: boolean;
    // the URL where we can actually find the htm file of the book we are currently showing.
    // in some cases it may (I think temporarily, because a redirection happens?) be
    // of the form <original host and port>/bookid when we follow a link within
    // a book. This is the URL we use to load the book and any of its parts that use
    // relative hrefs (as most do). It should not contain any hash (even if props.url does).
    bookUrl: string;
    startPageId?: string;
    startPageIndex?: number; // when given a startPageId, we convert it to an index once the new book is loaded.
    requiredVersion?: string; // if defined, a later version of BP that is required to read the current book.
    // True while the shown page keeps the player on it (shownPageKeepsPlayer), so that the
    // page-turn buttons show as disabled.
    playerIsKeptOnPage?: boolean;
    // Whether the shown page takes the reader's drags, so that a swipe does not turn it.
    pageTakesDrags?: boolean;
    // Whether the shown page has anything that the reader can press (thingsToPress.ts).
    pageHasThingsToPress?: boolean;
}

interface IPlayerPageOptions {
    hideNavigation?: boolean;
}

export class BloomPlayerCore extends React.Component<IProps, IPlayerState> {
    private readonly activityManager: ActivityManager = new ActivityManager();
    private readonly legacyQuestionHandler: LegacyQuestionHandler;

    private readonly initialPages: string[] = ["loading..."];
    private readonly initialStyleRules: string = "";
    private originalPageClass = "Device16x9Portrait";

    private bookInfo: BookInfo = new BookInfo();
    private bookInteraction: BookInteraction = new BookInteraction();
    private mustUseOriginalPageSize: boolean = false;

    private indicesOfPagesWhereWeShouldPreserveDOMState: any = {};
    // This is set true just before isLoading is set false. Therefore it is true during
    // the initial render that actually creates the main swiper, and through (typically) a few
    // more before things stabilize. It is cleared at the end of a timeout in finishUp() when
    // we are ready to start any audio or animation. Its purpose is twofold:
    // - during this phase, we want to force swiper to be on the desired startPage.
    // Once we're done with that process, we want to allow it to move.
    // - during this phase, we typically get notifications that swiper is on, or moving to,
    // the current page. These normally trigger audio and animation-related side effects. We don't
    // want those until we're ready to start.
    // Note: this is very similar to the !state.isFinishUpForNewBookComplete but at the moment
    // the latter doesn't get set false when we get a new URL (which might be a bug).
    // We don't need this to be state because we don't need a new render when it changes.
    // It might be a good thing to combine them somehow.
    private startingUpSwiper = true;

    // Timeouts created with setPlayerTimeout, so componentWillUnmount can cancel
    // any still pending. Timers that touch state or the swiper must use this
    // rather than window.setTimeout, or they fire after unmount (a React
    // "state update on an unmounted component" warning, or worse).
    private pendingTimeouts = new Set<number>();

    private setPlayerTimeout(action: () => void, delayMs: number): void {
        const id = window.setTimeout(() => {
            this.pendingTimeouts.delete(id);
            action();
        }, delayMs);
        this.pendingTimeouts.add(id);
    }

    constructor(props: IProps, state: IPlayerState) {
        super(props, state);
        // This.state.bookUrl is the URL we actually use to load the book and its parts.
        // It can get changed from the value set here when we follow an internal link.
        // In all normal operation, props.url starts with http, and this.state.bookUrl
        // is initially the same as props.url. But in some storybook cases, we pass what looks like
        // a relative url, and we need to convert it to a full one using the storybook origin.
        // See special cases in main.js for what our vite storybook server does with urls
        // starting with /book/ and /bloom/ and /s3/ and possibly others.
        // It is not good to just shorten it to a relative URL, because that basically means it
        // is relative to the site from which we get the bloom-player. Usually that's the same, but
        // for example when reading a book in bloomlibrary.org, the bookUrl is typically an S3 url,
        // while the player comes from bloomlibrary.org. (I think we must have a CORS exception
        // somehow to enable this.)
        const parsedUrl = props.url.startsWith("http")
            ? // normal production case: we look for everything relative to props.url itself
              new URL(props.url)
            : // special case, mainly (only AFAIK) for storybook: everything is based on the window url, which
              // will really be the iframe where bloom-player (or storybook) is running.
              // We take the origin of that iframe, then tack on everything after the origin
              // from props.url.
              new URL(props.url, window.location.origin);
        if (parsedUrl.hash) {
            this.state.startPageId = parsedUrl.hash.substring(1); // strip the "#"
            parsedUrl.hash = "";
        } else {
            // Copy into state because in a multi-book scenario, the prop.startPageIndex will
            // always be the initial value, but we don't want to just go to that page of
            // every book we open. After the first book, we can clear the state.startPageIndex.
            this.state.startPageIndex = props.startPageIndex;
        }
        this.state.bookUrl = parsedUrl.href;
        this.legacyQuestionHandler = new LegacyQuestionHandler(
            props.locationOfDistFolder,
        );
    }

    public readonly state: IPlayerState = {
        pages: this.initialPages,
        pageIdToIndexMap: {},
        styleRules: this.initialStyleRules,
        importedBodyAttributes: {},
        currentSwiperIndex: 0,
        isLoading: true,
        loadFailed: false,
        loadErrorHtml: "",
        ignorePhonyClick: false,
        isFinishUpForNewBookComplete: false,
        inPauseForced: false,
        bookUrl: "",
    };

    // The book url we were passed as a URL param.
    // May be a full url of the html file (eventually, typically, index.htm);
    // in this case, it must end with .htm (currently we do NOT support .html).
    // May be a url of a folder whose name is the book title, where the book has the same name,
    // e.g., .../X means the book is .../X/X.htm (NOT X.html)
    private sourceUrl: string;
    // The folder containing the html file.
    private urlPrefix: string;

    private metaDataObject: any | undefined;
    private htmlElement: HTMLHtmlElement | undefined;

    private animation: Animation;
    private music: Music;
    private video: Video;
    private videoList: string; // determined only if this.props.shouldReportSoundLog.

    private isPagesLocalized: boolean = false;

    private currentPage: HTMLElement | null = null;
    private currentPageIndex: number;
    private currentPageHasVideo: boolean;
    private currentPageHidesNavigationButtons: boolean = false;
    // The page-turn button that the present press began on; see getPageTurnButtonAt.
    private pageTurnButtonPressed: HTMLElement | null = null;

    private indexOflastNumberedPage: number;

    // These document/window handlers are instance fields so that
    // componentWillUnmount can remove exactly the same function objects it added.

    private handleWindowFocusEvent = () => this.handleWindowFocus();
    private handleWindowBlurEvent = () => this.handleWindowBlur();

    // Prevent unwanted behavior on things from getting to swiper where they might be interpreted as a drag.
    private handlePointerDownCapture = (event: PointerEvent) => {
        // A press that some handler prevents gets no mousedown, only a click, so whatever button an
        // earlier press began on must be forgotten here.
        this.pageTurnButtonPressed = null;
        if (
            // anything with a link
            (event.target as HTMLElement).closest("[href], [data-href]") ||
            // video too, unless intended to be draggable (BL-14599)
            ((event.target as HTMLElement).closest(".bloom-videoContainer") &&
                !(event.target as HTMLElement).closest("[data-draggable-id]"))
        ) {
            // Stop the swiper from starting a drag
            event.stopPropagation();
            // Stop the browser from showing a thing like you're trying to drag the link to some other window
            event.preventDefault();
        }
    };

    // Prevent the browser's occasional desire to drag things instead of swipe the page.
    // Text and images can get dragged in this way, and somehow it seems to be able to put
    // us in a state where we miss a mouse up and the page gets stuck in a state where every
    // mouse move is interpreted as page turning. See BL-14199.
    private handleDragStartCapture = (event: DragEvent) => {
        // This might be too strong...there could be activities that use dragging
        // and still don't want the browser's default behavior. But I also can't be
        // sure that we wouldn't break some of them.
        if (!this.activityManager.getActivityAbsorbsDragging()) {
            event.preventDefault();
        }
    };

    public componentDidMount() {
        LocalizationManager.setUp();

        // Make this player the one that non-React modules (video analytics,
        // page-api) reach through the currentPlayer registry.
        registerCurrentPlayer(this);

        window.addEventListener("focus", this.handleWindowFocusEvent);
        window.addEventListener("blur", this.handleWindowBlurEvent);

        // To get this to fire consistently no matter where the focus is,
        // we have to attach to the document itself. No level of react component
        // seems to work (using the OnKeyDown prop). So we use good ol'-fashioned js.
        document.addEventListener("keydown", this.handleDocumentLevelKeyDown);

        document.addEventListener(
            "pointerdown",
            this.handlePointerDownCapture,
            { capture: true }, // Let us see this before children see it.
        );

        document.addEventListener("dragstart", this.handleDragStartCapture, {
            capture: true,
        });

        setReportGamePageChange(this.keepPlayerOnPageWhileItAsks);
        setLeaveGame(this.leaveGame);
        listenForPresses(document, kButtonsOfReader);
        setStopVideosOfPage((page) => this.video?.stopVideosOfPage(page));

        // March 2020 - Andrew/JohnH got confused about this line because 1) we don't actually *know* the
        // previous props & state, so it's a bit bogus (but it does work), and 2) when we remove it
        // everything still works (but there could well be some state that we didn't test). So we're leaving
        // it in.
        this.componentDidUpdate(this.props, this.state);
    }
    // called by bloom-player-controls
    public CanGoBack(): boolean {
        return canGoBack();
    }
    // called by bloom-player-controls
    public HandleBackButtonClickedIfHavePlayerHistory(): boolean {
        if (this.shownPageKeepsPlayer()) {
            // Back goes nowhere and keeps its place in the history while the page keeps the
            // player. With no history, the host does what it does with Back (such as closing the
            // book), as on any page.
            return canGoBack();
        }
        // When a linked book fails to load, bookInfo.bookInstanceId may still be the previous book.
        // If our current URL is a /book/{id}/index.htm-style URL, prefer that for navigation history.
        const currentBookIdForHistory =
            this.getBookIdFromBookUrlForHistory(this.state.bookUrl) ||
            this.bookInfo.bookInstanceId;
        const backLocation = tryPopPlayerHistory(currentBookIdForHistory);
        if (backLocation) {
            this.navigate(backLocation.bookUrl, backLocation.pageId);
            return true;
        } else return false;
    }

    private navigate(bookUrl: string | undefined, pageId: string | undefined) {
        if (this.shownPageKeepsPlayer()) return;
        if (bookUrl) {
            // The URL we get as argument is a partly-relative url, typically /book/bookId, possibly followed
            // by #pageId. If we leave it that way, the browser will automatically prepend the root of
            // the current window. Sometimes this is not what we want. For example, in storybook,
            // the iframe's root is http://localhost:6006. But the book may be the one from
            // "Live from Bloom Editor", which typically starts with http://localhost:8089.
            // More critically, in reading a book in bloomlibrary.org, the bookUrl is typically
            // an S3 url, while the iframe inherits the main page's root, bloomlibrary.org.
            // So if we just let the root be inherited, we won't find the book data.
            // (Actually as of Jan 2025 S3 is not yet configured to handle /book/ urls, so this is
            // still a bit theoretical.)
            // So it's better to stick with the same root as the current url. (This will typically
            // produce CORS errors for most sources, but the Bloom server inserts appropriate CORS
            // headers to prevent this.) Usually this is ultimately derived from props.url; see the
            // constructor logic.
            // Note that, because bookUrl starts with a slash, we only keep the root of the old
            // bookUrl, that is, up to the first slash. So we're not (e.g.) looking for the linked
            // book inside the current book's folder.
            const newUrl = new URL(bookUrl, this.state.bookUrl);
            this.setState({
                bookUrl: newUrl.href,
                startPageId: pageId,
                startPageIndex: undefined, // clear this out
            });
        } else if (pageId !== undefined) {
            const pageIndex = this.state.pageIdToIndexMap[pageId];
            this.slideToIndex(pageIndex);
        }
    }

    private getBookIdFromBookUrlForHistory(
        bookUrl: string | undefined,
    ): string | undefined {
        if (!bookUrl) {
            return undefined;
        }
        try {
            const pathname = new URL(bookUrl, window.location.href).pathname;
            // Expected format from navigation.ts: /book/{guid}/index.htm
            const match = pathname.match(/^\/book\/([^/]+)\/index\.htm$/i);
            return match ? match[1] : undefined;
        } catch {
            return undefined;
        }
    }

    private handleWindowFocus() {
        const readDuration = localStorage.getItem(kLocalStorageDurationKey);
        const savedBookUrl = localStorage.getItem(kLocalStorageBookUrlKey);

        if (readDuration && savedBookUrl == this.sourceUrl) {
            this.bookInteraction.beginReadTime =
                Date.now() - parseInt(readDuration, 10);
        }
    }

    private handleWindowBlur() {
        const readDuration = Date.now() - this.bookInteraction.beginReadTime;

        localStorage.setItem(kLocalStorageDurationKey, readDuration.toString());
        localStorage.setItem(kLocalStorageBookUrlKey, this.sourceUrl);
    }

    private handleDocumentLevelKeyDown = (e) => {
        if (e.key === "Home") {
            this.goToFirstPage();
            e.preventDefault();
        }
        if (e.key === "End") {
            this.goToLastPage();
            e.preventDefault();
        }
    };
    private distributionSource = "";

    // Returns an empty string if this version of Bloom Player is OK to use for the current book,
    // and a message to show the user if it is not.
    private getRequiredVersionMessage(bookDoc: Document): string {
        // Get the content of the <meta> tag with name "FeatureRequirement"
        let requiredVersionMessage = "";
        const featureRequirementContent = bookDoc
            .querySelector('meta[name="FeatureRequirement"]')
            ?.getAttribute("content");
        if (!featureRequirementContent) {
            return "";
        }
        // Extract the bits that look like 'BloomPlayerMinVersion":"1.2.3"...."FeatureId":"SomeFeature"'
        // Find the one (or first of the ones) that have the highest min version number.
        const regex = /BloomPlayerMinVersion":"(.*?)".*?"FeatureId":"(.*?)"/g;
        let match;
        let highestVersion = null;
        let highestFeature = null;
        while ((match = regex.exec(featureRequirementContent)) !== null) {
            const minVersion = match[1];
            if (
                !highestVersion ||
                compareVersions(minVersion, highestVersion) > 0
            ) {
                highestVersion = minVersion;
                highestFeature = match[2];
            }
        }
        if (!highestVersion || !highestFeature) {
            return "";
        }
        if (doesPlayerVersionMeet(getBloomPlayerVersion(), highestVersion)) {
            return ""; // all is well, we can handle this book
        }
        if (
            window.location.hostname
                .toLowerCase()
                .indexOf("bloomlibrary.org") >= 0
        ) {
            // This message is appropriate for a website, where the user can't do anything to fix things.
            // It should very seldom be seen, since hopefully we upgrade Bloom Player as needed.
            const pattern = LocalizationManager.getTranslation(
                "Version.Problem.Web",
                this.props.preferredUiLanguages,
                "This book uses the feature {feature}. Unfortunately, {hostname} is not ready to display this book yet. Please check back again later or write to issues@bloomlibrary.org if you think this is unexpected.",
            );
            return pattern
                .replace("{feature}", highestFeature)
                .replace("{hostname}", window.location.hostname);
        } else {
            // Apps and the like normally pass in a host query param to tell BP what is hosting it.
            // If we have that we can make the message more helpful.
            let host = getQueryStringParamAndUnencode("host", "");
            // and a few likely hosts we can make prettier.
            switch (host) {
                case "bloomreader":
                    host = "Bloom Reader";
                    break;
                case "bloompubviewer":
                    host = "BloomPUB Viewer";
                    break;
                case "readerapp":
                    // readerapp is not useful to show, nor is "Reader App Builder"
                    // They need to update the particular app that RAB was used to create.
                    // We don't have any current way to get the name of it.
                    host = "";
                    break;
            }
            if (host) {
                const pattern = LocalizationManager.getTranslation(
                    "Version.Problem.Host",
                    this.props.preferredUiLanguages,
                    "This book uses the feature {feature} and requires a newer version of {host} to read it. Please upgrade to the latest version.",
                );
                return pattern
                    .replace("{feature}", highestFeature)
                    .replace("{host}", host);
            } else {
                // If we don't have a host, we just say "the program you are using"
                const pattern = LocalizationManager.getTranslation(
                    "Version.Problem.NoHost",
                    this.props.preferredUiLanguages,
                    "This book uses the feature {feature} and requires a newer version of the program you are using to read it. Please upgrade to the latest version.",
                );
                return pattern.replace("{feature}", highestFeature);
            }
        }
    }

    // We expect it to show some kind of loading indicator on initial render, then
    // we do this work. For now, won't get a loading indicator if you change the url prop.
    public componentDidUpdate(prevProps: IProps, prevState: IPlayerState) {
        try {
            // This happens in Bloom Editor preview, where a render of some outer component does not
            // yet have the URL. There's nothing useful we can do.
            if (!this.props.url) return;
            // If a load failed, we normally stop trying to reload (otherwise we can loop forever).
            // But we still want to allow navigation (e.g. Back) to a different URL to recover.
            if (
                this.state.loadFailed &&
                prevState.bookUrl === this.state.bookUrl
            ) {
                return;
            }
            // also one-time setup; only the first time through
            this.initializeMedia();

            const newSourceUrl = this.preprocessUrl();
            // The "/working" comparison below is a leftover: url=working once meant "keep spinning until
            // a real url arrives", but since the constructor turns props.url into an absolute URL, this
            // can never match. (Hosts that need to wait, like Bloom Editor's Publish Preview and
            // BloomLibrary.org, now just don't give us a url until they have one.)

            if (
                newSourceUrl &&
                newSourceUrl !== "/working" &&
                newSourceUrl !== this.sourceUrl
            ) {
                this.finishUpCalled = false;
                // We're changing books; reset several variables including isLoading,
                // until we inform the controls which languages are available.
                this.setState({ isLoading: true, loadFailed: false });
                this.metaDataObject = undefined;
                this.htmlElement = undefined;

                // Must be set to exactly this, or the logic above will not prevent the
                // load-new-book logic from running on every update. If we need to do any
                // adjustment of state.bookUrl to get the necessary this.sourceUrl,
                // it should be in preprocessUrl() so that it also changes newSourceUrl.
                this.sourceUrl = newSourceUrl;

                const { urlOfBookHtmlFile, urlPrefix } = computeBookUrlParts(
                    this.sourceUrl,
                );
                this.urlPrefix = urlPrefix;
                this.music.urlPrefix = urlPrefix;
                setPlayerUrlPrefix(urlPrefix);
                loadBook(urlOfBookHtmlFile, urlPrefix)
                    .then((loadedBook) => {
                        const { bookHtmlElement } = loadedBook;
                        this.metaDataObject = loadedBook.metaDataObject;
                        this.distributionSource = loadedBook.distributionSource;

                        const requiredVersionMessage =
                            this.getRequiredVersionMessage(
                                bookHtmlElement.ownerDocument!,
                            );
                        this.setState({
                            requiredVersion: requiredVersionMessage,
                        });

                        const body =
                            bookHtmlElement.getElementsByTagName("body")[0];
                        this.mustUseOriginalPageSize =
                            this.computeMustUseOriginalPageSize(body);

                        this.bookInfo.setSomeBookInfoFromBody(body);
                        // contains conditions to limit this to one time only after assembleStyleSheets has completed.
                        // Requires bookInfo data, so we must do it after we initialize that.
                        this.localizeOnce();

                        // shouldReportSoundLog is characteristic of using BP to make a video in BloomEditor.
                        // When doing that, if there are any videos in the input, we need to report them to BE
                        // so it can check whether they contain audio that will be lost.
                        if (this.props.shouldReportSoundLog) {
                            this.videoList = this.getVideoList(
                                bookHtmlElement.ownerDocument!,
                            );
                        }

                        this.animation.PlayAnimations =
                            this.bookInfo.playAnimations;

                        this.setState({
                            importedBodyAttributes: getBodyAttributes(body),
                        });
                        this.makeNonEditable(body);
                        this.htmlElement = bookHtmlElement;

                        const firstPage =
                            bookHtmlElement.getElementsByClassName(
                                "bloom-page",
                            )[0];
                        this.originalPageClass = "Device16x9Portrait";
                        if (firstPage) {
                            this.originalPageClass =
                                getPageSizeClass(firstPage);
                        }
                        // enhance: make this callback thing into a promise
                        this.legacyQuestionHandler.generateQuizPagesFromLegacyJSON(
                            this.urlPrefix,
                            body,
                            this.originalPageClass,
                            () => {
                                this.finishUp();
                            },
                        );
                    })
                    .catch((err) => this.HandleLoadingError(err));
            } else if (
                // Still the same book, we've already loaded the page data. But we may need to adjust the orientation
                // class on each (nontrivial) page if
                // - the device got rotated (or the window size changed in a way that has the same effect)
                prevProps.landscape !== this.props.landscape ||
                // - something has changed the other part of the page size class; may have messed up the orientation part
                //   in the process
                prevProps.useOriginalPageSize !==
                    this.props.useOriginalPageSize ||
                // - autoplay changed...this results in a new instance of slider containing new dom elements
                //   made from the original HTML which may need fresh adjustment (BL-11090)
                prevProps.autoplay !== this.props.autoplay
            ) {
                const pages = document.getElementsByClassName("bloom-page");
                for (let i = 0; i < pages.length; i++) {
                    const page = pages[i];
                    this.applyPageSizeClass(page);
                }
            }

            // This is likely not the most efficient way to do this. Ideally, we would set the initial language code
            // on the initial pass. But the complexity was overwhelming, so we settled for what works.
            if (
                !this.state.isLoading &&
                // First time after loaded - at this point, we know we are ready to get at the dom
                // BL-9307 we lost this case in a refactor, by the time we are loaded
                // prevProps.activeLanguageCode has already been setup, so we never hit the initial run.
                // See Storybook story: "Multilingual motion book - initial language set to 'ko'"
                (prevState.isLoading ||
                    // If the user changes the language code in the picker
                    prevProps.activeLanguageCode !==
                        this.props.activeLanguageCode)
            ) {
                updateDivVisibilityByLangCode(
                    this.htmlElement,
                    this.props.activeLanguageCode,
                    this.bookInfo.getPreferredTranslationLanguages(),
                    prevState.isLoading,
                );
                updateOverlayPositionsByLangCode(
                    this.htmlElement,
                    this.props.activeLanguageCode,
                );
                // If we have previously called finishup, we need to call it again to set the swiper pages correctly.
                // If we haven't called it, it will get called subsequently.
                if (this.finishUpCalled) {
                    this.finishUp(false); // finishUp(false) just reloads the swiper pages from our stored html
                }
            }
            if (this.state.currentSwiperIndex != prevState.currentSwiperIndex) {
                // Doing this cleanup is unfortunate overhead, but niceScrolls stick around too much,
                // including when the page divs they are on are removed because the page is not the
                // previous, current, or next page. This leads to performance issues.
                // We thought about making things more complex to only remove them for divs which
                // are being removed from the dom, but experimentation shows that running the below
                // takes almost no time (usually < 1 millisecond), so it didn't seem worth it.
                // Note that we can do this here because showingPage() is going to come along
                // for each page change and add any needed niceScrolls anyway. See BL-11070.
                this.rootDiv
                    ?.querySelectorAll(kSelectorForPotentialNiceScrollElements)
                    .forEach((group) => {
                        // The type definition is not correct for getNiceScroll; we expect it to return an array.
                        const groupNiceScroll = $(group).getNiceScroll() as any;
                        if (groupNiceScroll && groupNiceScroll.length > 0) {
                            groupNiceScroll.remove();
                        }
                    });
            }

            // If the user changes the image description button on the controlbar
            // Review JohnT: I don't see why we want to do this simply on a transition from loading
            // to not-loading. We already do it on a timeout in the code that sets loading to false,
            // and we suppress effects on setIndex and showingPage until that timeout completes and
            // calls them. So I think it would be safe to remove the prevState.isLoading || condition.
            if (
                !this.state.isLoading &&
                (prevState.isLoading ||
                    prevProps.shouldReadImageDescriptions !==
                        this.props.shouldReadImageDescriptions)
            ) {
                if (this.finishUpCalled) {
                    // We need to reset the page enough to get the narration rebuilt.
                    // console.log(
                    //     "setting index and page to " +
                    //         this.state.currentSwiperIndex +
                    //         " because shouldReadImageDescriptions changed"
                    // );
                    this.setIndex(this.state.currentSwiperIndex);
                    this.showingPage(this.state.currentSwiperIndex);
                }
            }

            if (
                this.state.isFinishUpForNewBookComplete &&
                prevProps.landscape !== this.props.landscape
            ) {
                // if there was a rotation, we may need to show the page differently (e.g. Motion books)
                // console.log(
                //     "setting index and page to " +
                //         this.state.currentSwiperIndex +
                //         " because orientation changed"
                // );
                this.setIndex(this.state.currentSwiperIndex);
                this.showingPage(this.state.currentSwiperIndex);
            }

            if (prevProps.paused !== this.props.paused) {
                this.handlePausePlay();
            }
            if (this.swiperInstance) {
                // Other refactoring seems to have fixed an earlier problem with switching orientation,
                // so that we no longer need either the Swiper update or even the setTimeout here.
                // OTOH, we need to do a lazy.load(), otherwise all our pictures disappear when changing languages!
                this.swiperInstance.lazy.load();
            }
        } catch (error) {
            this.setState({
                isLoading: false,
                loadFailed: true,
                loadErrorHtml: (error as Error).message,
            });
        }
    }

    private HandleLoadingError(axiosError: any) {
        const errorMessage = axiosError.message as string;
        // Note: intentionally not bothering to add this to the l10n load, at this time.
        let msg = `<p>There was a problem displaying this book: ${errorMessage}<p>`; // just show the raw thing

        const isBookUrlLoadFailure =
            !!axiosError.config?.url &&
            new URL(
                axiosError.config.url,
                window.location.href,
            ).pathname.startsWith("/book/");

        if (isBookUrlLoadFailure) {
            msg = "<p>We could not find that book.</p>";
        } else {
            // If it's a file:/// url, we're probably on an Android, and something
            // went wrong with unpacking it, or it is corrupt. This typically results in an error
            // message that is NOT a 404 but IS reported, unhelpfully, as a "Network Error" (BL-7813).
            // A file:/// url can't possibly be a network error, so the "part of the book is missing"
            // error is at least a little more helpful, maybe to the user, and certainly to a developer
            // trying to fix the problem, especially if the user reports the problem URL.
            const localFileMissing =
                axiosError.config &&
                axiosError.config.url &&
                axiosError.config.url.startsWith("file://");
            if (localFileMissing || axiosError.message.indexOf("404") >= 0) {
                msg = "<p>This book (or some part of it) was not found.<p>";
                if (axiosError.config && axiosError.config.url) {
                    msg += `<p class='errorDetails'>${htmlEncode(
                        axiosError.config.url,
                    )}</p>`;
                }
            }
        }

        this.setState({
            isLoading: false,
            loadFailed: true,
            loadErrorHtml: msg,
        });

        if (isBookUrlLoadFailure) {
            ForceShowAppBar.raise();
        }
    }

    private finishUpCalled = false;
    private hasImageDescriptions = false;

    // This function, the rest of the work we need to do, will be executed after we attempt
    // to retrieve questions.json and either get it and convert it into extra pages,
    // or fail to get it and make no changes.
    // We also call this method when changing the language, but we only want it to update the swiper content
    private async finishUp(isNewBook: boolean = true) {
        this.finishUpCalled = true;

        // assemble the page content list
        if (!this.htmlElement) {
            return;
        }
        Video.setAllVideoPostersTo1x1TransparentPNG(this.htmlElement);
        const pages = this.htmlElement.getElementsByClassName("bloom-page");
        const swiperContent: string[] = [];
        if (isNewBook) {
            forgetChosenLevelsExceptOf(null);
            setGamesOfBook(readGamesOfBook(this.htmlElement));
            Array.from(pages).forEach(numberLevelButtons);
            this.gamesStarted.clear();
            setPagesOfBook(
                Array.from(pages, (page) => ({
                    id: page.id,
                    isScorePage:
                        page.getAttribute(kKindOfPageAttribute) === kScorePage,
                })),
            );
            writeScriptsOnPages(pages);
            this.bookInfo.totalNumberedPages = 0;
            this.bookInfo.questionCount = 0;
            this.activityManager.collectActivityContextForBook(pages);
            // A score that game pages add to lasts while their book is open.
            forgetGameScores();
            this.bookInteraction.clearPagesShown();
            this.music.processAllMusicForBook(pages);
        }

        const bookLanguages = this.bookInfo.getPreferredTranslationLanguages();
        const usingDefaultLang =
            bookLanguages[0] === this.props.activeLanguageCode ||
            !this.props.activeLanguageCode;

        const pageIdToIndex: { [key: string]: number } = {};

        // implementation of hasActivities and hasAnimation, if we decide we need them.
        // const pagesArray = Array.from(pages);
        // const hasActivities = pagesArray.some(p =>
        //     p.classList.contains("bloom-interactive-page")
        // );
        // const hasAnimation = pagesArray.some(p =>
        //     Animation.pageHasAnimation(p as HTMLDivElement)
        // );

        // This implementation should be kept consistent with the HtmlDom.HasActivityPages() method
        // in Bloom Editor.
        const isActivityPage = (page: HTMLElement) => {
            return (
                page.classList.contains("bloom-interactive-page") ||
                // Some of these are for older approaches to quizzes and could possibly be retired.
                page.classList.contains("simple-comprehension-quiz") ||
                page.getAttribute("data-activity") == "iframe" ||
                page.getElementsByClassName("questions").length > 0
            );
        };

        // ENHANCE: most of this should be moved into bookInfo, including the pageIdToIndex map.
        // clear the pageIdToIndex map
        pageIdToIndex.length = 0;
        pageIdToIndex["cover"] = 0;
        for (let i = 0; i < pages.length; i++) {
            const page = pages[i] as HTMLElement;
            const pageId = page.getAttribute("id");
            if (pageId) {
                pageIdToIndex[pageId] = i;
            }
            const landscape = this.applyPageSizeClass(page);

            // this used to be done for us by react-slick, but swiper does not.
            // Since it's used by at least page-api code, it's easiest to just stick it in.
            page.setAttribute("data-index", i.toString(10));
            // Now we have all the information we need to call reportBookProps if it is set.
            if (i === 0 && this.props.reportBookProperties) {
                // Informs containing react controls (in the same frame)
                this.props.reportBookProperties({
                    landscape,
                    //hasActivities,
                    //hasAnimation,
                    canRotate: this.bookInfo.canRotate,
                    preferredLanguages: bookLanguages,
                    // We pass these up to the client, typically for use in the page number control.
                    // This allows the page numbers it shows as labels to reflect the actual page numbers shown on the
                    // page, which typically don't correspond to the page index, since xmatter pages are not numbered.
                    pageNumbers: Array.from(pages).map(
                        (p) => p.getAttribute("data-page-number") ?? "",
                    ),
                    isRtl: this.metaDataObject.isRtl,
                    internalUrl: this.state.bookUrl,
                });
            }
            if (isNewBook) {
                fixRelativeUrls(page, this.urlPrefix);
                // possibly more efficient to look for attribute data-page-number,
                // but due to a bug (BL-7303) many published books may have that on back-matter pages.
                const hasPageNum = page.classList.contains("numberedPage");
                if (hasPageNum) {
                    this.indexOflastNumberedPage = i;
                    this.bookInfo.totalNumberedPages++;
                }
                if (
                    (page.getAttribute("data-analyticscategories") ||
                        page.getAttribute("data-analyticsCategories")) ===
                    "comprehension"
                ) {
                    // Note that this will count both new-style question pages,
                    // and ones generated from old-style json.
                    this.bookInfo.questionCount++;
                }
            }
            showOrHideL1OnlyText(page, usingDefaultLang);

            // look for activities on this page
            const isActivity = isActivityPage(page);
            if (isActivity)
                this.activityManager.initializePageHtml(
                    this.urlPrefix,
                    page,
                    swiperContent.length,
                );

            if (
                // Enhance: if we decide to skip activities without hiding the random-access page chooser,
                // we need to remove the relevant numbers from there, too.
                !this.props.skipActivities ||
                !isActivity
            ) {
                swiperContent.push(page.outerHTML);
            }
        }
        if (isNewBook) {
            const head = this.htmlElement.getElementsByTagName("head")[0];
            this.bookInfo.setSomeBookInfoFromHead(head); // prep for reportBookOpened()
            const body = this.htmlElement.getElementsByTagName("body")[0];
            if (this.metaDataObject) {
                this.bookInfo.setSomeBookInfoFromMetadata(
                    this.metaDataObject,
                    body,
                );
                this.reportBookOpened(body);
            }
            if (this.props.controlsCallback) {
                const languages =
                    LangData.createLangDataArrayFromDomAndMetadata(
                        body,
                        this.metaDataObject,
                    );
                this.hasImageDescriptions = doesBookHaveImageDescriptions(body);
                // Tell BloomPlayerControls which languages are available for the Language Menu
                // and whether or not to bother with the readImageDescriptions toggle.
                this.props.controlsCallback(
                    languages,
                    this.hasImageDescriptions,
                    // The page chooser turns the page even when a game page keeps the player on
                    // it (shownPageKeepsPlayer).
                    (pageNumber: number) => {
                        this.slideToExactly(pageNumber);
                    },
                );
            }
        }

        // Make sure you only set state.styleRules once per book.
        // Otherwise, it wreaks havoc on scoped styles. See BL-9504.
        if (isNewBook) {
            this.menusUsed.clear();
            this.gamesWithMenu = findGamesWithMenu(
                swiperContent.map(
                    (html) =>
                        new DOMParser().parseFromString(html, "text/html").body
                            .firstElementChild as HTMLElement,
                ),
            );
            var combinedStyle;
            try {
                combinedStyle = await assembleStyleSheets(
                    this.htmlElement!,
                    this.urlPrefix,
                    this.bookInfo,
                    () => this.legacyQuestionHandler.getPromiseForAnyQuizCss(),
                );
            } catch (e) {
                this.HandleLoadingError(e);
                combinedStyle = "";
            }
            // We're about to start rendering with isLoading false. That means the spinning circle is
            // replaced with a swiper control showing the actual book contents. We need to do certain
            // things differently while swiper is getting stabilized on the first page; this gets set
            // false again after the timeout just below here.
            this.startingUpSwiper = true;

            if (this.state.startPageId) {
                if (pageIdToIndex[this.state.startPageId] === undefined) {
                    throw new Error(
                        `Page ID ${this.state.startPageId} not found in the current pageIdToIndexMap`,
                    );
                }
                this.setState({
                    startPageIndex: pageIdToIndex[this.state.startPageId],
                });
            }

            // assembleStyleSheets takes a while, fetching stylesheets. We can't render properly until
            // we get them, so we wait for the results and then make all the state changes in one go
            // to minimize renderings. (Because all this is happening asynchronously, not within the
            // original componentDidUpdate method call, each setState results in an immediate render.)
            this.setState({
                pages: swiperContent,
                pageIdToIndexMap: pageIdToIndex,
                styleRules: combinedStyle,
                isLoading: false,
                currentSwiperIndex: this.state.startPageIndex ?? 0,
            });
        } else {
            this.setState(
                {
                    pages: swiperContent,
                    isLoading: false,
                },
                () => {
                    // Swiper has rendered the shown page from the new html, so the element in
                    // this.currentPage is no longer in the document. The re-show below comes
                    // only 200 ms later, and a Play before then must read the sentences of the
                    // page as it is now laid out (BL-17227). Narration still holds the page it
                    // last played, so handlePausePlay starts this one afresh.
                    if (this.currentPage) {
                        this.currentPage =
                            this.getPageAtSwiperIndex(this.currentPageIndex) ??
                            this.currentPage;
                    }
                },
            );
        }

        this.props.pageStylesAreNowInstalled();
        // A pause hopefully allows the document to become visible before we
        // start playing any audio or movement on the first page.
        // Also gives time for the first page element and the buttons we want
        // to mess with here to actually get created in the document.
        // Note: typically in Chrome we won't actually start playing, because
        // of a rule that the user must interact with the document first.
        if (isNewBook) {
            this.setPlayerTimeout(() => {
                this.setState({ isFinishUpForNewBookComplete: true });
                const originalStartingUpSwiper = this.startingUpSwiper; // excess caution perhaps
                this.startingUpSwiper = false; // transition phase is over

                // Start the page that swiper will show. Without a named start page, that
                // is wherever the reader has turned to; slideChange ignored any turn during
                // the startup window (BL-17177). With one, every render while
                // startingUpSwiper is true slides swiper back to it (activeSlideKey), and
                // the setState above is such a render, though its slide comes later, so
                // swiper's activeIndex can't be trusted yet.
                const shownPage =
                    this.state.startPageIndex ??
                    this.swiperInstance?.activeIndex ??
                    0;
                // These are normally side effects of swiper showing and preparing to show a certain page.
                // We've suppressed them until now (by means of startingUpSwiper) to let things stabilize
                // before we start audio, animation, etc., which are side effects of calling them.
                // Now we want all that to happen.
                this.setIndex(shownPage);
                this.showingPage(shownPage);
                // swiperInstance can be missing here: it is never created if we are
                // showing the required-version message instead of the book, and it is
                // gone if we were unmounted before this timeout fired.
                if (originalStartingUpSwiper && this.swiperInstance) {
                    // We need to instantiate any needed scrollbars on the first page displayed.
                    // scrollbars on later pages are instantiated by a transition event which
                    // doesn't fire on the very first page.
                    this.addScrollbarsToPageWhenReady(
                        this.swiperInstance.activeIndex,
                    );
                }
                //This allows a user to tab to the prev/next buttons, and also makes the focus() call work
                const nextButton = document.getElementsByClassName(
                    "swiper-button-next",
                )[0] as HTMLElement;
                const prevButton = document.getElementsByClassName(
                    "swiper-button-prev",
                )[0] as HTMLElement;

                prevButton?.setAttribute("tabindex", "4");
                nextButton?.setAttribute("tabindex", "5");
                // The most likely thing the user wants to do next, but also,
                // we need to focus something in the reader to make the arrow keys
                // work immediately.
                // But not if we're embedded in an document. BL-15371.
                if (this.shouldFocusNextButtonForNewBook()) nextButton?.focus();
            }, 500);
        } else {
            if (this.currentPage) {
                this.setPlayerTimeout(() => {
                    // Presumably, the language was just changed.
                    // Reset the index / re-show the page
                    // Even though we're setting it to the same index, setIndex and showingPage have other useful/necessary side effects such as:
                    // * Replace this.currentPage with the new page created from the updated content
                    // * Update the Play/Pause button visibility based on the new language
                    // * Stops the playback of the old language's audio (if in Play mode)
                    // * Starts the playback of the new language's audio (if in Play mode)
                    // * Update whether scrollbars should appear
                    // * etc.
                    this.setIndex(this.currentPageIndex);
                    this.showingPage(this.currentPageIndex);
                }, 200);
            }
        }
    }

    private shouldFocusNextButtonForNewBook(): boolean {
        // If we're not embedded in an iframe, go ahead and focus the button. (can this happen?)
        if (window.self === window.top) return true;
        // If we got here from localhost (development or BloomPub viewer), focus the button.
        if (document.referrer.startsWith("http://localhost:")) return true;
        // If we didn't get here from bloomlibrary.org/player, let the normal focus behavior happen.
        // But from bloomlibrary.org/player, we must be reading the book and want the button focused.
        return document.referrer.includes("bloomlibrary.org/player/");
    }

    private localizeOnce() {
        // We want to localize once and only once after pages has been set and assembleStyleSheets has happened.
        if (
            !this.isPagesLocalized &&
            this.state.pages !== this.initialPages &&
            this.state.styleRules !== this.initialStyleRules
        ) {
            LocalizationManager.localizePages(
                document.body,
                this.bookInfo.getPreferredTranslationLanguages(),
            );
            this.isPagesLocalized = true;
        }
    }

    // We need named functions for each LiteEvent handler, so that we can unsubscribe them
    // when we are about to unmount.
    private handlePageVideoComplete = (pageVideoData) => {
        // Verify we're on the current page before playing audio (BL-10039)
        // If the user if flipping pages rapidly, video completed events can overlap.
        if (pageVideoData!.page === this.currentPage) {
            this.playAudioAndAnimation(pageVideoData!.page); // play audio after video finishes
        }
    };

    private handlePlayFailed = () => {
        this.setState({ inPauseForced: true });
        if (this.props.setForcedPausedCallback) {
            this.props.setForcedPausedCallback(true);
        }
    };

    private handlePlayUnblocked = () => {
        if (this.state.inPauseForced && this.props.setForcedPausedCallback) {
            this.props.setForcedPausedCallback(false);
        }
        this.setState({ inPauseForced: false });
    };

    private handlePlayCompleted = () => {
        setCurrentPlaybackMode(PlaybackMode.MediaFinished);
        this.props.imageDescriptionCallback(false); // whether or not we were before, now we're certainly not playing one.
    };

    private handleToggleImageDescription = (inImageDescription: boolean) => {
        this.props.imageDescriptionCallback(inImageDescription);
    };

    private initializeMedia() {
        // The conditionals guarantee that each type of media will only be created once.
        // N.B. If you add any new LiteEvent subscriptions, don't forget to unsubscribe in
        // unsubscribeAllEvents().
        if (!this.video) {
            this.video = new Video();
            this.video.PageVideoComplete = new LiteEvent<IPageVideoComplete>();
            this.video.PageVideoComplete.subscribe(
                this.handlePageVideoComplete,
            );
        }
        if (!this.animation) {
            this.animation = new Animation();
        }

        PageNarrationComplete.subscribe(this.handlePageNarrationComplete);
        PlayFailed.subscribe(this.handlePlayFailed);
        PlayUnblocked.subscribe(this.handlePlayUnblocked);
        PlayCompleted.subscribe(this.handlePlayCompleted);
        listenForPlayDuration(this.storeAudioAnalytics.bind(this));
        ToggleImageDescription.subscribe(
            this.handleToggleImageDescription.bind(this),
        );
        // allows narration to ask whether swiping to this page is still in progress.
        // This doesn't seem to be super reliable, so that narration code also keeps track of
        // how long it's been since we switched pages.
        setTestIsSwipeInProgress(() => {
            return this.swiperInstance?.animating;
        });
        setLogNarration((url) => logSound(url, 1));

        if (!this.music) {
            this.music = new Music();
            this.music.PlayFailed = new LiteEvent<HTMLElement>();
            this.music.PlayFailed.subscribe(() => {
                this.setState({ inPauseForced: true });
                if (this.props.setForcedPausedCallback) {
                    this.props.setForcedPausedCallback(true);
                }
            });
        }
    }

    // a collection of things for cleaning up the url
    private preprocessUrl(): string {
        let url = this.state.bookUrl;
        if (url === undefined || "" === url.trim()) {
            throw new Error(
                "The url parameter was empty. It should point to the url of a book.",
            );
        }

        // Folder urls often (but not always) end in /. If so, remove it, so we don't get
        // an empty filename or double-slashes in derived URLs.
        if (url.endsWith("/")) {
            url = url.substring(0, url.length - 1);
        }
        // Or we might get a url-encoded slash.
        if (url.endsWith("%2f")) {
            url = url.substring(0, url.length - 3);
        }
        return url;
    }

    private handlePausePlay() {
        setScriptedPageMediaPaused(!!this.props.paused);
        if (
            !this.props.paused &&
            this.currentPage?.hasAttribute(kGameScriptAttribute)
        ) {
            // The script decides what plays on its page, so only what was paused goes on.
            this.video.hidingPage(); // the player itself starts no video there
            setCurrentNarrationPage(this.currentPage);
            resumeUnfinishedNarration();
            this.music.play();
            return;
        }
        // props indicates the state we want to be in, typically from the BloomPlayerControls state.
        // Calling this method indicates we are not in that state, so we need to change it to match.
        if (this.props.paused) {
            if (
                this.currentPage?.hasAttribute(kGameScriptAttribute) &&
                currentPlaybackMode === PlaybackMode.VideoPlaying
            ) {
                // A script may play a recording along with a video.
                this.video.pause();
                pauseNarration();
            }
            this.pauseAllMultimedia();
        } else {
            // This test determines if we changed pages while paused,
            // since the narration object won't yet be updated.
            if (
                this.currentPage !== getCurrentNarrationPage() ||
                currentPlaybackMode === PlaybackMode.MediaFinished
            ) {
                this.resetForNewPageAndPlay(this.currentPage!);
            } else {
                if (currentPlaybackMode === PlaybackMode.VideoPaused) {
                    this.video.play(); // sets currentPlaybackMode = VideoPlaying
                } else {
                    playNarration(); // sets currentPlaybackMode = AudioPlaying
                    this.animation.resumeAnimation();
                    this.music.play();
                }
            }
        }
    }

    // We must use the original page size if the book has canvas elements. We used to detect this
    // by looking for the 'comic' feature in meta.json, but at some point we limited this
    // feature to books that have actual comicaljs overlays and which the author claims to
    // be comics during publishing. But any kind of overlay will be wrongly positioned if
    // we change the page size under it. So now we have to actually look for such elements.
    // And unfortunately we may encounter old books that use the old class for canvas elements.
    // (Unfortunately, it's not satisfactory to search for the SVG element that is usually present
    // in comic pages in both old and new books. We need to prevent changing page size even if
    // the only canvas elements present are ones like simple text or pictures that do not
    // result in SVGs.)
    private computeMustUseOriginalPageSize(body: HTMLElement): boolean {
        if (this.props.useOriginalPageSize) {
            return true;
        }
        if (body.querySelector(".bloom-canvas-element")) {
            return true;
        }
        // for older books, we're looking for this class
        return !!body.querySelector(".bloom-textOverPicture");
    }

    public componentWillUnmount() {
        this.pauseAllMultimedia();
        setReportGamePageChange(() => {});
        setLeaveGame(() => {});
        setStopVideosOfPage(() => {});
        // A game's script may have timers running.
        this.activityManager.stopCurrentActivity();
        forgetGameScores();
        window.removeEventListener("focus", this.handleWindowFocusEvent);
        window.removeEventListener("blur", this.handleWindowBlurEvent);
        document.removeEventListener(
            "keydown",
            this.handleDocumentLevelKeyDown,
        );
        document.removeEventListener(
            "pointerdown",
            this.handlePointerDownCapture,
            { capture: true },
        );
        document.removeEventListener("dragstart", this.handleDragStartCapture, {
            capture: true,
        });
        this.unsubscribeAllEvents();
        this.pendingTimeouts.forEach((id) => window.clearTimeout(id));
        this.pendingTimeouts.clear();
        unregisterCurrentPlayer(this);
    }

    private unsubscribeAllEvents() {
        this.video.PageVideoComplete.unsubscribe(this.handlePageVideoComplete);
        PageNarrationComplete.unsubscribe(this.handlePageNarrationComplete);
        PlayFailed.unsubscribe(this.handlePlayFailed);
        PlayUnblocked.unsubscribe(this.handlePlayUnblocked);
        PlayCompleted.unsubscribe(this.handlePlayCompleted);
        ToggleImageDescription.unsubscribe(this.handleToggleImageDescription);
    }

    private pauseAllMultimedia() {
        if (currentPlaybackMode === PlaybackMode.VideoPlaying) {
            this.video.pause(); // sets currentPlaybackMode = VideoPaused
        } else if (currentPlaybackMode === PlaybackMode.AudioPlaying) {
            pauseNarration(); // sets currentPlaybackMode = AudioPaused
            this.animation.PauseAnimation();
        }
        // Music keeps playing after all video, narration, and animation have finished.
        // Clicking on pause should pause the music, even though clicking on play will
        // then restart the video, narration, or animation while resuming the music where
        // it paused.  See https://issues.bloomlibrary.org/youtrack/issue/BL-9967.
        this.music.pause();
    }

    private reportBookOpened(body: HTMLBodyElement) {
        // Some facts about the book will go out with not just this event,
        // but also subsequent events. We call these "ambient" properties.
        const ambientProps = this.bookInfo.getAmbientAnalyticsProps();
        if (this.distributionSource) {
            ambientProps.distributionSource = this.distributionSource;
        }
        setAmbientAnalyticsProperties(ambientProps);
        reportAnalytics("BookOrShelf opened", {});
    }

    // Update the analytics report that will be sent (if not updated again first)
    // by our external container (Bloom Reader, Bloom Library, etc.)
    // when the parent reader determines that the session reading this book is finished.
    private sendUpdateOfBookProgressReportToExternalContext() {
        const properties =
            this.bookInteraction.getProgressReportPropertiesForAnalytics();
        // Pass the completed report to the externalContext version of this method which actually sends it.
        updateBookProgressReport("Pages Read", properties);
    }

    private makeNonEditable(body: HTMLBodyElement): void {
        // This is a preview, it's distracting to have it be editable.
        // (Should not occur in .bloomd, but might in books direct from BL.)
        const editable = body.ownerDocument!.evaluate(
            ".//*[@contenteditable]",
            body,
            null,
            XPathResult.UNORDERED_NODE_SNAPSHOT_TYPE,
            null,
        );
        for (let iedit = 0; iedit < editable.snapshotLength; iedit++) {
            (editable.snapshotItem(iedit) as HTMLElement).removeAttribute(
                "contenteditable",
            );
        }
    }

    // Applies this book's size/orientation settings to the page via the
    // pageSizing module (which the name would otherwise shadow).
    private applyPageSizeClass(page: Element): boolean {
        return setPageSizeClass(
            page,
            this.bookInfo.canRotate,
            this.props.landscape,
            this.mustUseOriginalPageSize,
            this.originalPageClass,
        );
    }

    private goToFirstPage() {
        this.slideToIndex(0);
    }

    private goToLastPage() {
        this.slideToIndex(99999);
    }

    private slideToIndex(index: number) {
        if (this.shownPageKeepsPlayer()) return;
        this.slideToExactly(index);
    }

    // True while a page turn goes to the page it names, also when that is one of a game's (goPastGames).
    private isSlidingExactly = false;

    private slideToExactly(index: number) {
        this.isSlidingExactly = true;
        try {
            this.swiperInstance?.slideTo(index);
        } finally {
            this.isSlidingExactly = false;
        }
    }

    private gamesWithMenu: GameWithMenu[] = [];

    // Makes turning the page from the menu of a game go past the whole game, and turning back from the page after
    // the game go to the menu. The page-turn buttons, the keyboard and a swipe all end in swiper's slideTo.
    private goPastGames(swiper: SwiperInstance) {
        const slideTo = swiper.slideTo;
        swiper.slideTo = (index = 0, ...rest) => {
            const from = swiper.activeIndex;
            let to = index;
            if (!this.isSlidingExactly && !this.startingUpSwiper) {
                const game = this.gamesWithMenu.find((g) =>
                    index === from + 1
                        ? g.menu === from
                        : index === from - 1 && g.last === index,
                );
                if (game && index > from) {
                    // At the end of the book there is nothing to go on to.
                    to =
                        game.last + 1 < swiper.slides.length
                            ? game.last + 1
                            : from;
                } else if (game) {
                    to = game.menu;
                }
            }
            return slideTo.call(swiper, to, ...rest);
        };
    }

    // The page with the menu, by the id of the game page to which it sent the reader.
    private menusUsed = new Map<string, string>();

    // The X of a game page: back to the page that sent the reader here, or else to the menu of the game. A game with
    // no menu, such as one in the middle of a story, is left for the page after it.
    private leaveGame = (page: HTMLElement) => {
        const map = this.state.pageIdToIndexMap;
        const index = map[page.id];
        const menu =
            map[this.menusUsed.get(page.id) ?? ""] ??
            this.gamesWithMenu.find((g) => g.menu < index && index <= g.last)
                ?.menu;
        const isLast = index + 1 >= (this.swiperInstance?.slides.length ?? 0);
        this.slideToExactly(menu ?? (isLast ? index - 1 : index + 1));
    };

    // Where the reader started each game, by the game's id: the page, and the level that a button chose there, if any.
    private gamesStarted = new Map<
        string,
        { pageId: string; levelId: string | null }
    >();

    // The reader has come to this page without a button that starts a game.
    private noteStartOfGame(page: HTMLElement) {
        const game = page.getAttribute(kGameAttribute);
        if (!game || page.getAttribute(kKindOfPageAttribute) === kScorePage) {
            return;
        }
        if (!page.getAttribute("data-activity")) {
            // The menu: the reader starts anew from here.
            this.gamesStarted.delete(game);
        } else if (!this.gamesStarted.has(game)) {
            this.gamesStarted.set(game, { pageId: page.id, levelId: null });
        }
    }

    private getPagesOfBook(): HTMLElement[] {
        return Array.from(
            this.htmlElement?.querySelectorAll<HTMLElement>(".bloom-page") ??
                [],
        );
    }

    // The reader pressed a button of a game that names no page: Menu or Play again.
    private pressGameButton(button: Element) {
        const page = button.closest(".bloom-page")!;
        const game = page.getAttribute(kGameAttribute);
        const pagesOfGame = this.getPagesOfBook().filter(
            (one) => !!game && one.getAttribute(kGameAttribute) === game,
        );
        const start = this.gamesStarted.get(game ?? "") ?? {
            // A reader who has not played yet starts at the beginning.
            pageId: pagesOfGame.find((one) => one.getAttribute("data-activity"))
                ?.id,
            levelId: null,
        };
        if (button.getAttribute(kGameButtonAttribute) === "playAgain") {
            if (start.pageId) this.startGame(start.pageId, start.levelId);
            return;
        }
        const map = this.state.pageIdToIndexMap;
        const menu =
            this.menusUsed.get(start.pageId ?? "") ??
            pagesOfGame.find(
                (one) =>
                    !one.getAttribute("data-activity") &&
                    one.getAttribute(kKindOfPageAttribute) !== kScorePage,
            )?.id;
        // A game without a menu is left for the page after it, as with its X, or at the end of the book for the first one.
        const last = map[pagesOfGame[pagesOfGame.length - 1]?.id ?? page.id];
        const after = last + 1 < (this.swiperInstance?.slides.length ?? 0);
        this.slideToExactly(map[menu ?? ""] ?? (after ? last + 1 : 0));
    }

    private startGame(pageId: string, levelId: string | null) {
        chooseLevel(pageId, levelId);
        startScoreAgainForLinkTo(pageId, this.getPagesOfBook());
        this.navigate(undefined, pageId);
    }

    private swiperInstance: SwiperInstance | null;
    private rootDiv: HTMLElement | null;

    public getRootDiv(): HTMLElement | null {
        return this.rootDiv;
    }

    public slideNext(): void {
        if (this.swiperInstance && !this.shownPageKeepsPlayer()) {
            this.swiperInstance.slideNext();
        }
    }

    // Turns to the page of the book that has this id, or to the next page when the book has no
    // such page (with a warning), as a game page's Next does when it names a page that is gone.
    // Unlike a link, it adds nothing to the history that the Back button goes through.
    public slideToPageWithId(pageId: string): void {
        if (this.state.pageIdToIndexMap[pageId] !== undefined) {
            this.navigate(undefined, pageId);
            return;
        }
        console.warn(
            `No page has the id ${pageId}; going to the next page instead.`,
        );
        this.slideNext();
    }

    public slidePrevious(): void {
        if (this.swiperInstance && !this.shownPageKeepsPlayer()) {
            this.swiperInstance.slidePrev();
        }
    }

    // A game page whose settings ask for keepPlayerOnPageUntilFinished keeps the player on it until
    // it is finished (src/shared/gamePagePlay.ts). While it does, no page turn happens:
    // slideToIndex, slideNext, slidePrevious and navigate refuse to turn (they serve the page-turn
    // buttons, links, Back, Home, End and autoplay), swiper's keyboard is off (updateKeyboard), and
    // the page-turn buttons show as disabled. A swipe already turns no page, since a game page takes
    // the pointer. Only the page chooser still turns pages, so that someone who wants to look
    // through the book, such as a reviewer or a teacher, need not play every game. Once the page is
    // finished, its own Next turns the page.
    private shownPageKeepsPlayer(): boolean {
        if (!this.swiperInstance) return false;
        const shownPage = this.getPageAtSwiperIndex(
            this.swiperInstance.activeIndex,
        );
        return !!shownPage && isPlayerKeptOnPage(shownPage);
    }

    // The shared game code calls this whenever a page starts or stops being played, is finished or
    // is played again, and showingPage calls it for each page shown.
    private keepPlayerOnPageWhileItAsks = () => {
        this.updateKeyboard();
        const kept = this.shownPageKeepsPlayer();
        if (!!this.state.playerIsKeptOnPage !== kept) {
            this.setState({ playerIsKeptOnPage: kept });
        }
    };

    // Swiper's keyboard turns pages with the arrow keys, except on a page whose activity takes typing
    // or that keeps the player on it.
    private updateKeyboard() {
        if (!this.swiperInstance) return;
        if (
            this.activityManager.getActivityAbsorbsTyping() ||
            this.shownPageKeepsPlayer()
        ) {
            this.swiperInstance.keyboard.disable();
        } else {
            this.swiperInstance.keyboard.enable();
        }
    }

    public getBookInstanceId(): string {
        return this.bookInfo.bookInstanceId;
    }

    private getPlayerOptionsForPage(
        bloomPage: HTMLElement,
    ): IPlayerPageOptions | undefined {
        if (!bloomPage) {
            return undefined;
        }
        let optionJson = bloomPage.getAttribute("data-player-options");
        if (!optionJson) {
            return undefined;
        }
        try {
            // We tried various options here. Single quote works and Bloom doesn't replace it with
            // anything else. Backticks (as in comical) would work too, but single quotes are less
            // "obscure". Using nothing around the "hideNavigation" doesn't parse. Using single quotes
            // outside and double quotes inside doesn't work because Bloom escapes the double quotes.
            optionJson = optionJson.replace(/'/g, '"');
            return JSON.parse(optionJson);
        } catch (e) {
            console.log(
                "getPlayerOptionsForPage failed to parse json: " +
                    optionJson +
                    " with error " +
                    (e as Error).message,
            );
            return;
        }
    }

    public render() {
        const showNavigationButtonsEvenOnTouchDevices =
            // we have to have *some* way of changing the page
            !!this.state.pageTakesDrags;
        if (this.state.isLoading) {
            return (
                <CircularProgress
                    className="loadingSpinner"
                    color="secondary"
                />
            );
        }
        if (this.state.loadFailed) {
            return (
                <>
                    <LoadFailedIcon
                        className="loadFailedIcon"
                        color="secondary"
                    />
                    <div
                        className="loadErrorMessage"
                        dangerouslySetInnerHTML={{
                            __html: this.state.loadErrorHtml,
                        }}
                    />
                </>
            );
        }
        if (this.state.requiredVersion) {
            return (
                <div className="requiredVersionMessage">
                    {this.state.requiredVersion}
                </div>
            );
        }
        setIncludeImageDescriptions(
            this.props.shouldReadImageDescriptions && this.hasImageDescriptions,
        );
        const swiperParams: any = {
            // This is how we'd expect to make the next/prev buttons show up.
            // However, swiper puts them inside the swiper-container div, which has position:relative
            // and overflow:hidden. This hides the buttons when we want them to be outside the book
            // (e.g., bloom library). So instead we make our own buttons.
            // navigation: {
            //     nextEl: ".swiper-button-next",
            //     prevEl: ".swiper-button-prev"
            // },
            getSwiper: (s) => {
                if (s && s !== this.swiperInstance) this.goPastGames(s);
                this.swiperInstance = s;
                if (this.metaDataObject?.isRtl && this.swiperInstance) {
                    // These kluges cause swiper to display the pages in reverse order.
                    // We are digging deep into the current implementation of Swiper; this might
                    // not work with any other version.
                    // The latest Swiper apparently has a method to do this. We should use it,
                    // even if this still works, if we upgrade. But when we upgrade, we really want
                    // to switch to the React support that is now provided by the core Swiper
                    // component. And that is currently in transition as Swiper converts to a
                    // web component. It doesn't feel like a good time to attempt the conversion.
                    this.swiperInstance.el?.setAttribute("dir", "rtl");
                    // These two steps for some reason don't seem to be needed when loading an RTL
                    // book in storybook, but in Bloom Editor preview, without them, we get
                    // blank content for all but the first page.
                    this.swiperInstance.rtl = true;
                    this.swiperInstance.rtlTranslate = true;
                }
            },
            simulateTouch: true, //Swiper will accept mouse events like touch events (click and drag to change slides)
            touchStartPreventDefault: false, // If true, would prevent the default, which would cause niceScroll not to receive mousedown events.

            on: {
                slideChange: () => {
                    if (this.state.inPauseForced) {
                        if (this.props.setForcedPausedCallback) {
                            this.props.setForcedPausedCallback(false);
                        }
                        // Only setState when there is something to change:
                        // swiper can emit slideChange from swiper.update(),
                        // which react-id-swiper calls on every React render, so
                        // an unconditional setState here can become a
                        // render -> update -> slideChange -> setState loop
                        // ("Maximum update depth exceeded").
                        this.setState({ inPauseForced: false });
                    }

                    if (!this.startingUpSwiper) {
                        // console.log(
                        //     "changing page to " +
                        //         this.swiperInstance.activeIndex +
                        //         " in slideChange; state active index is " +
                        //         this.state.currentSwiperIndex
                        // );
                        this.showingPage(this.swiperInstance.activeIndex);
                    }
                },
                slideChangeTransitionStart: () => {
                    if (!this.startingUpSwiper) {
                        // console.log(
                        //     "setting index to " +
                        //         this.swiperInstance.activeIndex +
                        //         " in slideChangeTransitionStart; state active index is " +
                        //         this.state.currentSwiperIndex
                        // );
                        this.setIndex(this.swiperInstance.activeIndex);
                    }
                },
                slideChangeTransitionEnd: () => {
                    this.addScrollbarsToPageWhenReady(
                        this.swiperInstance.activeIndex,
                    );
                },
            },
            keyboard: {
                enabled: true,
                onlyInViewport: false,
            },
            // Disable preloading of all images
            preloadImages: false,

            // Enable lazy loading, but load anything needed for the next couple of slides.
            // (I'm trying to avoid a problem where, in landscape mode of motion books,
            // we see a flash of the page without the full-screen picture overlaid.
            // I don't _think_ I saw this before implementing laziness. So far, I haven't
            // found settings that eliminate it completely, even commenting out preloadImages:false,
            // which defeats much of the purpose.)
            lazy: {
                loadPrevNext: true,
                loadOnTransitionStart: true,
                loadPrevNextAmount: 2,
            },
            // This seems make it unnecessary to call Swiper.update at the end of componentDidUpdate.
            shouldSwiperUpdate: true,
        };
        if (this.startingUpSwiper) {
            // When we first render swiper, we need to force it to the right page. But not later,
            // otherwise, it prevents us ever changing page! (This badly named param is the index
            // of the slide to show.) (There's possibly some drastic redesign that would let the
            // current page be a fully controlled paramter. But maybe not...react-id-slider is a
            // thin layer over something that isn't fully React.)
            swiperParams.activeSlideKey = this.state.startPageIndex?.toString();
        }

        let bloomPlayerClass = "bloomPlayer";
        if (this.currentPageHidesNavigationButtons) {
            bloomPlayerClass +=
                " hideNextPrevButtons extraScalingForChrome85Bug";
        } else if (this.props.outsideButtonPageClass) {
            // there's room for buttons outside the page; show them.
            bloomPlayerClass += " " + this.props.outsideButtonPageClass;
            // Bloom Reader on Android can have states where the page display
            // area is smaller than the screen area, and the buttons could
            // display outside the page if needed.
            // See https://issues.bloomlibrary.org/youtrack/issue/BL-8680.
            // See also https://issues.bloomlibrary.org/youtrack/issue/BL-8806.
            if (showNavigationButtonsEvenOnTouchDevices) {
                bloomPlayerClass += " showNavigationButtonsEvenOnTouchDevices";
            }
        } else if (showNavigationButtonsEvenOnTouchDevices) {
            bloomPlayerClass += " showNavigationButtonsEvenOnTouchDevices";
        }
        if (this.state.pageHasThingsToPress) {
            bloomPlayerClass += " pageHasThingsToPress";
        }

        // multiple classes help make rules more specific than those in the book's stylesheet
        // (which benefit from an extra attribute item like __scoped_N)
        // It would be nice to use an ID but we don't want to assume there is
        // only one of these components on a page.
        return (
            <div
                aria-label="Player Content"
                className={
                    bloomPlayerClass +
                    (this.props.extraClassNames
                        ? " " + this.props.extraClassNames
                        : "")
                }
                ref={(bloomplayer) => (this.rootDiv = bloomplayer)}
                onMouseDownCapture={(e) =>
                    (this.pageTurnButtonPressed = this.getPageTurnButtonAt(e))
                }
                onClickCapture={(e) => this.handleClickCapture(e)}
            >
                <Swiper
                    // key is necessary to guarantee we get a new swiper when this.shouldAutoPlay changes.
                    // Otherwise, effect does not change.
                    key={this.shouldAutoPlay() ? "fade" : "slide"}
                    {...swiperParams}
                    effect={this.shouldAutoPlay() ? "fade" : "slide"}
                    // For now, we will go with the default transition time,
                    // but I'm leaving this here because if we decide to change it, this is how.
                    // speed={this.shouldAutoPlay() ? 1500 : 300} // 300 is the default
                >
                    {this.state.pages.map((slide, index) => {
                        const pageIsCloseToCurrentOne =
                            Math.abs(index - this.state.currentSwiperIndex) < 2;
                        const useActualContents =
                            pageIsCloseToCurrentOne ||
                            this.indicesOfPagesWhereWeShouldPreserveDOMState[
                                index
                            ];

                        return (
                            <div
                                key={index}
                                className={"page-preview-slide"}
                                onClick={(e) => this.handlePageClick(e)} // Changed this line
                            >
                                {/* This is a huge performance enhancement on large books (from several minutes to a few seconds):
                    Only load up the one that is about to be current page and the ones on either side of it with
                    actual html contents, let every other page be an empty string placeholder. Ref BL-7652 */}
                                {useActualContents ? (
                                    <>
                                        {/* The idea here is to scope our styles (using a polyfill)
                            so that book styles cannot inadvertently change the swiper or other
                            elements outside the pages themselves. However, we discovered 2/2021
                            that this does not work, at least in some circumstances.
                            E.g. you can style the swiper next button using an !important rule
                            in the collection custom css.
                            The problem occurs because state.styleRules gets modified on a subsequent render.
                            I.e. if we could get rid of the extra render, this would work until something
                            else introduces another render.
                            I (Andrew) attempted to implement this using a shadow dom and got fairly
                            far using the react-shadow package, but various styles inside the page
                            were having issues, and lazy loading of images was not working. */}
                                        <style scoped={true}>
                                            {this.state.styleRules}
                                        </style>
                                        <div
                                            {...this.state
                                                .importedBodyAttributes}
                                            // The above will put in the class attribute that was on the body
                                            // now we want to overwrite that with those same classes, but add
                                            // this bloomPlayer-page one.
                                            className={`bloomPlayer-page ${
                                                this.bookInfo
                                                    .hasAppearanceSystem
                                                    ? "appearance-system"
                                                    : ""
                                            } ${this.state.importedBodyAttributes["class"] ?? ""}`}
                                            // Note: the contents of `slide` are what was in the .htm originally.
                                            // So you would expect that this would replace any changes made to the dom by the activity or other code.
                                            // You would expect that we would lose the answers a user made in an activity.
                                            // However it appears that React doesn't notice those changes and thus does nothing when we try to set
                                            // the HTML here to what it was originally; instead changes to the DOM are preserved.
                                            dangerouslySetInnerHTML={{
                                                __html: slide,
                                            }}
                                            // ref={(div) =>
                                            //     this.fixInternalHyperlinks(div)
                                            // }
                                        />
                                    </>
                                ) : (
                                    // All other pages are just empty strings
                                    ""
                                    // Doing this instead can be useful in debugging.
                                    // <div
                                    //     style={{
                                    //         color: "yellow",
                                    //         fontSize: "larger"
                                    //     }}
                                    // >
                                    //     {"page " + index}
                                    // </div>
                                )}
                            </div>
                        );
                    })}
                </Swiper>
                <div
                    className={
                        "swiper-button-prev " +
                        (this.metaDataObject.isRtl
                            ? "swiper-button-right"
                            : "swiper-button-left") +
                        (this.props.hideSwiperButtons ||
                        this.state.playerIsKeptOnPage ||
                        this.state.currentSwiperIndex === 0
                            ? " swiper-button-disabled"
                            : "")
                    }
                    onClick={(e) =>
                        this.handleArrowClick(e, () => this.slidePrevious())
                    }
                    onTouchStart={(e) => {
                        this.setState({ ignorePhonyClick: true });
                        // not needed, touch still causes a click, this can cause double page change
                        //this.slidePrevious();
                    }}
                >
                    {/* The ripple is an animation on the button on click and
                    focus, but it isn't placed correctly on our buttons for
                    some reason */}
                    <IconButton className={"nav-button"} disableRipple={true}>
                        {this.metaDataObject.isRtl ? (
                            <ArrowForward
                                titleAccess={LocalizationManager.getTranslation(
                                    "Button.Prev",
                                    this.props.preferredUiLanguages,
                                    "Previous Page",
                                )}
                            />
                        ) : (
                            <ArrowBack
                                titleAccess={LocalizationManager.getTranslation(
                                    "Button.Prev",
                                    this.props.preferredUiLanguages,
                                    "Previous Page",
                                )}
                            />
                        )}
                    </IconButton>
                </div>
                <div
                    className={
                        "swiper-button-next " +
                        (this.metaDataObject.isRtl
                            ? "swiper-button-left"
                            : "swiper-button-right") +
                        (this.props.hideSwiperButtons ||
                        this.state.playerIsKeptOnPage ||
                        this.state.currentSwiperIndex >=
                            this.state.pages.length - 1
                            ? " swiper-button-disabled"
                            : "")
                    }
                    onClick={(e) =>
                        this.handleArrowClick(e, () => this.slideNext())
                    }
                    onTouchStart={(e) => {
                        this.setState({ ignorePhonyClick: true });
                        // not needed, touch still causes a click, this can cause double page change
                        //this.slideNext();
                    }}
                >
                    <IconButton className={"nav-button"} disableRipple={true}>
                        {this.metaDataObject.isRtl ? (
                            <ArrowBack
                                titleAccess={LocalizationManager.getTranslation(
                                    "Button.Next",
                                    this.props.preferredUiLanguages,
                                    "Next Page",
                                )}
                            />
                        ) : (
                            <ArrowForward
                                titleAccess={LocalizationManager.getTranslation(
                                    "Button.Next",
                                    this.props.preferredUiLanguages,
                                    "Next Page",
                                )}
                            />
                        )}
                    </IconButton>
                </div>
            </div>
        );
    }

    // A bloom book may have hyperlinks that are simply of the form #pageId.
    // When such a link is clicked, we don't want the whole browser to navigate there;
    // we want to move to that page.
    // Other internal links won't work and are disabled; external ones are forced to
    // open a new tab as the results of trying to display a web page in the bloom-player
    // iframe or webview can be confusing.

    // What we need to do when the page narration is completed (if autoadvance, go to next page).
    public handlePageNarrationComplete = (page: HTMLElement | undefined) => {
        // When we run this in Bloom, these variables are all present and accounted for and accurate.
        // When it's run in Storybook, not so much.
        if (!page) {
            return;
        }
        setCurrentPlaybackMode(PlaybackMode.MediaFinished);
        // TODO: at this point, signal BloomPlayerControls to switch the pause button to show play.

        if (this.shouldAutoPlay()) {
            const autoplayCount = this.props.autoplayCount ?? 0;
            const startPage = this.state.startPageIndex ?? 0;
            const lastPage = this.swiperInstance.slides.length - 1;
            let lastPageToAutoplay = this.props.autoplayCount
                ? Math.min(startPage + autoplayCount - 1, lastPage)
                : lastPage;

            if (this.swiperInstance.activeIndex >= lastPageToAutoplay) {
                // Stop any music that is still playing. The book is done. (Also helps with accuracy of reportSoundsLogged).
                this.music.pause();
                if (this.props.shouldReportSoundLog) {
                    reportSoundsLogged();
                }
                clearSoundLog();
                reportPlaybackComplete({});
            } else {
                this.slideNext();
            }
        }
    };

    private shouldAutoPlay(): boolean {
        var autoPlay = this.bookInfo.autoAdvance && this.props.landscape; // default or autoPlay==="motion"
        if (this.props.autoplay === "yes") {
            autoPlay = true;
        } else if (this.props.autoplay === "no") {
            autoPlay = false;
        }
        return autoPlay && !this.skipAutoPlay;
    }

    private skipAutoPlay = false;

    // Called from slideChangeTransitionStart
    // - makes an early change to state.currentSwiperIndex, which triggers some
    // class changes to animate the page sizing/shading in 3-page mode
    // - may need to force the page layout class to match the current button
    // setting, before we start to slide it into view
    // - if we're animating motion or showing video, need to get the page into the start state
    // before we slide it in
    private setIndex(index: number) {
        if (this.state.isLoading || this.startingUpSwiper) {
            //console.log("aborting setIndex because still starting up");
            return;
        }
        this.setState({ currentSwiperIndex: index });
        const bloomPage = this.getPageAtSwiperIndex(index);
        if (bloomPage) {
            // We need this in case the page size class has changed since we built
            // the page list, e.g., because of useOriginalPageSize changing, or possibly rotation.
            this.applyPageSizeClass(bloomPage);
            this.animation.HandlePageBeforeVisible(bloomPage);
            // Don't need to be playing a video that's off-screen,
            // and definitely don't want to be reporting analytics on
            // its continued playing.
            this.video.hidingPage();
            this.video.HandlePageBeforeVisible(bloomPage);
            hidingNarrationPage();
            this.music.hidingPage();
            if (
                currentPlaybackMode === PlaybackMode.AudioPaused ||
                currentPlaybackMode === PlaybackMode.VideoPaused
            ) {
                setCurrentPlaybackMode(PlaybackMode.NewPageMediaPaused);
            } else {
                // Stop any audio that is currently playing.
                // In autoplay, this might trigger another page change, so prevent this.
                // (Before we clear the playback mode, which would prevent the abort.)
                this.skipAutoPlay = true;
                abortNarrationPlayback();
                this.skipAutoPlay = false;
                setCurrentPlaybackMode(PlaybackMode.NewPage);
            }
        }
    }

    private getPageAtSwiperIndex(index: number): HTMLElement | null {
        if (this.swiperInstance == null) {
            return null;
        }
        const swiperPage = this.swiperInstance.slides[index] as HTMLElement;
        if (!swiperPage) {
            return null; // unexpected
        }
        const bloomPage = swiperPage.getElementsByClassName(
            "bloom-page",
        )[0] as HTMLElement;
        return bloomPage;
    }

    private getPageIdFromIndex(index: number): string {
        const bloomPage = this.getPageAtSwiperIndex(index);
        if (!bloomPage) {
            throw new Error("No bloomPage at index " + index);
        }
        return bloomPage.getAttribute("id")!;
    }

    // part of the ICurrentPlayer interface (see currentPlayer.ts)
    public getCurrentPage(): HTMLElement | null {
        return this.currentPage;
    }

    private isXmatterPage(): boolean {
        const page = this.currentPage;
        if (!page) {
            return true; // shouldn't happen, but at least it won't be counted in analytics
        }
        const classAttr = page.getAttribute("class");
        if (!classAttr || classAttr.indexOf("bloom-page") < 0) {
            return true; // as above, shouldn't happen, but...
        }
        // This test shouldn't be necessary, all xmatter pages are supposed to have data-xmatter-page,
        // but some (e.g., the final 'End' page in device-xmatter) currently don't. Even if we fix that,
        // it won't necessarily be fixed in existing bloomds.
        if (
            classAttr.indexOf("bloom-backMatter") >= 0 ||
            classAttr.indexOf("bloom-frontMatter") >= 0
        ) {
            return true;
        }
        return page.hasAttribute("data-xmatter-page");
    }

    private reportPageShown(bloomPage: HTMLElement): void {
        this.props.pageShown?.({
            bookInstanceId: this.bookInfo.bookInstanceId,
            pageId: bloomPage.getAttribute("id") ?? "",
            // Many published books have data-page-number on back-matter pages too (BL-7303).
            pageNumber: bloomPage.classList.contains("numberedPage")
                ? (bloomPage.getAttribute("data-page-number") ?? "")
                : "",
        });
    }

    // Called from slideChange, starts narration, etc.
    private showingPage(index: number): void {
        if (this.state.isLoading || this.startingUpSwiper) {
            //console.log("aborting showingPage because still loading");
            return;
        }
        if (this.props.pageChanged) {
            this.props.pageChanged(index);
        }
        const bloomPage = this.getPageAtSwiperIndex(index);
        if (!bloomPage) {
            // It MIGHT be a blank initial or final page placeholder, but more likely, we did a long
            // scroll using the slider, so we're switching to a page that is, for the moment,
            // empty due to laziness. A later render will fill it in. We want to try again then. Not sure how
            // else to make sure that happens.
            // But if swiper itself is gone (we were unmounted), the page is never
            // coming; retrying would loop forever.
            if (this.swiperInstance) {
                this.setPlayerTimeout(() => {
                    // The reader may have gone on to another page meanwhile.
                    if (this.swiperInstance?.activeIndex === index) {
                        this.showingPage(index);
                    }
                }, 50);
            }
            return; // nothing more we can do until the page we want really exists.
        }
        forgetChosenLevelsExceptOf(bloomPage.id);
        this.noteStartOfGame(bloomPage);
        // We will pass options on how to deal with the current page to BP via the
        // 'data-player-options' json.
        const options = this.getPlayerOptionsForPage(bloomPage);
        this.currentPageHidesNavigationButtons =
            options && options.hideNavigation ? true : false;
        const pageHasThingsToPress = hasThingsToPress(bloomPage);
        if (!!this.state.pageHasThingsToPress !== pageHasThingsToPress) {
            this.setState({ pageHasThingsToPress });
        }
        if (this.props.hidingNavigationButtonsCallback) {
            this.props.hidingNavigationButtonsCallback(
                this.currentPageHidesNavigationButtons,
            );
        }
        setScriptedPageMediaPaused(!!this.props.paused);
        if (!bloomPage.hasAttribute(kGameScriptAttribute)) {
            // Such as the score of the game that the reader just played.
            showValuesOnPage(bloomPage, getValuesOfLastGame(bloomPage));
        }
        if (
            bloomPage.hasAttribute(kGameScriptAttribute) &&
            Video.pageHasVideo(bloomPage)
        ) {
            // The script's play puts the page back as it found it at each task, so the buttons of the
            // videos must be there before it starts. (setIndex, which adds them, does not find the page
            // after a jump of several pages.)
            this.video.hidingPage(); // reports how long the last page's video played
            this.video.HandlePageBeforeVisible(bloomPage);
        }
        // Values this sets are used in the render of the new page, so it must NOT
        // be postponed like the other actions below.
        if (this.activityManager.showingPage(index, bloomPage)) {
            this.indicesOfPagesWhereWeShouldPreserveDOMState[index] = true;
        }
        const pageTakesDrags =
            this.activityManager.getActivityAbsorbsDragging();
        if (!!this.state.pageTakesDrags !== pageTakesDrags) {
            this.setState({ pageTakesDrags });
        }
        this.keepPlayerOnPageWhileItAsks();

        // While working on performance, we found that (at least some of) the following was slow.
        // (In a large book, still somewhat inexplicably, the stuff checking for audio was slow).
        // Even though the new page was already computed, we found that this blocked the ui from
        // scrolling it into view. So now we allow that to finish, then do this stuff.
        //console.log(`ShowingPage(${index})`);
        this.setPlayerTimeout(() => {
            this.currentPage = bloomPage;
            this.currentPageIndex = index;
            this.currentPageHasVideo = Video.pageHasVideo(bloomPage);

            // This is probably redundant, since we update all the page sizes on rotate, and again in setIndex.
            // It's not expensive so leaving it in for robustness.
            this.applyPageSizeClass(bloomPage);

            // This doesn't do much if we are paused. But we need to call it to get the first frame
            // of videos to show.
            this.resetForNewPageAndPlay(bloomPage);

            if (this.props.paused && this.animation.shouldAnimate(bloomPage)) {
                //we want to play a ken burns animation, but we're paused. Do enough of the setup
                // to show the first frame, but passing true for paused will prevent it advancing further.
                this.animation.HandlePageBeforeVisible(bloomPage);
                this.animation.HandlePageVisible(bloomPage, this.props.paused);
                this.animation.HandlePageDurationAvailable(
                    bloomPage,
                    computeDuration(bloomPage),
                    this.props.paused,
                );
            }

            if (!this.isXmatterPage()) {
                this.bookInteraction.pageShown(index);
                if (index === this.indexOflastNumberedPage) {
                    this.bookInteraction.lastNumberedPageWasRead = true;
                }
            }

            this.reportPageShown(bloomPage);

            if (this.props.reportPageProperties) {
                // Informs containing react controls (in the same frame)
                this.props.reportPageProperties({
                    hasAudio: pageHasAudio(bloomPage),
                    hasMusic: this.music.pageHasMusic(bloomPage),
                    hasVideo: this.currentPageHasVideo,
                });
            }

            this.bookInteraction.reportedAudioOnCurrentPage = false;
            this.bookInteraction.reportedVideoOnCurrentPage = false;
            this.sendUpdateOfBookProgressReportToExternalContext();

            // these were hard to get right. If you change them, make sure to test both mouse and touch mode (simulated in Chrome)
            this.swiperInstance.params.noSwiping =
                this.activityManager.getActivityAbsorbsDragging();
            this.swiperInstance.params.touchRatio =
                this.activityManager.getActivityAbsorbsDragging() ? 0 : 1;
            // didn't seem to help: this.swiperInstance.params.allowTouchMove = false;
            this.updateKeyboard();

            const soundItems = Array.from(
                bloomPage.querySelectorAll<HTMLElement>("[data-sound]"),
            );
            soundItems.forEach((elt: HTMLElement) => {
                elt.addEventListener("click", playSoundOf);
            });
        }, 0); // do this on the next cycle, so we don't block scrolling and display of the next page
    }

    private addScrollbarsToPageWhenReady(index: number): void {
        if (this.state.isLoading || this.startingUpSwiper) {
            //console.log("aborting showingPage because still loading");
            return;
        }
        const bloomPage = this.getPageAtSwiperIndex(index);
        if (!bloomPage) {
            // It MIGHT be a blank initial or final page placeholder, but more likely, we did a long
            // scroll using the slider, so we're switching to a page that is, for the moment,
            // empty due to laziness. A later render will fill it in. We want to try again then. Not sure how
            // else to make sure that happens.
            // But if swiper itself is gone (we were unmounted), the page is never
            // coming; retrying would loop forever.
            if (this.swiperInstance) {
                this.setPlayerTimeout(
                    () => this.addScrollbarsToPageWhenReady(index),
                    50,
                );
            }
            return; // nothing more we can do until the page we want really exists.
        }
        addScrollbarsToPage(bloomPage, BloomPlayerCore.handlePointerMoveEvent);
    }

    // This method is attached to the pointermove and pointerup events.  If the event was
    // caused by a mouse and is in the NiceScroll thumb area, we need to stop it from
    // propagating any further. This is because Swiper interprets the horizontal component
    // of the mouse movement as a swipe while NiceScroll interprets the vertical component
    // of the mouse movement as a scroll.  We want the scroll, but not the swipe.  See BL-14079.
    // Investigation shows that Swiper uses pointer event handlers and NiceScroll uses mouse
    // event handlers, so stopping the propagation of the pointer events doesn't effect the
    // scrolling, but does stop the swiping.
    static handlePointerMoveEvent(e: PointerEvent) {
        if (
            // touch devices seem to work okay at not mixing scrolling and swiping.
            // (I tested BR alpha and blorg/Chrome on a Samsung tablet, plus emulators
            // in Chrome.)  For touch devices, the touch has to be outside the NiceScroll
            // thumb area to initiate scrolling, whereas for mouse devices, the mouse down
            // has to be inside the NiceScroll thumb area to initiate scrolling.
            e.pointerType === "mouse" &&
            (e.target as HTMLDivElement)?.closest(".nicescroll-cursors")
        ) {
            e.stopPropagation();
        }
    }

    // called by narration.ts
    public storeAudioAnalytics(duration: number): void {
        if (duration < 0.001 || Number.isNaN(duration)) {
            return;
        }

        this.bookInteraction.totalAudioDuration += duration;

        if (this.isXmatterPage()) {
            // Our policy is only to count non-xmatter audio pages. BL-7334.
            return;
        }

        if (!this.bookInteraction.reportedAudioOnCurrentPage) {
            this.bookInteraction.reportedAudioOnCurrentPage = true;
            this.bookInteraction.audioPageShown(this.currentPageIndex);
        }
        this.sendUpdateOfBookProgressReportToExternalContext();
    }

    // part of the ICurrentPlayer interface (see currentPlayer.ts)
    public storeVideoAnalytics(duration: number) {
        // We get some spurious very small durations, including sometimes a zero on a page that
        // doesn't have any video.
        if (duration < 0.001) {
            return;
        }
        this.bookInteraction.totalVideoDuration += duration;
        if (
            !this.bookInteraction.reportedVideoOnCurrentPage &&
            !this.isXmatterPage()
        ) {
            this.bookInteraction.reportedVideoOnCurrentPage = true;
            this.bookInteraction.videoPageShown(this.currentPageIndex);
        }
        this.sendUpdateOfBookProgressReportToExternalContext();
    }

    // This should only be called when NOT paused, because it will begin to play audio and highlighting
    // and animation from the beginning of the page.
    private resetForNewPageAndPlay(bloomPage: HTMLElement): void {
        if (this.props.paused) {
            // still need to do this to show the first frame.
            this.video.HandlePageVisible(bloomPage, () => this.props.paused);
            // Don't do anything else if paused
            return;
        }
        setCurrentNarrationPage(bloomPage);
        // State must be set before calling HandlePageVisible() and related methods.
        // On a page whose play comes from a script, each task plays the videos (scriptedGamePlay.ts).
        if (
            this.currentPageHasVideo &&
            !bloomPage.hasAttribute(kGameScriptAttribute)
        ) {
            const handleVideoAndMusic = () => {
                this.video.HandlePageVisible(
                    bloomPage,
                    () => this.props.paused,
                );
                this.music.pause(); // in case we have audio from previous page
            };
            setCurrentPlaybackMode(PlaybackMode.VideoPlaying);
            if (!this.sentBloomNotification) {
                this.sentBloomNotification = true; // actually we may not, but if we don't, we never want to
                if (this.props.shouldReportSoundLog) {
                    // This notification allows Bloom to start recording video at the optimum moment,
                    // when the first page is rendered enough for us to start playing its video.
                    sendStringToBloomApi(
                        "/publish/av/startRecording",
                        this.videoList,
                    ).then(handleVideoAndMusic);
                    return; // don't call handleVideoAndMusic until the post returns
                }
            }
            handleVideoAndMusic(); // if we decided not to post to bloom api
        } else {
            this.playAudioAndAnimation(bloomPage);
        }
    }

    sentBloomNotification: boolean = false;

    public playAudioAndAnimation(bloomPage: HTMLElement | undefined) {
        if (this.activityManager.getActivityManagesSound()) {
            this.activityManager.doInitialSoundAndAnimation();
            return; // we don't just want to play them all, the activity code will do it selectively.
        }
        setCurrentPlaybackMode(PlaybackMode.AudioPlaying);
        if (!bloomPage) return;

        const duration = computeDuration(bloomPage);
        this.animation.HandlePageDurationAvailable(
            bloomPage!,
            duration,
            this.props.paused,
        );

        // Tail end of the method, happens at once if we're not posting, only after
        // the post completes if we are.
        const finishUp = () => {
            if (Animation.pageHasAnimation(bloomPage as HTMLDivElement)) {
                this.animation.HandlePageBeforeVisible(bloomPage);
            }
            this.animation.HandlePageVisible(bloomPage, this.props.paused);
            // After we set up the animation, because we'd prefer to play the copies of any
            // narratable overlays in it.
            playAllSentences(bloomPage, this.animation.animatableCanvas);
            this.music.HandlePageVisible(bloomPage);
        };

        if (!this.sentBloomNotification) {
            this.sentBloomNotification = true; // actually we may not, but if we don't, we never want to
            //console.log("sending startRecording");

            // This notification allows Bloom to start recording video at the optimum moment,
            // when the first page is rendered enough for us to start playing its audio (if any).
            // We delay starting any animations and audio until it actually has started recording
            // (that is, the post completes).
            // Note that, if we report videos and they turn out to contain audio, Bloom will
            // display a message and the post may fail with 'canceled'.
            // Not doing anything about that because Bloom immediately closes the window
            // containing this player.
            if (this.props.shouldReportSoundLog) {
                sendStringToBloomApi(
                    "/publish/av/startRecording",
                    this.videoList,
                ).then(finishUp);
                return; // don't 'finishUp' until the post returns
            }
        }
        finishUp(); // if we decided not to post to bloom api
    }

    // This seems like it should work (if media.track.enabled is set in about:config) but doesn't.
    // Maybe we need to make a similar video element in the live document? Maybe we need to load it
    // or even start playing it? Decided to try on the C# side.
    // Got somethin working with ffmpeg...thought it worth saving this attempt.
    // getHasAudioInVideo(doc: Document): boolean {
    //     for (const e of Array.from(doc.getElementsByTagName("video"))) {
    //         var tracks = (e as any).audiotracks;
    //         var ev = e as HTMLVideoElement;
    //         console.log(
    //             " video with src " +
    //                 ev.getElementsByTagName("source")[0].getAttribute("src") +
    //                 " has " +
    //                 tracks?.length +
    //                 " tracks"
    //         );
    //         if (tracks && tracks.length) {
    //             return true;
    //         }
    //     }
    //     return false;
    // }

    getVideoList(doc: Document): string {
        let result = "";
        for (const e of Array.from(doc.getElementsByTagName("video"))) {
            var ev = e as HTMLVideoElement;
            var src = ev.getElementsByTagName("source")[0].getAttribute("src");
            if (result) {
                result += "|"; // illegal in file names, so should be a safe separator.
            }
            result += src;
        }
        return result;
    }

    // A link to the first page of a score starts the score again. Not one that goes back, nor one to the
    // page that shows, which goes nowhere.
    private startScoreAgainIfLinked(
        clicked: HTMLElement,
        { bookUrl, pageId }: { bookUrl?: string; pageId?: string },
    ) {
        const link = clicked.closest("[href], [data-href]");
        const href =
            link?.getAttribute("href") || link?.getAttribute("data-href");
        if (
            bookUrl || // another book has scores of its own
            !pageId ||
            href === "back" ||
            pageId === this.getPageIdFromIndex(this.state.currentSwiperIndex)
        ) {
            return;
        }
        startScoreAgainForLinkTo(pageId, this.getPagesOfBook());
    }

    // On a page with things to press, a page-turn button that lies over the page takes only the
    // presses on its arrow (.pageHasThingsToPress in bloom-player-ui.less). The page gets the others,
    // and one that is not near anything the reader can press still turns the page. Returns the button that
    // the mouse is over in that case, or null.
    private getPageTurnButtonAt(e: React.MouseEvent): HTMLElement | null {
        const page = (e.target as Element).closest(
            ".swiper-slide-active .bloom-page",
        );
        if (!this.state.pageHasThingsToPress || !page) return null;
        const buttons = Array.from(
            this.rootDiv?.querySelectorAll<HTMLElement>(
                ".swiper-button-prev, .swiper-button-next",
            ) ?? [],
        );
        const button = buttons.find((b) => {
            // A button that is not displayed has an empty box.
            const box = b.getBoundingClientRect();
            return (
                e.clientX > box.left &&
                e.clientX < box.right &&
                e.clientY > box.top &&
                e.clientY < box.bottom &&
                getComputedStyle(b).visibility !== "hidden"
            );
        });
        return button && !isThingToPressNear(page, e.clientX, e.clientY)
            ? button
            : null;
    }

    // Turns the page for a click on the empty part of a page-turn button. This sees the click before the
    // page does, because a scripted game that is not being played stops every click at its page.
    private handleClickCapture(e: React.MouseEvent): void {
        const pressed = this.pageTurnButtonPressed;
        this.pageTurnButtonPressed = null;
        if (!pressed || pressed !== this.getPageTurnButtonAt(e)) return;
        e.stopPropagation();
        if (pressed.classList.contains("swiper-button-next")) {
            this.slideNext();
        } else {
            this.slidePrevious();
        }
    }

    // The arrow turns the page, except where it covers an answer, a link or the like, which then gets
    // the click.
    private handleArrowClick(e: React.MouseEvent, turnPage: () => void): void {
        const page = this.rootDiv?.querySelector(
            ".swiper-slide-active .bloom-page",
        );
        // While a page slides in, things pass under the arrow that the reader is not aiming at. A click
        // made with the keyboard or by a script has detail 0 and is at no point.
        const thing =
            page && e.detail > 0 && !this.swiperInstance?.animating
                ? getThingUnderArrow(page, e.clientX, e.clientY)
                : null;
        if (thing) {
            this.setState({ ignorePhonyClick: false }, () => thing.click());
        } else {
            turnPage();
        }
    }

    private handlePageClick(e: React.MouseEvent): void {
        if (
            // Check for special circumstance that should prevent normal click handling. That is,
            // we're not processing a phony click from touching a nav button
            !this.state.ignorePhonyClick &&
            // either this page isn't an activity that needs to handle all clicks itself
            // or this is an href link in an overlay which we need to handle anyway
            (!this.activityManager.getActivityAbsorbsClicking() ||
                ((e.target as HTMLElement).closest("[data-href]") &&
                    (e.target as HTMLElement).closest(".bloom-canvas"))) &&
            // the click isn't in a video container
            // (clicks in video containers are probably aimed at the video controls.
            // I tried adding another click handler to the video container with stopPropagation,
            // but for some reason it didn't work. (JT: probably a capturing handler on an outer element))
            !(e.target as HTMLElement).closest(".bloom-videoContainer")
        ) {
            if (
                (e.target as HTMLElement).closest("[href], [data-href]") &&
                this.shownPageKeepsPlayer()
            ) {
                // A link goes nowhere, and adds nothing to the history, while the page keeps
                // the player.
                e.stopPropagation();
                e.preventDefault();
                this.setState({ ignorePhonyClick: false });
                return;
            }
            const gameButton = (e.target as HTMLElement).closest(
                `[${kGameButtonAttribute}]`,
            );
            if (gameButton) {
                e.stopPropagation();
                e.preventDefault();
                this.setState({ ignorePhonyClick: false });
                this.pressGameButton(gameButton);
                return;
            }
            const newLocation = checkClickForBookOrPageJump(
                e.nativeEvent as MouseEvent,
                this.bookInfo.bookInstanceId,
                () => this.getPageIdFromIndex(this.state.currentSwiperIndex),
            );
            if (newLocation) {
                if (newLocation.pageId && !newLocation.bookUrl) {
                    const { pageId } = newLocation;
                    const levelId = (e.target as HTMLElement)
                        .closest("[href], [data-href]")!
                        .getAttribute(kLevelAttribute);
                    chooseLevel(pageId, levelId);
                    const page = this.getPagesOfBook().find(
                        (one) => one.id === pageId,
                    );
                    const game = page?.getAttribute(kGameAttribute);
                    if (game && page!.getAttribute("data-activity")) {
                        this.gamesStarted.set(game, { pageId, levelId });
                    }
                }
                this.startScoreAgainIfLinked(
                    e.target as HTMLElement,
                    newLocation,
                );
                if (newLocation.pageId && !newLocation.bookUrl) {
                    this.menusUsed.set(
                        newLocation.pageId,
                        this.getPageIdFromIndex(this.state.currentSwiperIndex),
                    );
                }
                this.navigate(newLocation.bookUrl, newLocation.pageId);
                e.stopPropagation(); // Stop click from propagating up
                e.preventDefault(); // Prevent default link behavior
            } else if (this.props.onContentClick) {
                this.props.onContentClick(e);
            }
        }
        this.setState({
            ignorePhonyClick: false,
        });
    }
}
function htmlEncode(str: string): string {
    return str.replace("%23", "#").replace(/[\u00A0-\u9999<>\&]/gim, (i) => {
        return "&#" + i.charCodeAt(0) + ";";
    });
}
function doesBookHaveImageDescriptions(body: HTMLBodyElement): boolean {
    const xpath =
        "//div[contains(@class, 'bloom-imageDescription')]" +
        "/div[contains(@class, 'bloom-editable') and contains(@class, 'bloom-visibility-code-on')]" +
        "//*[contains(@class, 'audio-sentence') or contains(@class, 'bloom-highlightSegment')]";
    const imgDescDivs = body.ownerDocument!.evaluate(
        xpath,
        body,
        null,
        XPathResult.UNORDERED_NODE_SNAPSHOT_TYPE,
        null,
    );
    if (imgDescDivs.snapshotLength > 0) return true;
    // Perhaps the user never split TextBox recordings into segments for image descriptions
    // because none of them had multiple sentences.  Playback works fine without the segmentation,
    // so check for this condition as well.
    const xpath2 =
        "//div[contains(@class, 'bloom-imageDescription')]" +
        "/div[contains(@class, 'bloom-editable') and contains(@class, 'bloom-visibility-code-on') and @data-audiorecordingmode='TextBox']" +
        "/p[text()]";
    const imgDescParas = body.ownerDocument!.evaluate(
        xpath2,
        body,
        null,
        XPathResult.UNORDERED_NODE_SNAPSHOT_TYPE,
        null,
    );
    return imgDescParas.snapshotLength > 0;
}

// Relevant part of the interface we expect for the object stored as json in data-bubble-alternates.
// (There is more structure inside tails, but BP doesn't even use the tails data at all.)
