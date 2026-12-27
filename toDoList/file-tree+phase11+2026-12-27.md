# Phase 11 · Folder navigation

## Goal

Keep directory context visible when browsing large collections of documents and images.

## Implementation

Each expanded branch loads its own directory entries. A compact file tree uses disclosure arrows, indentation guides and icons for Markdown, images, PDF, HTML and plain text. The first four directory levels stay visible while scrolling within a branch. Filtering retains ancestors of matching names. New notes use the selected directory. Selecting the project title targets the root.

## Verification

- TypeScript passed.
- In a folder with 77 images the tree used file icons and did not load thumbnails. The two parent folders stayed at the top during scrolling.
- Filtering, image opening, collapse, switching back to Markdown, narrow navigation and saving a nested note passed.

## Pending

Filtering covers expanded branches. Full-project indexing is outside the navigation view.
