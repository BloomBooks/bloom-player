# Bloom Player behaviors and the tests that check them

This is the list of what a reader, or a page that hosts the player, can see Bloom Player do, and
of the test that checks each behavior now. It defines what "a complete set of end-to-end tests"
means for bloom-player: the suite is complete when every row that is worth a test has one.

A pull request that adds or changes a test updates the row of each behavior that the test
checks.

## How to read a row

- **Behavior**: one plain sentence, as a reader or a host would see it.
- **Test now**: the test that checks the behavior, as `file` › test name. An e2e test is in
  `e2e/`; a unit test (vitest, jsdom) is in `src/`. "none" means that nothing checks it. Each
  entry was chosen after reading what the test asserts, not only its name.
- **State**:
  - **tested**: a test in a real browser checks what the reader sees, or a unit test checks
    the whole behavior well enough that an e2e test would add little.
  - **partly**: a test checks part of the behavior, or only the logic behind it in jsdom where
    the browser matters (swiper, media, layout, timing).
  - **none**: nothing checks it.
- **Cost**: what a mistake would cost readers.
  - **high**: many readers could not read or hear the book.
  - **medium**: one kind of book, host or setting is broken, or the book reads badly.
  - **low**: a cosmetic fault, or a rarely used setting.
- **Source**: the files behind the behavior, under `src/`.
- **Doubt**: a mark (†) on a behavior whose test I doubt is worth having; the reason follows
  the row's sentence.

The groups are small enough that one worker could test a group in one pull request. Most of
the books named below are in `public/testBooks`; a group that needs a book that is not there
says so.

The e2e tests run only in Chromium (the one `chromium` project of `playwright.config.ts`).
`e2e/games/` runs nightly with `playwright.games.config.ts`, not with `pnpm test:e2e`.
`pnpm test:old-chromium` (`scripts/old-chromium-smoke.mjs`) opens every test book in Chrome
54 during preflight; it is not in CI.

## 1. Loading a book

| # | Behavior | Test now | State | Cost | Source |
|---|---|---|---|---|---|
| 1.1 | A book opens on its cover from a `url` that names its folder. | `smoke.spec.ts` › loads a book and shows its cover; unit `bloom-player-core.test.tsx` › loads a book from a folder url and renders nearby pages | tested | high | `bookLoader.ts`, `bloom-player-core.tsx` |
| 1.2 | A book opens from a `url` that names its `.htm` file, or whose folder has a `%2f`-encoded slash. | unit `bloom-player-core.test.tsx` › loads a book given the full url of its .htm file, › …%2f-encoded slash; unit `bookLoader.test.ts` › computeBookUrlParts; e2e books in `widgets.spec.ts` and `motion.spec.ts` open by their `.htm` | tested | high | `bookLoader.ts` |
| 1.3 | A spinner shows until the book arrives. | unit `bloom-player-core.test.tsx` › shows a loading spinner before the book arrives | tested | low | `bloom-player-core.tsx` |
| 1.4 | A book that cannot be fetched shows the load-failed icon and message, not a blank page. | `loading-problems.spec.ts` › a book that cannot be fetched shows the load-failed icon and message (a missing folder, a missing meta.json, a `/book/` url that names no book, a server that does not answer); unit `bloom-player-core.test.tsx` › shows the load-failed UI when the book cannot be fetched | tested | medium | `bloom-player-core.tsx` (`HandleLoadingError`) |
| 1.5 | A book that needs a newer player says which feature needs it, and names the host app (Bloom Reader, BloomPUB Viewer) from the `host` parameter. | `loading-problems.spec.ts` › a book that needs a newer player says which feature needs it (each `host` wording, Bloom Library's wording, the feature that needs the newest player, and a book whose features the player has) | tested | medium | `bloom-player-core.tsx` (`getRequiredVersionMessage`) |
| 1.6 | Opening a book raises no script error in the page. | `smoke.spec.ts` › loads a book and shows its cover; `widgets.spec.ts`; `activities.spec.ts` › an activity script… (each collects `pageerror`) | tested | high | all |
| 1.7 | Pictures, fonts and sounds whose file names hold spaces, `%`, `#` or parentheses load (BL-7779, BL-8652, BL-12989, BL-8207). | `odd-file-names.spec.ts` (a book folder, a picture, a background picture, background music and a game's sound, each named with spaces, `#`, `%` and parentheses; a font named with spaces and parentheses, since font files' names come from their makers); unit `shared/dragActivityRuntime.test.ts` › sound file names are URL-encoded… Narration files are named by sentence ids, so their names hold none of these. | tested | medium | `bookLoader.ts` (`fixRelativeUrls`), `utilities/domHelper.ts`, `music.ts` |
| 1.8 | The book's own stylesheets (book, appearance, custom collection styles, bold and italic) style its pages, and do not restyle the player's controls (BL-7553, BL-9504). | `book-styles.spec.ts` › each of the book's stylesheets styles its pages (Basic Book.css, appearance.css with `:root`, customCollectionStyles.css, the htm's own styles), › bold and italic text shows in the bold and italic faces of Andika New Basic; › the book's stylesheets do not restyle the player's controls is marked as failing: BL-17636, the build leaves out the scoped-styles polyfill, so a book's rules hide or restyle the app bar and page-turn buttons. Unit `scoped-styles-polyfill.test.ts` (selector rewriting only) | partly | medium | `stylesheets.ts`, `scoped-styles-polyfill.js`, `scoped-styles-selectors.js` |
| 1.9 | A book shows its front and back matter pages (cover, title page, credits, back covers) in order (BL-12703). | `navigation.spec.ts` › turns pages by content, from the crab page to the back covers; `page-slider.spec.ts` (covers, title page, credits) | tested | high | `bloom-player-core.tsx` (`finishUp`) |

## 2. Turning pages

