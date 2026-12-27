# iNoteBook

iNoteBook opens a local workspace for projects, sources, and Markdown notes. Workspace → Open NotebookLM opens the online service in a separate window with its own session.

## Projects

The home page lists projects by recent activity with note and source counts. Create a project or open a card. Use **All projects** to return. Within a project, **Notes** and **Sources** share one search field. **More** contains theme, reading width, export, tags and version history. Import history covers all projects.

## Laptop layout

Drag the sidebar edge to resize it. Double-click it to return to automatic sizing. Keyboard users can focus the separator, use the arrow keys, and press Enter to reset. At 960 CSS pixels or less, the navigation button opens a drawer. Narrow workspaces move the preview format to **More** and stack split panes when needed. On exit the app saves its window position, size and maximized state for the next launch.

## Capture and preview

- Choose **New note** and paste into the editor. Rich selections convert to editable Markdown, including headings, lists, tables, fenced code and KaTeX with embedded TeX. Use Ctrl+Shift+V for plain text. Save with Ctrl+S.
- Ctrl+Enter switches between editing and preview. Choose enhanced Markdown for math and Mermaid, GitHub Markdown for tables and tasks, or CommonMark. Split shows the Markdown source and preview together.
- **Sources → Add Sources** imports UTF-8 .html and .htm files as snapshots in SQLite. Use **View source** to inspect markup. A pasted document beginning with an HTML doctype or html tag opens as HTML on Preview. Choose **HTML preview** manually for a fragment or a single fenced html block. Export as HTML from this view to keep the page source.
- HTML opens in a sandboxed Chromium frame. Enable **Run scripts** only for trusted interactive lessons. Use self-contained pages with embedded styles, scripts and images. Remote dependencies and sidecar folders are unavailable in preview.

## Project Structure

- `src/main/`: Electron main process, app menu, IPC handlers, file dialogs, source importing, and local PDF serving.
- `src/renderer/`: React offline workspace UI.
- `src/storage/`: SQLite persistence for projects, sources, notes, versions, and import history.
- `src/types/`: shared TypeScript types.
- `toDoList/`: phase plans and acceptance records.
- `tutorial/`: user and developer notes.

## Package Manager

This repo uses `pnpm`. Do not mix `npm install` with the existing `pnpm-lock.yaml`.

```powershell
pnpm install
pnpm run dev
```

If dependencies become inconsistent, clean and reinstall with pnpm:

```powershell
Remove-Item -Recurse -Force .\node_modules
pnpm install
```

## Build

```powershell
pnpm run build:win
```

Build output is written to `release/`. Run `pnpm run build:renderer` followed by `node scripts/check-layout.cjs` to check the responsive workspace in an isolated Electron profile.

## Offline Workspace Model

- A project is the main workspace unit.
- Sources are imported reference files such as PDF, TXT, MD, and HTML.
- User-created notes are Markdown-only.
- Notes may link back to sources.
- PDF sources are displayed as PDF documents; extracted text is used as a search and note-generation layer.

## Local Data

Offline data is stored in SQLite at the Electron user data path as `inotebook.sqlite`.

Imported sources currently reference original files by path. Deleting a source from the app does not delete the original file unless the user explicitly confirms original-file deletion.

## App Icon

The app icon is stored in `assets/icon.ico` and `assets/icon.png`.

To regenerate it:

```powershell
pnpm run generate:icon
```
