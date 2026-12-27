# offline-project-workspace phase4 2026-05-01

## Theme

Redesign the offline module from a file-type workspace into a NotebookLM-like project workspace.

The offline module is used when internet is unavailable. Its core purpose is:

- scan and read local source files;
- take personal notes in Markdown;
- render Markdown clearly;
- keep the workflow close to NotebookLM's project/notebook mental model.

## Product Direction

Use a project/notebook concept as the main organizing unit.

Do not make file type the top-level mental model. File type should only decide how a source is displayed or parsed.

Recommended model:

```text
Project / Notebook
  Sources
    - PDF
    - TXT
    - imported reference MD
  Notes
    - Markdown notes only
  Snippets / Highlights
    - extracted from sources
    - can be turned into Markdown notes
```

## Core Constraint

Only support user-created notes in Markdown form.

Sources may be imported from multiple formats:

- `.pdf`
- `.txt`
- `.md`

But notes should be Markdown-only. This keeps editing, rendering, export, search, and future sync simpler.

Imported Markdown needs a role distinction:

- Source MD: imported reference material, treated as a source.
- Note MD: user-created or user-managed Markdown note, editable and renderable.

## Suggested Data Model

Add project-aware tables or columns.

Suggested entities:

```text
projects
  id
  title
  description
  created_at
  updated_at

sources
  id
  project_id
  title
  source_type: pdf | txt | md
  file_path
  extracted_text
  created_at
  updated_at

notes
  id
  project_id
  title
  markdown
  linked_source_id?
  tags
  is_pinned
  is_favorite
  updated_at

note_versions
  id
  note_id
  title
  markdown
  created_at

snippets
  id
  project_id
  source_id
  note_id?
  text
  context
  created_at
```

Migration can be incremental:

- existing `notes` can become Markdown notes;
- existing `source_path` / `source_type` can help infer imported source relations;
- create a default project for old data.

## UI Direction

Make the offline screen feel closer to NotebookLM.

Suggested layout:

```text
Left sidebar:
  Projects
  Sources in current project
  Notes in current project

Main area:
  Source reader, Markdown editor, or Markdown render view

Right side later:
  Linked notes
  snippets
  summary cards
  questions
```

Important UI principles:

- Render/Edit belongs near the document surface, not the global toolbar.
- Render should toggle back to Edit when already in preview mode.
- Global toolbar should be for project-level actions, search, import, theme, and layout.
- Markdown notes should have obvious Edit / Render / Split controls.
- PDF/TXT/source browsing should focus on scan, find, copy, snippet, and create Markdown note.
- Light themes should be first-class. Dark mode should be optional, not the only default.

## Workflow

Target flow:

1. Create or open a project.
2. Import sources into that project.
3. Select a source to scan or search.
4. Save selected text or hit context as a Markdown note.
5. Edit Markdown notes.
6. Render Markdown notes.
7. Export notes if needed.

Source behavior:

- PDF: read-only scan view with text search, snippets, open original.
- TXT: can be source material; optionally editable only if marked as a note or explicitly opened for editing.
- MD: either source material or Markdown note depending on user choice.

Note behavior:

- Always Markdown.
- Stored inside a project.
- Has version history.
- Can link back to a source.
- Can be created from source selection, search hit context, summary card, or blank note.

## Implementation Tasks

### Phase 4A: Data Foundation

- Add `projects` table.
- Add `project_id` to notes or migrate notes into a project-aware shape.
- Add `sources` table for imported files.
- Create a default project for existing data.
- Keep backward-compatible reads during migration.

### Phase 4B: Source / Note Separation

- Stop treating every imported file as a note by default.
- Import files as sources.
- Add action: "Create Markdown note from source".
- Add action: "Save selection as Markdown note".
- Add action: "Save hit with context as Markdown note".

### Phase 4C: Project UI

- Add project selector / project list.
- Show sources and notes separately.
- Keep file-type filters inside the source area, not as the whole app structure.
- Keep Markdown note controls near the content header.

### Phase 4D: NotebookLM-Like Refinement

- Improve source reader.
- Add linked notes panel.
- Add source-to-note references.
- Add project search across sources and Markdown notes.
- Add empty states for new projects.

### Phase 4E: Polish

- Refine themes.
- Improve toolbar grouping.
- Add keyboard shortcuts:
  - Ctrl+S: save current note
  - Ctrl+Enter or similar: toggle Render/Edit
  - Ctrl+Shift+S: save original file when allowed
- Add import progress and clearer duplicate handling.

## Open Decisions

- Should imported `.md` default to Source MD or Note MD?
- Should TXT ever be editable, or should editable user content always become Markdown?
- Should every snippet become its own note, or first collect in a project-level snippet inbox?
- Should source files be copied into app storage, or referenced by original path only?
- Should project export produce a folder with sources plus Markdown notes?

## Recommended Next Session Prompt

```text
Read README.md and toDoList/offline-project-workspace+phase4+2026-05-01.md.
Redesign the offline module around a NotebookLM-like project workspace.
Constrain user-created notes to Markdown only.
Support PDF/TXT/MD as project sources, but separate sources from Markdown notes.
Implement the first safe slice: database project foundation, default project migration, and UI separation between Sources and Notes.
Keep existing import/render/search/export behavior working where possible.
Run the renderer build and TypeScript checks.
```

## Verification Targets

- Existing app can still open offline mode.
- Existing notes are visible under a default project.
- A user can create a Markdown note.
- A user can import a PDF/TXT/MD source into a project.
- A user can render a Markdown note.
- A user can return from render view to edit view.
- Build passes with `npm run build:renderer`.
- Type check passes with `npx tsc --noEmit`.

## Completion Log

Completed the first safe slice for the project-workspace redesign:

- Added project-aware storage with `projects`, `sources`, `notes.project_id`, and `notes.linked_source_id`.
- Migrated legacy notes into a default project and mirrored legacy imported files into `sources`.
- Changed new imports so PDF/TXT/MD files are saved as project sources instead of notes.
- Added IPC/preload APIs for project and source listing/search/loading.
- Reworked the offline renderer around Projects, Sources, and Markdown Notes.
- Kept Markdown note edit/render/split, version restore, export, search, source open, and source-to-note creation flows.
- Verified with `npx tsc --noEmit`.
- Verified with `npm run build:renderer`.