| # | Behavior | Test now | State | Cost | Source |
|---|---|---|---|---|---|
| 2.1 | Next and Previous turn the page; Previous is disabled on the cover and Next on the last page. | `navigation.spec.ts` › turns pages forward and back with the navigation buttons, › turns pages by content… | tested | high | `bloom-player-core.tsx` |
| 2.2 | Two quick Nexts, or a Next during the half second after a book opens, land on a page that shows its content (BL-17188). | `navigation.spec.ts` › two Nexts during the startup window land on a page with its content | tested | high | `bloom-player-core.tsx` (`finishUp`, startup window) |
| 2.3 | A swipe on a touch screen turns the page. | `page-turning.spec.ts` › on a touch screen › a swipe to the left turns to the next page, and one to the right turns back; `activities.spec.ts` › on a touch screen › a checkbox quiz shown again turns the page on a swipe… | tested | high | `bloom-player-core.tsx` (swiper) |
| 2.4 | On a touch screen the player hides the Next and Previous buttons. | `page-turning.spec.ts` › on a touch screen › the player hides the Next and Previous buttons, and › without a touch screen, the player shows the Next and Previous buttons | tested | low | `bloom-player-core.tsx`, `bloom-player-ui.less` |
| 2.5 | The arrow keys turn pages, and Home and End go to the first and last page (BL-8980). | `page-turning.spec.ts` › the arrow keys turn pages, and Home and End go to the first and last page | tested | medium | `bloom-player-core.tsx` (`handleDocumentLevelKeyDown`), swiper keyboard |
| 2.6 | Dragging the page slider's knob, or clicking the slider, goes to that page, and the slider follows pages turned another way. | `page-slider.spec.ts` (all three tests, TC 195) | tested | medium | `bloom-player-controls.tsx` |
| 2.7 | The page slider's labels are the page numbers printed on the pages, not counts that include front matter. | `page-turning.spec.ts` › the page slider's label is the page number printed on the page, not the page's position (the label above the knob; the mark at the bar's end shows the count of all pages, front matter included, which `bloom-player-controls.tsx` sets on purpose) | tested | low | `bloom-player-controls.tsx`, `bloom-player-core.tsx` (`reportBookProps`) |
| 2.8 | A right-to-left book turns pages from right to left: Next is on the left, and a swipe goes the other way. | `page-turning.spec.ts` › a right-to-left book › puts Next on the left and the next page to the left of the one showing, › turns to the next page on the Left arrow key, › has its page slider start at the right; › on a touch screen › in a right-to-left book, a swipe to the right turns to the next page (book `rtl-book`); unit `bloom-player-core.test.tsx` › puts swiper in RTL mode and reports isRtl for an RTL book | tested | high | `bloom-player-core.tsx` (swiper `rtl`) |
| 2.9 | A long page shows a scroll bar inside the page; dragging it scrolls the text and does not turn the page (BL-14112, BL-14202). | `scroll-without-swipe.spec.ts` › dragging a long page's scrollbar… (TC 721); unit `shared/scrolling.test.ts` › gives no scroll bar to a box whose text fits | tested | medium | `shared/scrolling.ts` |
| 2.10 | Clicking an answer while the mouse or finger moves a little does not turn the page (TC 747). | `quiz-answer-click.spec.ts` (all tests) | tested | medium | `bloom-player-core.tsx` (`handlePointerMoveEvent`), `activities/domActivities/SimpleCheckboxQuiz.ts` |

No test book is right-to-left yet; 2.8 and 5.10 need one.

## 3. Links and history

