# Phase 10 · Image folder navigation

## Goal

Keep folders with many images easy to browse without losing access to project navigation.

## Implementation

The contents pane scrolls independently. Documents appear first. Images are grouped and collapsed in mixed folders, and shown as a responsive grid in image-only folders. The filter reveals matches. Thumbnails load near the visible area and release their image URLs when scrolled away.

## Verification

- The 77-image folder opened with 12 thumbnails loaded in the initial viewport. The search field stayed fixed when scrolling to the end.
- A narrow sidebar showed two columns and the drawer showed three. Filtering, list and grid controls, opening an image and returning to the parent passed.
- A mixed test directory kept images collapsed until a filename matched the filter.

## Pending

No persistent thumbnail cache. Revisiting an image may read it again.
