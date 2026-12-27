# Phase 8 · Folder projects

## Goal

Use ordinary folders for new projects and existing collections. Keep SQLite projects accessible without moving their notes.

## Implementation

New project creates a directory in a chosen parent. Open Folder registers an existing directory. The application keeps a JSON path list in user data. The workspace lists one directory at a time and reads documents on demand. Markdown and text support explicit saves, conflict detection and relative Markdown images. PDF, HTML and images open read-only. Removing a shortcut preserves all files.

## Verification

- TypeScript, Windows build, isolated layout checks and filesystem tests passed.
- The packaged app opened a nested 326-page PDF from a Chinese path. Directory entries and timestamps were unchanged.
- Temporary projects covered multiple notes, duplicate names, external edits, saving a copy, relative images, HTML, reopening and removal. Cancelling window close preserved the unsaved draft.
- The SQLite workspace remained accessible in an isolated profile.

## Pending

Folder filtering covers the current directory. Refresh updates the file list. Open documents use explicit reload and compare the disk version on save.