| # | Behavior | Test now | State | Cost | Source |
|---|---|---|---|---|---|
| 3.1 | A link to a page of the same book, or to a page of another book (`/book/<id>#<page>`), goes there; the back button returns through each jump; `#back` acts as the back button; the back button is disabled when nothing is left. | `multibook.spec.ts` › navigates between books and back through history; unit `navigation.test.ts` | tested | medium | `navigation.ts`, `bloom-player-core.tsx` (`navigate`) |
| 3.2 | The url may open a book at a page by its id (`#<pageId>`). | `multibook.spec.ts` (opens by hash); unit `bloom-player-core.test.tsx` › starts at the page identified by a #pageId hash | tested | medium | `bloom-player-core.tsx` |
| 3.3 | A link to an `http(s)` address opens in a new window or tab. | `links.spec.ts` › a link to a web address opens in a new window or tab (a `data-href` on a title, an `<a href>` in a page's text); unit `navigation.test.ts` › handles external links | tested | medium | `navigation.ts` |
| 3.4 | A link on a picture's overlay (a comic bubble or other canvas element) works, also on an activity page (BL-15707). | `links.spec.ts` › a link on a canvas element works under a comic bubble's drawing (a link on a canvas element and on a picture, on a game page and on an ordinary page) | tested | medium | `bloom-player-core.tsx` (`handlePageClick`) |
| 3.5 | With `showBackButton`, the back button shows even with no history, and with no in-player history it sends `backButtonClicked` to the host. | `url-params.spec.ts` › showBackButton displays an enabled back button that defers to the host; `iframe-host.spec.ts` › works inside a host iframe and posts messages to the host | tested | medium | `bloom-player-controls.tsx`, `controlBar.tsx`, `externalContext.ts` |
| 3.6 | `backButtonIcon` chooses an arrow ("Go Back") or an ellipsis ("More Menu"). | `iframe-host.spec.ts` › embedded back button with backButtonIcon=… shows… | tested | low | `controlBar.tsx` |

## 4. The control bar and URL settings

| # | Behavior | Test now | State | Cost | Source |
|---|---|---|---|---|---|
| 4.1 | `start-page` opens the book at that page (also with non-ASCII digits). | `url-params.spec.ts` › start-page opens the book at the requested page; unit `utilities/math.test.ts` › normalizeDigits | tested | medium | `bloom-player-controls.tsx` |
| 4.2 | `hideNavButtons` disables the Next and Previous buttons. | `url-params.spec.ts` › hideNavButtons hides the page-turning buttons | tested | low | `bloom-player-core.tsx` |
| 4.3 | The Play/Pause button pauses whatever plays on the page (narration, video, music, motion) and resumes it where it stopped (BL-7211, BL-7306, BL-7507, BL-9967, BL-10006). | `play-pause.spec.ts` › Pause stops a motion page's narration, music and motion, and Play resumes each where it stopped; › Pause stops a video, and Play resumes it where it stopped | tested | high | `controlBar.tsx`, `bloom-player-core.tsx` (`handlePausePlay`, `pauseAllMultimedia`) |
| 4.4 | The space bar pauses and resumes. | `play-pause.spec.ts` › the space bar pauses the narration without turning the page, and resumes it | tested | low | `bloom-player-controls.tsx` (keydown) |
| 4.5 | `paused=true` opens the book paused. | `play-pause.spec.ts` › paused=true opens a motion page with nothing playing and the picture still at its start, until Play | tested | low | `bloom-player-controls.tsx` |
| 4.6 | With `allowToggleAppBar`, a click on the page hides or shows the control bar, the page rescales to fit, and the player sends `hideNavBar` or `showNavBar` to the host; `initiallyShowAppBar=false` starts without it. A click on a quiz answer does not toggle it (BL-7533). | `control-bar.spec.ts` › allowToggleAppBar › a click on the page hides the control bar, enlarges the page and tells the host; another brings them back; › without it, a click on the page leaves the control bar alone; › initiallyShowAppBar=false opens the book without the control bar, and a click shows it; › a click on a quiz answer chooses the answer and leaves the control bar alone (BL-7533) | tested | medium | `bloom-player-controls.tsx` (`onContentClick`), `externalContext.ts` |
| 4.7 | The full-screen button enters and leaves full screen; `hideFullScreenButton` removes it (BL-8834). | `control-bar.spec.ts` › the full-screen button › enters full screen, and leaves it again; › hideFullScreenButton=true removes it (BL-8834). The button's icon, which should change to "Exit Full Screen", is not checked: the bar chooses it only when it renders again, which in a real browser the window's resize causes, and Playwright's Chromium enters full screen without resizing the window | tested | low | `controlBar.tsx` |
| 4.8 | Each button that `extraButtons` asks for shows with its icon and title, and a click sends its id to the host. | `control-bar.spec.ts` › extraButtons › each shows with its icon and title, and a click sends its id to the host | tested | low | `bloom-player-controls.tsx` (`getExtraButtons`), `controlBar.tsx` |
| 4.9 | `videoPreviewMode` shows the page without the control bar's buttons, for Bloom's Publish > Audio or Video. | `control-bar.spec.ts` › videoPreviewMode › shows the page with the control bar but without its back, Play/Pause and full-screen buttons or the page chooser; › the ordinary player shows the bar's buttons and the page chooser | tested | medium | `bloom-player-controls.tsx`, `controlBar.tsx` |
| 4.10 | The player's version shows in its diagnostic information (BL-14342). † A version string is declared, not worked out. | none | none | low | `diagnostic-info-control.tsx` |
| 4.11 | The control bar's labels are in the reader's UI language, not the book's (BL-9796). | `language-choice.spec.ts` › the control bar's labels › in a French browser › are in French in an English book; › in a Spanish browser › are in Spanish in a French book; › in a browser whose language the player lacks › are in the book's first language. › in an English browser › are in English in a French book is marked as failing: the player's strings have no English, so an English reader gets the book's French ([BL-17616](https://issues.bloomlibrary.org/youtrack/issue/BL-17616)). Unit `l10n/localizationManager.test.ts` (page text) | partly | low | `l10n/`, `controlBar.tsx` |

## 5. Languages

| # | Behavior | Test now | State | Cost | Source |
|---|---|---|---|---|---|
| 5.1 | The language menu lists the book's languages and switching shows the chosen language's text. | `language-menu.spec.ts` › lists the book's languages and switches the active one; unit `bloom-player-core.test.tsx` › shows only the active language's text after a language change | tested | high | `languageMenu.tsx`, `langVisibility.ts`, `langData.ts` |
| 5.2 | Blocks that Bloom marks for the first, second or national language keep their own rules when the reader changes language. | unit `langVisibility.test.ts` (all) | tested | medium | `langVisibility.ts` |
| 5.3 | A book in one language shows no language button. † Declared by one condition. | none | none | low | `controlBar.tsx` |
| 5.4 | `lang` opens the book in that language, and `videoSettings` can choose it too (BL-8289). | `language-choice.spec.ts` › the language that the book opens in › the lang url setting opens the book in that language; › videoSettings chooses the language as lang does; › lang wins over the language of videoSettings; › a lang that the book lacks opens it in its first language | tested | medium | `bloom-player-controls.tsx` |
| 5.5 | After a change of language, the cover no longer shows the book's first-language name and topic (BL-11133, BL-9384). | `language-choice.spec.ts` › the cover's first-language name and topic › go away when the reader changes language, and come back with the first language; › do not show in a book that opens in another language (the topic is added to drag and drop games as it is served) | tested | low | `langVisibility.ts` |
| 5.6 | Narration plays the chosen language's recordings after a change (BL-7301, BL-17227). | `language-narration.spec.ts` › a video preview plays the narration of the language chosen last; › a reader who chooses another language hears that language's narration | tested | high | `shared/narration.ts`, `bloom-player-core.tsx` |
| 5.7 | Comic bubbles switch to the layout saved for the chosen language. | `language-choice.spec.ts` › comic bubbles take the layout saved for the chosen language (position and comic SVG, both ways; the English layout and the SVGs are added to drag and drop games as it is served) | tested | medium | `langVisibility.ts` (bubble alternates) |
| 5.8 | A Simple Choice activity shows its choices in the chosen language (BL-13632). | `language-choice.spec.ts` › a Simple Choice activity › shows its choices in the chosen language (French choices are added to Bloom 6.6 Games as it is served). › still marks the right choice after a change of language is marked as failing: after a change of language on the page, its buttons do nothing until the reader turns away and back ([BL-17637](https://issues.bloomlibrary.org/youtrack/issue/BL-17637)) | partly | medium | `activities/domActivities/SimpleDomChoice.ts`, `langVisibility.ts` |
| 5.9 | The menu names each language by its own name (autonym), also for codes such as `zh-CN` (BL-8268). | `language-choice.spec.ts` › the language menu's names › name a language by its autonym, with its English name, also for a code with a region (`zh-CN` as 中文 (Chinese)); › keep the book's own name for a language, with its English name; unit `bookInfo.test.ts` (part) | tested | low | `autonyms.ts`, `langData.ts` |
| 5.10 | A right-to-left language's text shows right to left. † Mostly the book's own CSS. | none | none | medium | book CSS, `bloom-player-core.tsx` |

## 6. Talking books (narration)

| # | Behavior | Test now | State | Cost | Source |
|---|---|---|---|---|---|
| 6.1 | A talking book reads each sentence aloud in turn and highlights the sentence being read. | `narration.spec.ts` › a talking book reads each sentence of a box in turn, highlighting only the one being read | tested | high | `shared/narration.ts` |
| 6.2 | When the browser blocks sound, a big Play button covers the page; a tap starts the narration (BL-16146). | `audio.spec.ts` › narration is blocked before interaction, then plays after the big play button; unit `bloom-player-core.test.tsx` › reports forced pause… | tested | high | `bloom-player-controls.tsx`, `bloom-player-core.tsx` |
| 6.3 | Narration recorded as Opus plays from the `.opus` files. | `audio.spec.ts` › narration marked as Opus requests the .opus file and plays to the end | tested | medium | `shared/narration.ts` |
| 6.4 | Sentences play in the order that their tab indexes give. | unit `narration.test.ts` › sortAudioElements… (4 tests) | tested | medium | `shared/narration.ts` |
| 6.5 | A box recorded as a whole highlights each sentence (or word) at its recorded time. | `narration.spec.ts` › a box recorded as a whole highlights each of its segments at its recorded time | tested | high | `shared/narration.ts` (`onSubElementHighlightTimeEnded`) |
| 6.6 | A cover title split into phrases keeps its spaces while each phrase plays (TC 185). | `title-segment-spacing.spec.ts` (all) | tested | low | `shared/narration.ts` (`fixHighlighting`) |
| 6.7 | The first second of a talking book's audio is not cut off when the book opens (BL-15220). | `narration.spec.ts` › a talking book opened on its cover / on an inner page plays its first recording from its very start (that it starts at 0, unmuted, never moved, and plays as one stretch; BL-15220 itself came from the reporter's computer) | tested | medium | `bloom-player-core.tsx`, `shared/narration.ts` |
| 6.8 | The sentence being read scrolls into view in a long text box (BL-11679). | `narration.spec.ts` › the sentence being read scrolls into view in a text box too small for its text | tested | medium | `shared/narration.ts` (`scrollElementIntoView`) |
| 6.9 | Turning the page stops the narration, video and music of the page left (BL-13905, BL-14341). | `leaving-a-page.spec.ts` (all three: narration and its sentences not yet read, video, and music when the page turned to has none; music that goes on across pages is 10.1); unit `narration.test.ts` › hidingPage stops shared sequential video playback | tested | high | `bloom-player-core.tsx`, `shared/narration.ts` (`hidingPage`) |
| 6.10 | With image descriptions on, the player reads a picture's description and then the page's text; the eye button turns that off and on (TC 576). | `image-description-toggle.spec.ts` (both tests) | tested | medium | `shared/narration.ts` (`setIncludeImageDescriptions`), `imageDescriptionIcon.tsx`, `controlBar.tsx` |
| 6.11 | Each picture whose description is playing is outlined in yellow, front cover included (TC 575, BL-15675). | `image-description-highlight.spec.ts` (TC 575) | tested | medium | `shared/narration.ts`, `bloom-player-content.less` |
| 6.12 | The image-description button shows only in a book with recorded descriptions. | `image-description-button.spec.ts` (all three) | tested | low | `bloom-player-core.tsx` (`doesBookHaveImageDescriptions`) |
| 6.13 | Narration of a page already read, played again, keeps its highlighting as recorded. | unit `shared/narration.test.ts` › undoing what playing a sentence does… | tested | low | `shared/narration.ts` |

## 7. Playing a book through by itself (autoplay)

| # | Behavior | Test now | State | Cost | Source |
|---|---|---|---|---|---|
| 7.1 | A motion book in a landscape window plays each page's narration and turns the page by itself (`autoplay` default `motion`). | `motion.spec.ts` › …in a landscape window, a motion book's picture moves… then the page turns (TC 552) | tested | high | `bloom-player-core.tsx` (`playAudioAndAnimation`, `handlePageNarrationComplete`) |
| 7.2 | `autoplay=yes` turns pages after the narration of any book; `autoplay=no` never does. | `autoplay.spec.ts` › autoplay=yes turns the page of a book that is not a motion book once its narration ends; › autoplay=no leaves a motion book in a landscape window on its page after the narration ends | tested | medium | `bloom-player-core.tsx` |
| 7.3 | A page without narration stays for `defaultDuration` seconds before autoplay turns it. | `autoplay.spec.ts` › with defaultDuration=1 (and =3), autoplay shows each page without narration for that long before it turns it; unit `shared/pauseAfterNarration.test.ts` › a page without narration completes after its usual delay… | tested | low | `shared/narration.ts` |
| 7.4 | `pauseAfterNarration` waits that long after the last sentence before autoplay turns the page; Pause holds it. | unit `shared/pauseAfterNarration.test.ts` (all) | tested | low | `shared/narration.ts` |
| 7.5 | `autoplay-count` with `start-page` plays that many pages and stops. | `autoplay.spec.ts` › autoplay-count with start-page plays that many pages, stops on the last of them, and tells the host | tested | low | `bloom-player-core.tsx` |
| 7.6 | At the end of autoplay the player sends `playbackComplete` to the host. | `language-narration.spec.ts` (asserts the message after each play) | tested | medium | `externalContext.ts` |
| 7.7 | Control messages from the host (`pause`, `resume`, `play`, `reset`) pause, resume only what the host paused, play, and go back to the start page. | `host-messages.spec.ts` › pause stops the book, and resume plays it again; › resume leaves a book paused that the reader paused, and play plays it; › reset goes back to the start page (start-page=none, =2) | tested | medium | `bloom-player-controls.tsx` (`setExternalControlCallback`) |
| 7.8 | The control actions `navigate-to-next-page` and `navigate-to-previous-page` turn the page. | `host-messages.spec.ts` › navigate-to-next-page and navigate-to-previous-page turn the page | tested | low | `bloom-player-controls.tsx` (`handleControlMessage`) |
| 7.9 | With `reportSoundLog`, the player sends Bloom the log of every sound it played. † Only Bloom's video publishing uses it, and Bloom's own tests could check it. | none | none | low | `videoRecordingSupport.ts` |

## 8. Motion

| # | Behavior | Test now | State | Cost | Source |
|---|---|---|---|---|---|
| 8.1 | In a landscape window a motion page's picture pans and zooms from its start to its end while the narration plays. | `motion.spec.ts` (TC 552, landscape) | tested | medium | `shared/animation.ts` |
| 8.2 | In a portrait window the picture stays still and the page does not turn by itself. | `motion.spec.ts` (TC 552, portrait) | tested | medium | `shared/animation.ts`, `bloom-player-core.tsx` |
| 8.3 | Pause freezes the motion, and Play resumes it (BL-7507). | `play-pause.spec.ts` › Pause stops a motion page's narration, music and motion, and Play resumes each where it stopped | tested | medium | `shared/animation.ts` (`PauseAnimation`, `resumeAnimation`) |
| 8.4 | A motion book's cover shows correctly and moves on by itself (BL-7828, BL-14275). | `motion.spec.ts` › …a motion book's cover shows its title and picture, reads its narration, and moves on by itself; › …Next during a motion page's narration turns one page, and the next motion page shows its picture. The cover is checked as Bloom Reader 2 shows it, with its title; BL-7828 asks whether it should instead show only the picture, as Bloom Reader 1.3 did, and no decision on that is recorded | tested | medium | `shared/animation.ts`, `bloom-player-core.tsx` |
| 8.5 | Motion follows the narration's timing when a page has narration of several lengths (BL-9361). | `motion.spec.ts` › …each motion page's motion lasts as long as that page's narration | tested | low | `shared/animation.ts` |

## 9. Video and sign language

| # | Behavior | Test now | State | Cost | Source |
|---|---|---|---|---|---|
| 9.1 | Turning to a video page shows the video's first frame, paused, then it plays (TC 705). | `video-first-frame.spec.ts` (both video pages); unit `narration.test.ts` › showVideoFirstFrameWhenReady… (4 tests) | tested | high | `video.ts`, `shared/narration.ts` |
| 9.2 | A click on a video pauses it; the Play and Replay buttons on the video play it again from where it stopped or from the start. | `video-controls.spec.ts` › a click on a playing video pauses it; Play goes on from where it stopped, and Replay plays it from the start | tested | medium | `video.ts` (`handleVideoClick`, `handleReplayClick`) |
| 9.3 | Several videos on a page play one after another, and a video that fails briefly is retried before an error shows. | `video-sequence.spec.ts` › the videos of a page play one after the other; › a video whose play is interrupted once is tried again, and plays without an error; › a video whose play keeps failing shows an error after three tries, and the next video plays (a page served with a second video); unit `narration.test.ts` › playAllVideo… (5 tests) | tested | medium | `shared/narration.ts`, `video.ts` |
| 9.4 | On a sign-language page the video and the narration both play, in order, before autoplay moves on. | `sign-language-autoplay.spec.ts` › autoplay plays a page's video, then its narration, and turns the page only after both | tested | medium | `video.ts`, `shared/narration.ts`, `bloom-player-core.tsx` (`handlePageVideoComplete`) |
| 9.5 | An autoplay-blocked video plays after the reader taps (BL-16146). | `video-autoplay-blocked.spec.ts` › when the browser blocks every play, as iOS does, …; › when the browser blocks only a play with sound, as Chrome does, the videos play in order after the reader taps; unit `video.test.ts` › resumes autoplay-blocked sequence…, › autoplay-unblock priming… | tested | high | `video.ts` |
| 9.6 | A video in a game's feedback (shown when the answer is right or wrong) plays only when it is shown (BL-15833). | `games/feedback-video.spec.ts` (nightly) › a feedback video stays still until a right answer shows it, and then plays; › …until a wrong answer shows it… (Custom Game page served with feedback videos); unit `video.test.ts` › Video.pageHasVideo (4 tests, detection only) | tested | medium | `video.ts` |

Note: Playwright's Chromium lacks H.264 and AAC. A video test can check the player's handling
of play, pause and blocking; checking that the frames decode needs `channel: "chrome"`.

## 10. Background music

| # | Behavior | Test now | State | Cost | Source |
|---|---|---|---|---|---|
| 10.1 | Music starts on the page that sets it, goes on across the following pages, and stops at a page set to no music, whichever way the reader reaches the page (BL-7493, BL-7529, BL-7703). | `background-music.spec.ts` › turning forward, the music starts on the page that sets it, goes on across the next page, and stops at a page set to no music; › turning backward, the music plays on the pages that have it and stops before the page that sets it; › a page that goes on with the music plays it when the book opens there (the book turning the page by itself: row 10.3's test) | tested | medium | `music.ts` (`processAllMusicForBook`, `HandlePageVisible`) |
| 10.2 | Pause stops the music, and Play resumes it (BL-9967, BL-10006). | `background-music.spec.ts` › on a page with music and no narration, Pause stops the music and Play resumes it, also after a page turn while paused; `play-pause.spec.ts` › Pause stops a motion page's narration, music and motion, and Play resumes each where it stopped | tested | medium | `music.ts`, `bloom-player-core.tsx` |
| 10.3 | Music plays alongside narration without cutting off the end of a page's last recording (BL-17319). | `background-music.spec.ts` › music plays alongside a page's narration, which plays to its end before the book turns the page | tested | medium | `music.ts`, `shared/narration.ts` |

`motion-talking-book` carries the music: its page index 5 starts it, the inside back cover goes
on with it, and the outside back cover is set to no music (`data-backgroundaudio="none"`).

## 11. Page size, rotation and fitting the window

| # | Behavior | Test now | State | Cost | Source |
|---|---|---|---|---|---|
| 11.1 | The page is scaled to fill the window above the control bar, without scrolling, and is scaled again when the window is resized (BL-7454, BL-7705). | `page-fitting.spec.ts` › the page fills the window between the app bar and the page slider without scrolling, and is scaled again when the window is resized (three window sizes, limited by height and by width) | tested | high | `bloom-player-controls.tsx` (`scalePageToWindow`) |
| 11.2 | A book that may rotate (`data-bfcanrotate`) shows its landscape page size in a landscape window and its portrait size in a portrait window (BL-7536). | `motion.spec.ts` (asserts the `Device16x9Landscape` and `Device16x9Portrait` classes); unit `pageSizing.test.ts` › gives a rotatable book the device class… | tested | medium | `pageSizing.ts` |
| 11.3 | A book that may not rotate keeps its page size in either window; `useOriginalPageSize` keeps it in any case. | unit `pageSizing.test.ts` › ignores the requested orientation…, › keeps the original page size… | tested | medium | `pageSizing.ts` |
| 11.4 | The page is centred vertically unless `centerVertically=false`. † A declared layout choice. | none | none | low | `bloom-player-controls.tsx` |
| 11.5 | `roundPageWidthToNearestK` and `roundMarginToNearestK` round the page's width and margins, for Reading App Builder (BL-11497). | `page-fitting.spec.ts` › roundPageWidthToNearestK and roundMarginToNearestK › without them…, › roundPageWidthToNearestK makes the page's width a multiple of K…, › roundMarginToNearestK puts the page's left edge on a multiple of K; unit `utilities/math.test.ts` › roundToNearestK | tested | low | `bloom-player-controls.tsx`, `utilities/mathUtils.ts` |
| 11.6 | Canvas elements (comic bubbles, games) keep their places when the page is scaled (BL-15140, BL-7929). | `page-fitting.spec.ts` › canvas elements keep their places on the page when it is scaled › in an A5 book… (a canvas element is added to an A5 book as it is served, since no test book is an A5 book with canvas elements), › in a game… | tested | medium | `bloom-player-core.tsx`, `bloom-player-content.less` |

## 12. Quizzes and activities

| # | Behavior | Test now | State | Cost | Source |
|---|---|---|---|---|---|
| 12.1 | A comprehension quiz marks a right answer right and a wrong one wrong, with their sounds. | `activities.spec.ts` › clicking the correct quiz answer…, › clicking a wrong quiz answer…; `quiz-answer-click.spec.ts` (TC 747); `e2e/games` › Comprehension Quiz | tested | high | `activities/domActivities/SimpleCheckboxQuiz.ts` |
| 12.2 | A quiz shown a second time plays an answer's sound once per click (BL-17217, BL-17299). | `activities.spec.ts` › a checkbox quiz shown again plays an answer's sound once per click; unit `SimpleCheckboxQuiz.test.ts` | tested | medium | `activities/domActivities/SimpleCheckboxQuiz.ts`, `activities/ActivityContext.ts` |
| 12.3 | A quiz on the page shown when the startup window ends answers clicks (BL-17177). | `activities.spec.ts` › a quiz turned to during the player's startup window…, › a start-page quiz turned away from… | tested | medium | `activities/activityManager.ts`, `bloom-player-core.tsx` |
| 12.4 | An old book's `questions.json` becomes quiz pages. | `quiz-pages.spec.ts` › an old book's questions.json › becomes a quiz page for each question…, › makes quiz pages that mark a wrong answer wrong…, › that Bloom wrote only for Bloom Reader 1 makes no pages; unit `bloom-player-core.test.tsx` › generates quiz pages from a legacy questions.json; unit `old-questions.test.ts` | tested | medium | `activities/legacyQuizHandling/` |
| 12.5 | A quiz page, revisited, shows the answers that the reader chose, from data the host stored (`storePageData`, `restorePageData`). | `quiz-pages.spec.ts` › a quiz page shown again › shows the answers that the reader chose before, › in a new session shows the answers that the host stored and gave back, › in a new session that the host gives nothing… (the host gives the data back with `postMessage`; Bloom Reader's `window.BloomPlayer.receiveMessage` is missing, BL-17635) | tested | medium | `page-api.ts`, `transientPageData.ts`, `externalContext.ts` |
| 12.6 | An activity script from the book's folder loads and runs, also when it loads after the book is built. | `activities.spec.ts` › an activity script from the book's folder loads and runs, › an activity script that loads after the book is built still works | tested | medium | `activities/activityManager.ts`, `activities/loadDynamically.js` |
| 12.7 | A widget page shows its widget from the book's folder, running, and answers clicks without turning the page (TC 539). | `widgets.spec.ts` (first two tests) | tested | medium | `activities/iframeActivity.ts` |
| 12.8 | An activity or widget page that asks for no navigation hides the Next and Previous buttons, and a widget can turn the page by message. | `widgets.spec.ts` › a widget page that asks for no navigation hides…, › an activity page that asks for no navigation hides the page-turn buttons, and its own buttons turn the page by message, › a widget turns the player's page by a message from its iframe | tested | medium | `activities/activityManager.ts`, `bloom-player-core.tsx` |
| 12.9 | `skipActivities` leaves activity pages out of the book. | unit `bloom-player-core.test.tsx` › omits activity pages when skipActivities is set | tested | low | `bloom-player-core.tsx` |
| 12.10 | A Simple Choice activity (choose the word or the picture) marks choices right and wrong. | `e2e/games` › Choose Word from Image, › Choose Image from Word (nightly) | tested | medium | `activities/domActivities/SimpleDomChoice.ts` |

## 13. Bloom 6.6 games (drag activities)

These run nightly from `e2e/games/bloom-6.6-games.spec.ts` on `Bloom 6.6 Games`.

| # | Behavior | Test now | State | Cost | Source |
|---|---|---|---|---|---|
| 13.1 | In each drag game (Drag Images to Targets, to Shadows, to Words, Match Word with Image, Drag Sound(s) to Word(s), Custom), the right answer is marked right, a wrong one wrong, Try Again starts over, and Show Answer puts each item on its target. | `e2e/games` › each game's three tests | tested | high | `shared/dragActivityRuntime.ts`, `activities/dragActivities/DragToDestination.ts` |
| 13.2 | An item let go away from every target goes back; an item dropped on a full target sends the other back. | `e2e/games` › Drag Images to Targets (two tests) | tested | medium | `shared/dragActivityRuntime.ts` |
| 13.3 | Each shadow target shows its picture's shadow, and targets show their boxes (BL-14709, BL-14710). | `e2e/games` › Drag Images to Shadows › each target shows the shadow of its picture; › Match Word with Image, Drag Images to Words, Drag Sound(s) to Word(s) › each target shows as an empty box | tested | medium | `shared/dragActivityRuntime.ts` |
| 13.4 | Clicking a sound item plays its sound. | `e2e/games` › Drag Sound(s) to Word(s) › clicking a sound item plays its sound | tested | medium | `shared/dragActivityRuntime.ts` |
| 13.5 | Order Words marks words in order right, out of order wrong, and Show Answer orders them. | `e2e/games` › Order Words (three tests) | tested | medium | `shared/dragActivityRuntime.ts` |
| 13.6 | After a right or wrong answer, its sound plays and then the follow-up media, unless the reader left that state. | unit `shared/dragActivityRuntime.test.ts` › …media sequencing (3 tests) | tested | low | `shared/dragActivityRuntime.ts` |
| 13.7 | A draggable video plays when dragged or tapped, not as soon as the page shows (BL-14661, BL-15833). | `e2e/games/draggable-video.spec.ts` (two tests; the page is served with a draggable video, since no test book has one) | tested | medium | `shared/dragActivityRuntime.ts`, `video.ts` |
| 13.8 | Games made in Bloom 5.4 to 6.5 (the older drag-and-drop format) still play (`drag and drop games`, `Bloom5.4-activities`). | `e2e/games/older-games.spec.ts` › Drag Letters to Targets, Drag Images to Targets, Order Words (Bloom 6.2 format, from `drag and drop games`); `Bloom5.4-activities` has no drag games, and `activities.spec.ts` plays its choice pages and quiz | tested | medium | `shared/dragActivityRuntime.ts` |
| 13.9 | A game's header shows above the game as in Bloom (BL-14753). † Mostly the book's CSS; a look, not logic. | none | none | low | book CSS |

## 14. The host page

| # | Behavior | Test now | State | Cost | Source |
|---|---|---|---|---|---|
| 14.1 | The player works inside an iframe and reports the book's properties (`reportBookProperties`) to the host. | `iframe-host.spec.ts` › works inside a host iframe and posts messages to the host; unit `bloom-player-core.test.tsx` › reports book properties…, › reports canRotate… | tested | high | `externalContext.ts`, `bloom-player-core.tsx` |
| 14.2 | Inside Bloom Reader or an Android app (a `ParentProxy` object) and inside an iOS app (`webkit.messageHandlers`), messages go to the native host instead of `postMessage`. | `host-messages.spec.ts` › inside an android app, the player's messages go to the app and are not posted; › inside an ios app, …; › inside an iOS app with no receiveMessage handler, the player posts its messages (BL-10216). Both stubbed, in Chromium and in WebKit (see "Running in WebKit") | tested | high | `externalContext.ts` (`sendMessageToHost`) |
| 14.3 | A message from the host page (posted, or handed in by a native host) reaches the player whether it arrives as an object or as JSON text. | Posted JSON text: every test in `host-messages.spec.ts` › control messages from the host. Handed in by a native host: › a native host's window.BloomPlayer.receiveMessage reaches the player, marked to fail, because the built bundle no longer defines `window.BloomPlayer`, which Bloom Reader calls ([BL-17635](https://issues.bloomlibrary.org/youtrack/issue/BL-17635)). A message posted as an object, not JSON text, is ignored (`receiveMessage` only parses JSON); no host sends one, so nothing tests it | partly | medium | `externalContext.ts` (`receiveMessage`) |
| 14.4 | Errors that the player catches are sent to the host as `logError`. † Diagnostic only. | none | none | low | `externalContext.ts` |

## 15. Analytics

| # | Behavior | Test now | State | Cost | Source |
|---|---|---|---|---|---|
| 15.1 | Opening a book reports "BookOrShelf opened" once, with the book's properties, to the host (`independent=false`) or to Segment (`independent`, the default). | `analytics.spec.ts` › reports BookOrShelf opened…, › queues BookOrShelf opened…; unit `analytics.test.tsx`, `analyticsChannels.test.ts` | tested | medium | `bloomPlayerAnalytics.tsx`, `externalContext.ts` |
| 15.2 | "Pages Read" counts audio, video and other pages as they are shown, and is sent once when the last numbered page is read (BL-15851), or flushed when the page unloads part-way (BL-8804). | `analytics.spec.ts` › updates the Pages Read progress report…, › tracks Pages Read the moment…, › flushes a partial-read Pages Read report…; unit `bookInteraction.test.ts`, `analytics.test.tsx` | tested | medium | `bookInteraction.ts`, `bloomPlayerAnalytics.tsx` |
| 15.3 | `readDuration` goes only to the `bloomlibrary` host. | `analytics.spec.ts` › strips readDuration…; unit `analyticsChannels.test.ts` | tested | low | `externalContext.ts` |
| 15.4 | A comprehension score is reported once every quiz page is answered, and not before (BL-7885, BL-7932). | `analytics.spec.ts` › reports a comprehension score once every quiz page has been answered | tested | medium | `page-api.ts`, `bloomPlayerAnalytics.tsx` |
| 15.5 | Reports carry the book's distribution source from its `.distribution` file (BL-8898). | unit `analytics.test.tsx` › includes distributionSource… | tested | low | `bloom-player-core.tsx`, `bookInfo.ts` |
| 15.6 | Audio and video durations are counted, ignoring near-zero video durations, and audio on front or back matter adds time without a report (BL-7334). | unit `analytics.test.tsx` › media durations… (4 tests) | tested | low | `bloomPlayerAnalytics.tsx`, `bookInteraction.ts` |
| 15.7 | Reading time is kept when the reader leaves the window and comes back. | `analytics.spec.ts` › keeps the reading time from before the reader left the window, and leaves out the time away (dispatches the window's blur and focus events) | tested | low | `bloom-player-core.tsx` (`handleWindowBlur`, `handleWindowFocus`) |

## 16. Browsers

| # | Behavior | Test now | State | Cost | Source |
|---|---|---|---|---|---|
| 16.1 | The built bundle parses in Chrome 54 and uses no browser API missing from Chrome 54 or iOS 12.2. | `bundle-browser-support.spec.ts` (both tests) | tested | high | `vite.config.ts`, `package.json` `browserslist` |
| 16.2 | Every test book shows a page and turns pages in a real Chrome 54. | `pnpm test:old-chromium` (`scripts/old-chromium-smoke.mjs`), in preflight and in the nightly workflow (its job "old_chromium", on Windows, since the Linux build of Chrome 54 cannot start on ubuntu-latest for want of `libgconf-2.so.4`; its output is the old-chromium-log artifact, and the nightly report has a line for it) | tested | high | all |
| 16.3 | On an iPhone or iPad the page has the right width (BL-9296, BL-7448). | `page-fitting.spec.ts` › on an iPhone › the page fits the window of an iPhone, held upright and turned on its side; › on an iPad › the same (devices "iPhone 13" and "iPad (gen 7)", in Chromium and WebKit). Playwright's WebKit reports `navigator.platform` as "Win32" or "Linux", so each test sets the device's platform, which sends `getWindowSize` down its iOS path (taking the player out of the document while it measures); the tests check that the page then fits the window, held upright and on its side, and that the player is back in the document. Playwright's WebKit does not have iOS's width bug itself, so whether that path still works around it on a real iPhone needs a device | partly | medium | `bloom-player-controls.tsx` (`getWindowSize`) |

## Running in WebKit

Reading App Builder's iOS apps run the player in WKWebView, and Bloom Library's readers use
Safari. So the behaviors that depend most on the browser engine run in WebKit as well as in
Chromium: `playwright.config.ts` has a "webkit" project (`devices["Desktop Safari"]`) that runs
the tests tagged `@webkit`, and `playwright.games.config.ts` has one that runs the drag games.
`pnpm test:e2e` and `pnpm test:e2e:games` run both browsers; `--project=chromium` runs one.
The nightly and release workflows install WebKit. Playwright's WebKit is close to Safari but is
not WKWebView, and it runs on Windows or Linux, not on Apple's systems.

What runs in WebKit:

- **Sound that the browser blocks** (6.2, 9.5): `audio.spec.ts` › narration is blocked before
  interaction…, and both tests of `video-autoplay-blocked.spec.ts`.
- **Video playback** (9.2, 9.3): `video-controls.spec.ts` and the three tests of
  `video-sequence.spec.ts`. `video-controls.spec.ts` skips itself in WebKit on Linux, so it runs
  in WebKit on a Windows machine but not in the nightly: on the nightly's Linux runner, WebKit went on
  advancing a paused video's `currentTime` (from 0.39 to 0.52 in half a second, on all three tries).
- **Fitting the page to the window** (11.1, 16.3): `page-fitting.spec.ts` › the page fills the
  window…, and the iPhone and iPad tests (which set their own device).
- **Scroll bars, and quizzes** (2.9, 2.10, 12.1): `scroll-without-swipe.spec.ts`, the mouse test
  of `quiz-answer-click.spec.ts`, and `activities.spec.ts` › clicking the correct quiz answer…,
  › clicking a wrong quiz answer…. The touch tests of the tapping kind run too.
- **Drag games** (13.1, 13.2): `games/bloom-6.6-games.spec.ts` and `games/older-games.spec.ts`.
- **Messages to a native host** (14.2): the tests of `host-messages.spec.ts` › messages to a
  native host, with `webkit.messageHandlers` stubbed as in Chromium.
- **Full screen** (4.7): `control-bar.spec.ts` › the full-screen button (both tests).

What does not, and why:

- **Swipes and moving fingers on a touch screen** (2.3, and the touch tests of 2.10): they are
  tagged, but skip themselves in WebKit (`skipFingerDragInWebKit` in `playerPage.ts`).
  Playwright's touchscreen can only tap, the DevTools Protocol touch events that the tests send
  are Chromium's, and WebKit does not let a page construct a `Touch`.
- **Video first frame** (9.1): `video-first-frame.spec.ts` skips itself in WebKit. In
  Playwright's WebKit on Windows, a video that has not played yet reports the `currentTime` of
  the video that played last (seen on a plain page without the player), so the times that the
  test reads mean nothing there.
- **Opus narration** (6.x, `audio.spec.ts` › narration marked as Opus…): Playwright's WebKit on
  Windows plays no Opus (`canPlayType` answers ""), so it is not tagged.
- **Videos in games** (9.6, 13.7): `games/feedback-video.spec.ts` and
  `games/draggable-video.spec.ts` run in Chromium only. In a trial in WebKit on Windows, all four
  of their tests failed (a draggable video was not paused when its page showed, and a feedback
  video had no "play" event); that has not been looked into.

In Playwright's WebKit on Windows the load event of some books (Bloom 6.6 Games,
test-widget-message-activity) never fires, so `PlayerPage.openBook` waits only for
"domcontentloaded" in WebKit and then for the page itself.

Motion (CSS animation), languages, links and analytics depend little on the engine and do not
run twice.

## Where this list came from

It was made from `src/` at master 42a9212c28, the URL parameters that
`InitBloomPlayerControls` reads, the messages in `externalContext.ts` and
`bloom-player-controls.tsx`, the books in `public/testBooks`, every e2e and unit test, and the
fixed Bloom Player bugs in YouTrack (bugs whose summary names the player, resolved), which
show what has broken before.
