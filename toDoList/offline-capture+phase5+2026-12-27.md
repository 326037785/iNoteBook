# Phase 5 · Local capture and preview

## Goal

Capture reusable answers as editable Markdown and keep self-contained HTML lessons and blog snapshots in project sources.

## Implementation

- Local startup with relative renderer assets and a separate NotebookLM window.
- Rich clipboard conversion, enhanced Markdown, GitHub Markdown and CommonMark previews.
- HTML and HTM import, source inspection, sandboxed preview and optional inline scripts.

## Verification

- TypeScript, main-process syntax and Windows packaging passed.
- An isolated Electron profile exercised clipboard fixtures, SQLite save and reopen, tables, math, Mermaid, format switching, HTML document detection and both HTML extensions.
- The test page could run scripts only after opt-in. It had no notebook bridge or parent DOM access. Opening another source reset the switch.
- The packaged Windows app opened a temporary project database and rendered a Markdown heading.

## Pending

Check real selections from ChatGPT and Gemini and representative single-file archives. External resources and sibling asset folders are outside the snapshot format.
