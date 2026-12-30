// The root of the bundle: it sets the window.BloomPlayer global that native hosts call, and
// starts the player.
import { InitBloomPlayerControls } from "./bloom-player-controls";
import { receiveMessage } from "./externalContext";

// Native hosts that can't post a message to the page call window.BloomPlayer.receiveMessage(json):
// Bloom Reader does in ReaderActivity.postMessageToPlayer. The bundle is a plain script, so a
// global is the only thing such a host can reach.
(window as any).BloomPlayer = { receiveMessage };

// When the module is loaded we call this to kick everything off.
InitBloomPlayerControls();
