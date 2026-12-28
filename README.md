# iNoteBook

iNoteBook opens a local workspace for projects, sources, and Markdown notes. Workspace → Open NotebookLM opens the online service in a separate window with its own session.

## Projects

**New project** creates a named subfolder in a parent directory you choose. **Open Folder** links an existing directory. Both use ordinary files. **Remove** forgets the shortcut and leaves the directory intact.

- Expand folders in place. File icons distinguish Markdown, text, HTML, PDF and images. Hover for the full path. Search filters expanded branches. Select the project title to create a note at the root, or expand a folder to create one there. Dot-prefixed entries, linked paths, node_modules and __pycache__ are skipped.
- Open files and drafts stay in separate tabs until closed or you leave the project. Ctrl+Tab and Ctrl+Shift+Tab cycle through tabs. Ctrl+W or a middle click closes one. Closing the active tab returns to the most recently used one. A dot marks unsaved changes. Hover over a tab for the full path.
- Ctrl+P finds files by path, including collapsed folders. Ctrl+Shift+F searches saved Markdown and TXT files. Ctrl+F searches the active text, including edits. Ctrl+O lists Markdown headings. Results show up to 100 matches. Alt+Left and Alt+Right revisit open tabs.
- Right-click a file or tab to **Copy absolute path** or open a reference beside the active document. **More → Compare with** selects another open tab. Drag the divider to resize, double-click to reset, or use **Swap** to edit the reference. Closing the reference pane keeps the tab open.
- Choose **Rename…** from a note's context menu to change its SQLite title. In folder projects, right-click a file or saved tab to rename it on disk. The extension stays the same. Existing links in other documents are unchanged.
- In the file tree, Ctrl+click toggles individual files and Shift+click selects a visible range. Ctrl+Shift+click adds a range. Ctrl+A selects visible files while the tree has focus; collapsed and filtered-out files are excluded. Escape clears the selection.
- Press Delete, use the selection's delete button, or right-click selected files to move them to the system Recycle Bin after one confirmation. **More → Delete file…** and a tab's context menu target that file alone. Cancel keeps files and edits. Only successfully deleted files have their tabs and reference panes closed; folders are not deleted.
- Use **Undo deletion**, or Ctrl+Z with focus in the navigation pane, to restore the latest deleted batch for this project. The app retains the latest 20 deletion batches across projects during the current run. Restoration never replaces existing files; resolve a name conflict and retry. Undo restores saved file contents, not discarded tab edits. After quitting, use the system Recycle Bin to restore files.
- **New note** (Ctrl+N) starts a Markdown draft in the current directory. Enter a filename or let the first heading or line supply it. Press Ctrl+S to write the file. Folder notes use explicit saves.
- Edit UTF-8 Markdown and TXT in place. Ctrl+Z in the editor undoes text edits, including clearing the note; it does not restore deleted files. Preview PDF, HTML and common images. Markdown supports relative PNG, JPEG, WebP and GIF images within the project.
- PDF previews load ranges on demand. Select embedded text or use **Find on page** with Enter and Shift+Enter for the next and previous match. Ctrl+F focuses the search box in the active PDF. Pages without a text layer require OCR for text search. Background folder PDFs release their viewer and retain the page and zoom until the tab closes.
- The listing refreshes on focus. **More → Reload from disk** reads the current file again. If the file changed outside the app, **Save a copy** prepares a separate Markdown draft. Press Ctrl+S to save it.

Existing **SQLite** cards retain Notes, Sources, search, versions and automatic saves. Use **All projects** to return from either workspace.

## Laptop layout

Drag the sidebar edge to resize it. Double-click it to return to automatic sizing. Keyboard users can focus the separator, use the arrow keys, and press Enter to reset. At 960 CSS pixels or less, the navigation button opens a drawer. Choose the preview format under **More**. Narrow workspaces stack split panes when needed. On exit the app saves its window position, size and maximized state for the next launch.

## Capture and preview

- Choose **New note** and paste into the editor. Rich selections convert to editable Markdown, including headings, lists, tables, fenced code and KaTeX with embedded TeX. Use Ctrl+Shift+V for plain text. Save with Ctrl+S.
- In a folder note, paste a screenshot or drop images into the editor. PNG, JPEG, WebP and GIF files are written immediately to the sibling `assets/` directory, even if you discard the draft. Ctrl+S saves the relative links. **More → Add source** appends a source link. Right-click a remote image in the Markdown preview to save a local copy when the site permits downloads and the URL occurs once in the source.
- To save a pasted HTML document as a separate file, select **Use .html** or enter a filename ending in .html and press Ctrl+S. Existing HTML files open read-only.
- Ctrl+Enter switches between editing and preview. Choose enhanced Markdown for math and Mermaid, GitHub Markdown for tables and tasks, or CommonMark. Split shows the Markdown source and preview together.
- In SQLite projects, **Sources → Add Sources** imports UTF-8 .html and .htm files as snapshots in SQLite. Use **View source** to inspect markup. A pasted document beginning with an HTML doctype or html tag opens as HTML on Preview. Choose **HTML preview** manually for a fragment or a single fenced html block. In SQLite projects, export as HTML from this view to keep the page source.
- All Markdown previews render sanitized inline HTML, including named anchors, bold text, line breaks and aligned images. Enhanced and GitHub modes expand emoji shortcodes. GitHub blob image links use a matching local repository directory first, then the raw image URL. Remote-only images need a working connection.
- HTML opens in a sandboxed Chromium frame. Enable **Run scripts** only for trusted interactive lessons. Use self-contained pages with embedded styles, scripts and images. Remote dependencies and sidecar folders are unavailable in preview.

## Project Structure

- `src/main/`: Electron main process, app menu, IPC handlers, file dialogs, source importing, and local PDF serving.
- `src/renderer/`: React offline workspace UI.
- `src/storage/`: Folder access, project shortcuts and SQLite persistence.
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

The Windows build produces only the portable executable in `release/`. Run `pnpm run build:renderer` followed by `node scripts/check-layout.cjs` to check the responsive workspace in an isolated Electron profile.

Run `node --test scripts/check-folders.cjs` for filesystem checks with a temporary directory.
Run `node scripts/check-file-actions.cjs` after building the renderer to check multi-selection, batch deletion, and editor and file undo in an isolated Electron profile.

## SQLite Workspace Model

- A project is the main workspace unit.
- Sources are imported reference files such as PDF, TXT, MD, and HTML.
- User-created notes are Markdown-only.
- Notes may link back to sources.
- PDF sources are displayed as PDF documents; extracted text is used as a search and note-generation layer.

## Local Data

The Electron user data directory holds `folders.json`, a list of absolute folder paths, and `inotebook.sqlite` for SQLite projects. Folder contents stay in place. Opening a folder creates no metadata inside it.

Imported sources currently reference original files by path. Deleting a source from the app does not delete the original file unless the user explicitly confirms moving the original to the system trash.

## App Icon

The app icon is stored in `assets/icon.ico` and `assets/icon.png`.

To regenerate it:

```powershell
pnpm run generate:icon
```
