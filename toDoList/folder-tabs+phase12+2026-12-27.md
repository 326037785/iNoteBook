# Phase 12 · Folder file tabs

## Goal

Keep an editing session intact while consulting other project files.

## Implementation

Open files share one scrollable tab strip. Paths identify files and drafts have independent IDs. Tabs retain their editor, preview, unsaved state and file revision. Closing the active tab returns to the most recently selected tab. Confirmation covers unsaved background tabs when leaving the workspace. Hover shows the full path and duplicate names display the containing directory.

## Verification

TypeScript and Windows packaging passed. Layout checks cover reopening a tab, selection, scroll position and saving only the active file. The packaged app also passed checks for split preview scrolling, long filenames, duplicate basenames, keyboard switching, cancelling a dirty close, two separate drafts and 626 CSS pixel width.

## Pending

Tabs are scoped to the open folder session. Closing a tab releases its viewer. No session restoration across application launches.
