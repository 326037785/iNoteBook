# Phase 6 · Project home

## Goal

Manage projects outside the editor and keep the main reading area clear.

## Implementation

Project cards show counts and the most recent update across the project, notes and sources. Project workspaces have separate component state, a shared search field, Notes and Sources tabs, a single-row toolbar and expandable secondary actions. The SQLite schema is unchanged.

## Verification

- TypeScript and renderer build passed.
- An isolated Electron profile exercised project creation, search, rename, switching, note save and reopen, preview, focus and secondary controls.
- At 1100 × 700 window size, the 638 CSS pixel content height included a 48 pixel toolbar and 564 pixel preview with no horizontal overflow.

## Pending

Check navigation with a large personal collection and long project titles.
