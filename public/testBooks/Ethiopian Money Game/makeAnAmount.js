// Make an amount: the player drags notes from the pocket onto the table until they add up to the
// amount that the page asks for, then presses Check.
//
// Bloom does the dragging: each note is a piece (data-draggable-id), and the table is a target that
// holds any number of pieces (data-target-holds) and accepts every kind of note
// (data-target-accepts). A note dragged off the table goes back to the pocket. No mark can judge a
// sum, so this script only adds up the notes on the table. Each note says what it is worth in
// data-game-value; the amount to make is the task's value "target".

export function declareWhatGameNeeds() {
    return {
        expectTaskValues: { target: "number" },
        canPlayWithCheckButton: true,
        canPlayWithoutCheckButton: false,
    };
}

export function startGame(page, host, task) {
    const table = page.querySelector('[data-game-role="table"]');
    if (!table) {
        throw new Error(
            'This page needs a target marked data-game-role="table".',
        );
    }
    const notesOnTable = () => host.findPiecesOn(table);
    const total = () =>
        notesOnTable().reduce(
            (sum, note) => sum + Number(note.getAttribute("data-game-value")),
            0,
        );
    // Check means something only once a note is on the table.
    const enableCheckWhenTableHasNotes = () =>
        host.enableCheckButton(notesOnTable().length > 0);
    enableCheckWhenTableHasNotes();
    return {
        pieceWasDropped: () => {
            enableCheckWhenTableHasNotes();
        },
        isPlayersAnswerRight: () => total() === task.target,
        // Check shows nothing of its own, so there is nothing to take away. Giving this function
        // is what lets Try Again keep the notes on the table (the page's tryAgainKeepsPlayersWork).
        removeWhatCheckShowed: () => {},
    };
}
