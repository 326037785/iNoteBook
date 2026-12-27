# Phase 7 · Laptop layout

## Goal

Keep notes usable on laptop displays and in side-by-side windows.

## Implementation

The main window restores normal bounds within the current display work area. The sidebar supports pointer and keyboard resizing, automatic sizing and drawer navigation. Workspace container queries place the format selector and split panes according to available space.

## Verification

- TypeScript and Windows packaging passed.
- The isolated Electron check passed at 1920 × 1080, 1536 × 864, 1366 × 768, 1280 × 720, 1024 × 640, 768 × 600 and 626 × 418 CSS pixels. It checks toolbar overflow, preview and split dimensions, drawer access, pointer release, keyboard resizing and settings restoration.
- The packaged app switched between narrow and wide windows while retaining the selected preview format. Focus mode and Escape passed.

## Pending

Check display changes with multiple physical monitors at different DPI scales.
