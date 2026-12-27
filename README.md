# iNoteBook

iNoteBook is an Electron desktop wrapper for NotebookLM with a local offline workspace.

When NotebookLM is reachable, the app can open the online NotebookLM page. When it is not reachable, it opens the local workspace for projects, sources, and Markdown notes.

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

Build output is written to `release/`.

## Offline Workspace Model

- A project is the main workspace unit.
- Sources are imported reference files such as PDF, TXT, and MD.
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
