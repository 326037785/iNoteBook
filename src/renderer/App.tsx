import FolderWorkspace from "./components/FolderWorkspace";
import type { FolderApi } from "../types/folders";
import WorkspaceSidebar, { useDrawerLayout } from "./components/WorkspaceSidebar";
import ProjectHome from "./components/ProjectHome";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import RenameDialog from "./components/RenameDialog";
import PdfSourceViewer from "./components/PdfSourceViewer";
import HtmlPreview, { htmlDocument } from "./components/HtmlPreview";
import { pasteMarkdown } from "./markdown";
import RichPreview, { type MarkdownMode } from "./components/RichPreview";
import type { NoteRecord, NoteSummary, ProjectSummary, SourceRecord, SourceSummary } from "../types/note";

type ExportFormat = "md" | "txt" | "html" | "pdf";
type ImportExtension = "html" | "htm" | "md" | "txt" | "pdf";
type NotesView = "all" | "favorites" | "pinned";
type SourceFilter = "html" | "all" | "md" | "txt" | "pdf";
type ThemeName = "paper" | "light" | "mint" | "dark";
type ActiveKind = "draft-note" | "note" | "source";

type NoteVersion = {
  id: number;
  noteId: number;
  title: string;
  createdAt: string;
};

type ImportHistoryRecord = {
  id: number;
  filePath: string;
  status: string;
  message: string;
  createdAt: string;
};

declare global {
  interface Window {
    iNoteBook?: {
      folders: FolderApi;
      listProjects: () => Promise<ProjectSummary[]>;
      createProject: (payload: { title: string; description?: string }) => Promise<Omit<ProjectSummary, "noteCount" | "sourceCount">>;
      updateProject: (payload: { id: number; title: string; description?: string }) => Promise<{ ok: boolean; error?: string }>;
      deleteProject: (id: number) => Promise<{ ok: boolean; error?: string }>;
      listNotes: (projectId?: number | null) => Promise<NoteSummary[]>;
      searchNotes: (query: string, projectId?: number | null) => Promise<NoteSummary[]>;
      listNotesByView: (view: NotesView, projectId?: number | null) => Promise<NoteSummary[]>;
      getNote: (id: number) => Promise<NoteRecord | null>;
      saveNote: (payload: {
        id?: number;
        projectId?: number | null;
        linkedSourceId?: number | null;
        title: string;
        content: string;
        sourcePath?: string | null;
        sourceType?: string | null;
        isPinned?: boolean;
        isFavorite?: boolean;
        tags?: string;
      }) => Promise<{ id: number }>;
      renameNote: (id: number, title: string) => Promise<void>;
      deleteNote: (id: number) => Promise<{ ok: boolean }>;
      listNoteVersions: (noteId: number) => Promise<NoteVersion[]>;
      restoreNoteVersion: (noteId: number, versionId: number) => Promise<{ ok: boolean }>;
      importHistory: (limit?: number) => Promise<ImportHistoryRecord[]>;
      pickImportFiles: () => Promise<Array<{ path: string; extension: ImportExtension; name: string }>>;
      importSelectedNotes: (
        filePaths: string[],
        projectId?: number | null
      ) => Promise<{
        imported: Array<{ id: number; title: string; sourcePath?: string | null }>;
        skipped: Array<{ filePath: string; reason: string }>;
      }>;
      exportNote: (payload: {
        title: string;
        content: string;
        format: ExportFormat;
        htmlSource?: string;
        renderedHtml?: string;
      }) => Promise<{ exported: boolean; filePath?: string }>;
      writeSourceFile: (payload: { filePath: string; content: string }) => Promise<{ ok: boolean; error?: string }>;
      listSources: (projectId?: number | null, sourceType?: SourceFilter) => Promise<SourceSummary[]>;
      searchSources: (query: string, projectId?: number | null, sourceType?: SourceFilter) => Promise<SourceSummary[]>;
      getSource: (id: number) => Promise<SourceRecord | null>;
      deleteSource: (payload: { id: number; deleteOriginal?: boolean }) => Promise<{ ok: boolean; error?: string }>;
      getSourcePdfData: (id: number, begin: number, end: number, version?: string) => Promise<import("../types/folders").PdfChunk>;
      openSourceFile: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
    };
  }
}

function fileName(filePath: string | null | undefined) {
  if (!filePath) {
    return "";
  }
  return filePath.split(/[\\/]/).pop() || filePath;
}

function formatDate(value: string | undefined) {
  if (!value) {
    return "";
  }
  return new Date(value).toLocaleString();
}

function relativeDate(value: string | undefined) {
  if (!value) return "";
  const date = new Date(value);
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString();
}

function sourceTypeFromPath(filePath: string | null) {
  if (!filePath) {
    return null;
  }
  const extension = filePath.split(".").pop()?.toLowerCase();
  return extension || null;
}

function sourceProfileFor(sourceType: string | null | undefined) {
  const normalized = (sourceType || "source").toLowerCase();
  if (normalized === "html") {
    return { kind: "html", label: "HTML Snapshot", hint: "Self-contained page. Switch to source to search or select markup." };
  }
  if (normalized === "pdf") {
    return {
      kind: "pdf",
      label: "PDF Source",
      hint: "Review extracted PDF text, search passages, and save useful context as Markdown notes."
    };
  }
  if (normalized === "md") {
    return {
      kind: "md",
      label: "Markdown Source",
      hint: "Read the original Markdown beside its rendered preview, then promote useful parts into notes."
    };
  }
  if (normalized === "txt") {
    return {
      kind: "txt",
      label: "Text Source",
      hint: "Search plain text material and turn selected passages into structured Markdown notes."
    };
  }
  return {
    kind: "source",
    label: "Source",
    hint: "Search source material and save useful passages into Markdown notes."
  };
}

function sourceStatsFor(content: string) {
  const trimmed = content.trim();
  if (!trimmed) {
    return "0 lines";
  }
  const lineCount = content.split(/\r?\n/).length;
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  return `${lineCount} lines, ${wordCount} words`;
}

function buildContextSnippet(content: string, query: string, extraLines: number) {
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    return "";
  }

  const matchIndex = content.toLowerCase().indexOf(trimmedQuery.toLowerCase());
  if (matchIndex < 0) {
    return "";
  }

  const lines = content.split("\n");
  let offset = 0;
  let hitLine = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const nextOffset = offset + lines[index].length + 1;
    if (matchIndex < nextOffset) {
      hitLine = index;
      break;
    }
    offset = nextOffset;
  }

  const lineWindow = Math.max(0, Math.min(20, extraLines));
  const start = Math.max(0, hitLine - lineWindow);
  const end = Math.min(lines.length - 1, hitLine + lineWindow);
  const snippet = lines.slice(start, end + 1).join("\n").trim();
  return snippet ? `# Context snippet (${start + 1}-${end + 1})\n\nQuery: ${trimmedQuery}\n\n${snippet}` : "";
}

function getSourceSnippetFromSelection(selection: string, content: string, query: string) {
  const selected = selection.trim();
  if (selected) {
    return selected;
  }

  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    return "";
  }

  const matchIndex = content.toLowerCase().indexOf(trimmedQuery.toLowerCase());
  if (matchIndex < 0) {
    return "";
  }

  const before = content.lastIndexOf("\n\n", Math.max(0, matchIndex - 1));
  const after = content.indexOf("\n\n", matchIndex + trimmedQuery.length);
  const start = before === -1 ? 0 : before + 2;
  const end = after === -1 ? content.length : after;
  return content.slice(start, end).trim();
}

function App() {
  const [folders, setFolders] = useState<string[]>([]);
  const [folder, setFolder] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<number | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [themeName, setThemeName] = useState<ThemeName>(() => {
    const stored = localStorage.getItem("inotebook_theme");
    return stored === "paper" || stored === "light" || stored === "mint" || stored === "dark" ? stored : "paper";
  });

  async function refreshProjects() {
    if (!window.iNoteBook) {
      return;
    }
    const result = await window.iNoteBook.listProjects();
    setProjects(result);
    setFolders(await window.iNoteBook.folders.list());
  }

  async function chooseFolder(title?: string) {
    if (!window.iNoteBook) return;
    const selected = await window.iNoteBook.folders.choose(title);
    if (selected) {
      setFolders(await window.iNoteBook.folders.list());
      setFolder(selected);
    }
  }

  async function forgetFolder(root: string) {
    if (!window.iNoteBook || !window.confirm("Remove this folder from Projects? All files will stay on disk.")) return;
    await window.iNoteBook.folders.forget(root);
    setFolders(await window.iNoteBook.folders.list());
  }

  async function renameProject(project: ProjectSummary, title: string) {
    if (!window.iNoteBook) return;
    const result = await window.iNoteBook.updateProject({ id: project.id, title, description: project.description });
    if (!result.ok) throw new Error(result.error || "Rename failed");
    await refreshProjects();
  }

  async function deleteProject(project: ProjectSummary) {
    if (!window.iNoteBook) {
      return;
    }
    const confirmed = window.confirm(
      `Delete project "${project.title}"?\n\nThis removes its sources and Markdown notes from iNoteBook. Original source files on disk will not be deleted.`
    );
    if (!confirmed) {
      return;
    }

    const result = await window.iNoteBook.deleteProject(project.id);
    if (!result.ok) throw new Error(result.error || "Delete failed");
    await refreshProjects();
  }

  useEffect(() => {
    refreshProjects().catch((error) => {
      console.error("failed to load projects", error);
      setLoadFailed(true);
    });
  }, []);

  useEffect(() => {
    localStorage.setItem("inotebook_theme", themeName);
  }, [themeName]);

  if (folder && window.iNoteBook) {
    return <FolderWorkspace key={folder} root={folder} api={window.iNoteBook.folders} theme={themeName} onBack={() => setFolder(null)} />;
  }
  const activeProject = projects.find(project => project.id === activeProjectId);
  if (activeProject) {
    return <ProjectWorkspace key={activeProject.id} project={activeProject} themeName={themeName}
      setThemeName={setThemeName} onBack={() => {
        setActiveProjectId(null);
        refreshProjects().catch(() => setLoadFailed(true));
      }} />;
  }
  return (
    <div className={"app-shell home-shell theme-" + themeName}>
      <ProjectHome projects={projects} onOpen={setActiveProjectId} onCreate={chooseFolder}
        folders={folders} onFolder={setFolder} onForget={forgetFolder}
        onRename={renameProject} onDelete={deleteProject} />
      {loadFailed && <p role="alert">Failed to load projects</p>}
    </div>
  );
}

type WorkspaceProps = {
  project: ProjectSummary;
  themeName: ThemeName;
  setThemeName: (theme: ThemeName) => void;
  onBack: () => void;
};

function ProjectWorkspace({ project, themeName, setThemeName, onBack }: WorkspaceProps) {
  const activeProjectId = project.id;
  const [tab, setTab] = useState<"notes" | "sources">("notes");
  const drawer = useDrawerLayout();
  const [navigationOpen, setNavigationOpen] = useState(false);
  useEffect(() => { if (!drawer) setNavigationOpen(false); }, [drawer]);
  const [moreOpen, setMoreOpen] = useState(false);
  const workspaceRequest = useRef(0);
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [renaming, setRenaming] = useState<NoteSummary>();
  const [noteMenu, setNoteMenu] = useState<{ note: NoteSummary; x: number; y: number }>();
  const [sources, setSources] = useState<SourceSummary[]>([]);
  const [notesView, setNotesView] = useState<NotesView>("all");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [activeKind, setActiveKind] = useState<ActiveKind>("draft-note");
  const [activeNoteId, setActiveNoteId] = useState<number | null>(null);
  const [activeSourceId, setActiveSourceId] = useState<number | null>(null);
  const [linkedSourceId, setLinkedSourceId] = useState<number | null>(null);
  const [sourcePath, setSourcePath] = useState<string | null>(null);
  const [sourceType, setSourceType] = useState<string | null>(null);
  const [title, setTitle] = useState("New note");
  const [content, setContent] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [isPinned, setIsPinned] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);

  const [markdownMode, setMarkdownMode] = useState<MarkdownMode>("enhanced");
  const [mdViewMode, setMdViewMode] = useState<"edit" | "render" | "split" | "html">("edit");
  const [sourceQuery, setSourceQuery] = useState("");
  const [selectedSnippet, setSelectedSnippet] = useState("");
  const [contextLineCount, setContextLineCount] = useState(2);
  const [showPdfTextLayer, setShowPdfTextLayer] = useState(false);
  const sourceReaderRef = useRef<HTMLElement | null>(null);

  const [noteVersions, setNoteVersions] = useState<NoteVersion[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<number | null>(null);
  const [importHistory, setImportHistory] = useState<ImportHistoryRecord[]>([]);
  const [importPanelOpen, setImportPanelOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>("md");

  const [isDirty, setIsDirty] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const [searchInput, setSearchInput] = useState("");
  const deferredSearch = useDeferredValue(searchInput);
  const [status, setStatus] = useState("Ready");
  const [focusMode, setFocusMode] = useState(false);
  const [readWidth, setReadWidth] = useState<"normal" | "narrow" | "wide">("normal");

  const currentSourceType = activeKind === "source" ? sourceType : sourceTypeFromPath(sourcePath);
  const sourceProfile = sourceProfileFor(currentSourceType);
  const sourceStats = useMemo(() => sourceStatsFor(content), [content]);
  const isSourceActive = activeKind === "source";
  const isPdfSource = isSourceActive && sourceProfile.kind === "pdf";
  const isNoteActive = activeKind === "note" || activeKind === "draft-note";
  const sourceMatchCount = useMemo(() => {
    const query = sourceQuery.trim();
    if (!query || !isSourceActive) {
      return 0;
    }
    const matches = content.match(new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"));
    return matches?.length ?? 0;
  }, [content, isSourceActive, sourceQuery]);
  async function refreshWorkspace(projectId = activeProjectId) {
    if (!window.iNoteBook || !projectId) {
      return;
    }

    const request = ++workspaceRequest.current;
    const query = deferredSearch.trim();
    const [noteResult, sourceResult, historyResult] = await Promise.all([
      query ? window.iNoteBook.searchNotes(query, projectId) : window.iNoteBook.listNotesByView(notesView, projectId),
      query
        ? window.iNoteBook.searchSources(query, projectId, sourceFilter)
        : window.iNoteBook.listSources(projectId, sourceFilter),
      window.iNoteBook.importHistory(8)
    ]);
    if (request !== workspaceRequest.current) return;
    setNotes(noteResult);
    setSources(sourceResult);
    setImportHistory(historyResult);
  }

  function canLeaveEditor() {
    return !isDirty || window.confirm("Discard unsaved changes? Cancel to keep editing and save.");
  }

  function togglePreview() {
    const page = /^\s*(?:<!doctype\s+html\b|<html\b)/i.test(content);
    setMdViewMode((current) => current === "render" || current === "html" ? "edit" : page ? "html" : "render");
  }

  function startNewNote(seed = "") {
    setNavigationOpen(false);
    setActiveKind("draft-note");
    setActiveNoteId(null);
    setActiveSourceId(null);
    setLinkedSourceId(null);
    setSourcePath(null);
    setSourceType(null);
    setTitle("New note");
    setContent(seed);
    setTagsInput("");
    setIsPinned(false);
    setIsFavorite(false);
    setNoteVersions([]);
    setSelectedVersionId(null);
    setMdViewMode("edit");
    setShowPdfTextLayer(false);
    setIsDirty(false);
    setTimeout(() => titleInputRef.current?.focus(), 0);
  }

  async function loadNote(id: number) {
    if (!window.iNoteBook) {
      return;
    }

    const note = await window.iNoteBook.getNote(id);
    if (!note) {
      return;
    }

    setNavigationOpen(false);
    setActiveKind("note");
    setIsDirty(false);
    setActiveNoteId(note.id);
    setActiveSourceId(null);
    setLinkedSourceId(note.linkedSourceId ?? null);
    setTitle(note.title);
    setContent(note.content);
    setSourcePath(note.sourcePath ?? null);
    setSourceType(note.sourceType ?? null);
    setTagsInput(note.tags ?? "");
    setIsPinned(Boolean(note.isPinned));
    setIsFavorite(Boolean(note.isFavorite));
    setMdViewMode("edit");
    setShowPdfTextLayer(false);

    const versions = await window.iNoteBook.listNoteVersions(note.id);
    setNoteVersions(versions);
    setSelectedVersionId(versions[0]?.id ?? null);
  }

  async function loadSource(id: number) {
    if (!window.iNoteBook) {
      return;
    }

    const source = await window.iNoteBook.getSource(id);
    if (!source) {
      return;
    }

    setIsDirty(false);
    setNavigationOpen(false);
    setActiveKind("source");
    setActiveSourceId(source.id);
    setActiveNoteId(null);
    setLinkedSourceId(source.id);
    setTitle(source.title);
    setContent(source.extractedText);
    setSourcePath(source.filePath);
    setSourceType(source.sourceType);
    setTagsInput("");
    setIsPinned(false);
    setIsFavorite(false);
    setNoteVersions([]);
    setSelectedVersionId(null);
    setSelectedSnippet("");
    setMdViewMode(source.sourceType === "html" ? "html" : "render");
    setShowPdfTextLayer(false);
  }

  async function saveCurrentNote() {
    if (!window.iNoteBook) {
      setStatus("Renderer is not attached to Electron preload API");
      return;
    }
    if (!isNoteActive) {
      setStatus("Sources are read-only. Create a Markdown note from this source first.");
      return;
    }
    if (!activeProjectId) {
      setStatus("Create or select a project first");
      return;
    }
    if (!title.trim()) {
      setStatus("Title is required");
      return;
    }

    const result = await window.iNoteBook.saveNote({
      id: activeNoteId ?? undefined,
      projectId: activeProjectId,
      linkedSourceId,
      title: title.trim(),
      content,
      sourcePath,
      sourceType: activeNoteId ? sourceType : null,
      isPinned,
      isFavorite,
      tags: tagsInput.trim()
    });

    setActiveKind("note");
    setActiveNoteId(result.id);
    setIsDirty(false);
    setStatus("Saved");
    await refreshWorkspace();
    const versions = await window.iNoteBook.listNoteVersions(result.id);
    setNoteVersions(versions);
    setSelectedVersionId(versions[0]?.id ?? null);
  }

  async function saveBackToSourceFile() {
    if (!window.iNoteBook || !sourcePath || !isNoteActive) {
      return;
    }
    const result = await window.iNoteBook.writeSourceFile({ filePath: sourcePath, content });
    setStatus(result.ok ? "Saved original file" : `Save original failed: ${result.error ?? "Unknown error"}`);
  }

  async function silentSave() {
    if (!window.iNoteBook || !isNoteActive || !activeProjectId || !title.trim()) {
      return;
    }
    const result = await window.iNoteBook.saveNote({
      id: activeNoteId ?? undefined,
      projectId: activeProjectId,
      linkedSourceId,
      title: title.trim(),
      content,
      sourcePath,
      sourceType: activeNoteId ? sourceType : null,
      isPinned,
      isFavorite,
      tags: tagsInput.trim()
    });
    setActiveNoteId(result.id);
    setActiveKind("note");
    setIsDirty(false);
    setStatus("Auto-saved");
    await refreshWorkspace();
  }

  function handleEditorKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (!(event.ctrlKey || event.metaKey)) return;
    const el = event.currentTarget;
    const { selectionStart, selectionEnd, value } = el;
    const selected = value.slice(selectionStart, selectionEnd);

    if (event.key.toLowerCase() === "b") {
      event.preventDefault();
      const inner = selected || "bold text";
      const wrapped = `**${inner}**`;
      setContent(value.slice(0, selectionStart) + wrapped + value.slice(selectionEnd));
      setIsDirty(true);
      requestAnimationFrame(() => {
        el.selectionStart = selectionStart + 2;
        el.selectionEnd = selectionStart + 2 + inner.length;
      });
    } else if (event.key.toLowerCase() === "i" && !event.shiftKey) {
      event.preventDefault();
      const inner = selected || "italic text";
      const wrapped = `*${inner}*`;
      setContent(value.slice(0, selectionStart) + wrapped + value.slice(selectionEnd));
      setIsDirty(true);
      requestAnimationFrame(() => {
        el.selectionStart = selectionStart + 1;
        el.selectionEnd = selectionStart + 1 + inner.length;
      });
    } else if (event.key.toLowerCase() === "k") {
      event.preventDefault();
      const label = selected || "link text";
      const wrapped = `[${label}]()`;
      setContent(value.slice(0, selectionStart) + wrapped + value.slice(selectionEnd));
      setIsDirty(true);
      requestAnimationFrame(() => {
        const urlPos = selectionStart + label.length + 3;
        el.selectionStart = urlPos;
        el.selectionEnd = urlPos;
      });
    }
  }

  async function addSourceFiles() {
    if (!window.iNoteBook) {
      return;
    }
    if (!activeProjectId) {
      setStatus("Create or select a project first");
      return;
    }

    const picked = await window.iNoteBook.pickImportFiles();
    if (picked.length === 0) {
      setStatus("No files selected");
      return;
    }

    const selectedFiles = picked.map((item) => item.path);
    const result = await window.iNoteBook.importSelectedNotes(selectedFiles, activeProjectId);
    await refreshWorkspace();
    setStatus(`Imported ${result.imported.length} source(s), skipped ${result.skipped.length}`);
    setImportPanelOpen(result.skipped.length > 0);
    setTab("sources");
  }

  async function createNoteFromSource(kind: "whole" | "selection" | "context") {
    if (!window.iNoteBook || !activeProjectId || !activeSourceId) {
      return;
    }

    const seed =
      kind === "whole"
        ? `# ${title}\n\n${content}`
        : kind === "context"
          ? buildContextSnippet(content, sourceQuery, contextLineCount)
          : getSourceSnippetFromSelection(selectedSnippet, content, sourceQuery);

    if (!seed.trim()) {
      setStatus(kind === "context" ? "Search a source hit first" : "Select text or search a source hit first");
      return;
    }

    const created = await window.iNoteBook.saveNote({
      projectId: activeProjectId,
      linkedSourceId: activeSourceId,
      title: kind === "whole" ? `${title} notes` : `${title} snippet`,
      content: seed,
      sourcePath: null,
      sourceType: kind === "context" ? "context" : kind === "selection" ? "snippet" : null,
      tags: ""
    });

    await refreshWorkspace();
    setTab("notes");
    await loadNote(created.id);
    setStatus("Markdown note created from source");
  }

  async function restoreSelectedVersion() {
    if (!window.iNoteBook || activeNoteId === null || selectedVersionId === null) {
      return;
    }
    const result = await window.iNoteBook.restoreNoteVersion(activeNoteId, selectedVersionId);
    if (!result.ok) {
      setStatus("Restore failed");
      return;
    }
    await loadNote(activeNoteId);
    await refreshWorkspace();
    setStatus("Version restored");
  }

  async function removeNote(id: number) {
    setNoteMenu(undefined);
    if (!window.iNoteBook) return;
    const note = notes.find(item => item.id === id);
    const current = id === activeNoteId;
    if (!current && !note) return;
    const name = (current ? title : note?.title) || "Untitled";
    const updated = note ? "\nLast updated: " + new Date(note.updatedAt).toLocaleString() : "";
    const warning = current && isDirty ? "\nUnsaved changes will be lost." : "";
    if (!window.confirm('Delete note "' + name + '"?' + updated + warning + "\n\nThis cannot be undone.")) return;
    try {
      const result = await window.iNoteBook.deleteNote(id);
      if (!result.ok) throw new Error("Delete failed");
      if (current) startNewNote("");
      await refreshWorkspace();
      setStatus("Deleted");
    } catch (error) {
      setStatus("Could not delete note. " + String(error));
    }
  }

  async function openSourceFileAt(filePath: string | null | undefined) {
    if (!window.iNoteBook || !filePath) {
      return;
    }
    const result = await window.iNoteBook.openSourceFile(filePath);
    if (!result.ok) {
      setStatus(`Cannot open file: ${result.error}`);
    }
  }

  async function openSourceFile() {
    await openSourceFileAt(sourcePath);
  }

  async function removeSourceFromProject(source: SourceSummary) {
    if (!window.iNoteBook) {
      return;
    }
    const confirmed = window.confirm(
      `Move "${source.title}" out of this project?\n\nThe original file will stay on disk. Linked notes will remain in the project.`
    );
    if (!confirmed) {
      return;
    }

    const result = await window.iNoteBook.deleteSource({ id: source.id, deleteOriginal: false });
    if (!result.ok) {
      setStatus(`Move out failed: ${result.error ?? "Unknown error"}`);
      return;
    }
    if (activeSourceId === source.id) {
      startNewNote("");
    }
    await refreshWorkspace();
    setStatus("Source moved out of project");
  }

  async function deleteSourceAndOriginal(source: SourceSummary) {
    if (!window.iNoteBook) {
      return;
    }
    const confirmed = window.confirm(
      `Delete "${source.title}" from this project and move the original file to the Recycle Bin?\n\nFile:\n${source.filePath}`
    );
    if (!confirmed) {
      return;
    }

    const result = await window.iNoteBook.deleteSource({ id: source.id, deleteOriginal: true });
    if (!result.ok) {
      setStatus(`Delete failed: ${result.error ?? "Unknown error"}`);
      return;
    }
    if (activeSourceId === source.id) {
      startNewNote("");
    }
    await refreshWorkspace();
    setStatus("Source removed and original moved to the Recycle Bin");
  }

  async function exportCurrentNote() {
    if (!window.iNoteBook) {
      return;
    }
    if (!title.trim()) {
      setStatus("Title is required for export");
      return;
    }

    const renderedHtml = document.querySelector(".preview")?.innerHTML ?? "";
    const result = await window.iNoteBook.exportNote({
      title: title.trim(),
      content,
      format: exportFormat,
      htmlSource: mdViewMode === "html" && exportFormat === "html" ? htmlDocument(content) : undefined,
      renderedHtml
    });
    setStatus(result.exported ? `Exported to ${result.filePath}` : "Export canceled");
  }

  useEffect(() => {
    if (!activeProjectId) {
      return;
    }
    refreshWorkspace(activeProjectId).catch((error) => {
      console.error("failed to load workspace", error);
      setStatus("Failed to load workspace");
    });
  }, [activeProjectId, deferredSearch, notesView, sourceFilter]);

  useEffect(() => {
    if (renaming?.id === activeNoteId || !isDirty || !isNoteActive || !activeProjectId || !title.trim()) return;
    const timer = setTimeout(() => {
      silentSave().catch((err) => console.error("[autosave] failed", err));
    }, 2000);
    return () => clearTimeout(timer);
  }, [isDirty, content, title, tagsInput, isPinned, isFavorite, isNoteActive, activeProjectId, renaming, activeNoteId]);

  useEffect(() => {
    if (!isSourceActive) {
      setSelectedSnippet("");
      return;
    }

    const onSelection = () => {
      const selection = window.getSelection();
      const container = sourceReaderRef.current;
      if (!selection || !container || selection.rangeCount === 0) {
        setSelectedSnippet("");
        return;
      }
      const root = selection.getRangeAt(0).commonAncestorContainer;
      const element = root.nodeType === Node.ELEMENT_NODE ? root : root.parentElement;
      setSelectedSnippet(element && container.contains(element) ? selection.toString().trim() : "");
    };

    document.addEventListener("selectionchange", onSelection);
    return () => document.removeEventListener("selectionchange", onSelection);
  }, [isSourceActive]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!activeProjectId) return;
      if (event.key === "Escape") {
        if (navigationOpen) setNavigationOpen(false);
        else { setMoreOpen(false); setImportPanelOpen(false); setFocusMode(false); }
        return;
      }
      if (!(event.ctrlKey || event.metaKey)) {
        return;
      }

      if (isPdfSource && event.key.toLowerCase() === "f" && !event.shiftKey) {
        event.preventDefault();
        document.querySelector<HTMLInputElement>(".pdf-source-layout .pdf-find")?.select();
        return;
      }
      if (event.key.toLowerCase() === "s" && !event.shiftKey) {
        event.preventDefault();
        saveCurrentNote().catch((error) => {
          console.error("failed to save via shortcut", error);
          setStatus("Save failed");
        });
      }

      if (event.key === "Enter" && isNoteActive) {
        event.preventDefault();
        togglePreview();
      }

      if (event.shiftKey && event.key.toLowerCase() === "s" && isNoteActive && sourcePath) {
        event.preventDefault();
        saveBackToSourceFile().catch((error) => {
          console.error("failed to save original", error);
          setStatus("Save original failed");
        });
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isPdfSource, navigationOpen, activeNoteId, activeProjectId, content, isFavorite, isNoteActive, isPinned, linkedSourceId, sourcePath, sourceType, tagsInput, title]);

  const previewSelector = (isNoteActive || sourceProfile.kind === "md") && (
    <select aria-label="Preview format" value={mdViewMode === "html" ? "html" : markdownMode}
      onChange={(event) => {
        const mode = event.target.value;
        if (mode === "html") setMdViewMode("html");
        else {
          setMarkdownMode(mode as MarkdownMode);
          if (mdViewMode !== "split") setMdViewMode("render");
        }
      }}>
      <option value="enhanced">MD + Math + Mermaid</option>
      <option value="gfm">GitHub Markdown</option>
      <option value="commonmark">CommonMark</option>
      {isNoteActive && <option value="html">HTML preview</option>}
    </select>
  );

  return (
    <div className={`app-shell theme-${themeName} ${focusMode ? "focus-mode" : ""} read-width-${readWidth}`}>
      {renaming && <RenameDialog initial={renaming.id === activeNoteId ? title : renaming.title}
        close={() => setRenaming(undefined)} save={async name => {
          await window.iNoteBook!.renameNote(renaming.id, name);
          if (renaming.id === activeNoteId) {
            setTitle(name);
            setNoteVersions(await window.iNoteBook!.listNoteVersions(renaming.id));
          }
          await refreshWorkspace();
          setStatus("Note renamed");
        }} />}
      <WorkspaceSidebar drawer={drawer} open={navigationOpen} onClose={() => setNavigationOpen(false)}>
        <button className="back-projects" onClick={() => { if (canLeaveEditor()) onBack(); }}>&larr; All projects</button>
        <h1>{project.title}</h1>
        <input type="search" className="sidebar-search" value={searchInput}
          onChange={event => setSearchInput(event.target.value)} placeholder="Search project" aria-label="Search project" />
        <nav className="library-tabs">
          <button aria-pressed={tab === "notes"} onClick={() => setTab("notes")}>Notes {notes.length}</button>
          <button aria-pressed={tab === "sources"} onClick={() => setTab("sources")}>Sources {sources.length}</button>
        </nav>
        {tab === "sources" ? (
        <section>
          <button className="new-note-btn" onClick={addSourceFiles}>+ Add Sources</button>
          <div className="source-filter">
            {(["all", "md", "txt", "pdf", "html"] as SourceFilter[]).map((filter) => (
              <button
                key={filter}
                className={sourceFilter === filter ? "active" : ""}
                onClick={() => setSourceFilter(filter)}
              >
                {filter.toUpperCase()}
              </button>
            ))}
          </div>
          <ul>
            {sources.length === 0 ? (
              <li className="sidebar-empty">No matching source.</li>
            ) : (
              sources.map((source) => (
              <li key={source.id}>
                <div className={`source-list-item ${activeKind === "source" && source.id === activeSourceId ? "active" : ""}`}>
                  <button className="source-title-button" onClick={() => { if (canLeaveEditor()) void loadSource(source.id); }}>
                    <span className="source-title-line">
                      <span className={`note-type-badge source-type-${source.sourceType}`}>{source.sourceType}</span>
                      <span className="source-title-text">{source.title}</span>
                    </span>
                    <small className="source-file-name" title={source.filePath}>{fileName(source.filePath)}</small>
                    {deferredSearch.trim() && source.snippet ? <small className="note-snippet">{source.snippet}</small> : null}
                  </button>
                  <div className="source-row-actions">
                    <button title="Open original file" onClick={() => openSourceFileAt(source.filePath)}>Open</button>
                    <button title="Move out of project" onClick={() => removeSourceFromProject(source)}>Move</button>
                    <button title="Delete original file" className="danger" onClick={() => deleteSourceAndOriginal(source)}>Del</button>
                  </div>
                </div>
              </li>
              ))
            )}
          </ul>
        </section>
        ) : (
        <section>
          <button className="new-note-btn" onClick={() => { if (canLeaveEditor()) startNewNote(""); }}>+ New note</button>
          <div className="view-switcher">
            <button className={notesView === "all" ? "active" : ""} onClick={() => setNotesView("all")}>All</button>
            <button className={notesView === "favorites" ? "active" : ""} onClick={() => setNotesView("favorites")}>Fav</button>
            <button className={notesView === "pinned" ? "active" : ""} onClick={() => setNotesView("pinned")}>Pin</button>
          </div>
          <ul>
            {notes.length === 0 ? (
              <li className="sidebar-empty">No matching note.</li>
            ) : (
              notes.map((note) => (
              <li key={note.id}>
                <div className={`note-list-item ${activeKind === "note" && note.id === activeNoteId ? "active" : ""}`}
                  onContextMenu={event => {
                    event.preventDefault();
                    setNoteMenu({ note, x: Math.min(event.clientX, innerWidth - 218), y: Math.min(event.clientY, innerHeight - 96) });
                  }}>
                  <button className="note-title-button" onClick={() => { if (canLeaveEditor()) void loadNote(note.id); }}>
                    <span className="note-title-line">
                      {note.isPinned ? <span className="note-flag">📌</span> : null}
                      {note.isFavorite ? <span className="note-flag fav">♥</span> : null}
                      <span className="note-title-text">{note.title}</span>
                    </span>
                    <span className="note-meta-row">
                      <small className="note-date">{relativeDate(note.updatedAt)}</small>
                      {note.tags ? (
                        <span className="note-tags-inline">
                          {note.tags.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 3).map((tag) => (
                            <span key={tag} className="note-tag-chip">{tag}</span>
                          ))}
                        </span>
                      ) : null}
                    </span>
                    {deferredSearch.trim() && note.snippet ? <small className="note-snippet">{note.snippet}</small> : null}
                  </button>
                  <button className="note-delete" title="Delete note…" aria-label={"Delete note " + note.title}
                    onClick={() => void removeNote(note.id)}>
                    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                      strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M2 4h12M6 4V2h4v2M3.5 4l.8 10h7.4l.8-10M6.5 7v4M9.5 7v4" />
                    </svg>
                  </button>
                </div>
              </li>
              ))
            )}
          </ul>
          {noteMenu && <div className="context-cover" onClick={event => { event.stopPropagation(); setNoteMenu(undefined); }}
            onContextMenu={event => { event.preventDefault(); setNoteMenu(undefined); }}
            onKeyDown={event => {
              if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setNoteMenu(undefined); }
            }}>
            <div className="file-menu" role="menu" style={{ left: noteMenu.x, top: noteMenu.y }}>
              <button role="menuitem" autoFocus onClick={() => { setRenaming(noteMenu.note); setNoteMenu(undefined); }}>Rename…</button>
              <button className="danger" role="menuitem" onClick={() => void removeNote(noteMenu.note.id)}>
                Delete note…
              </button>
            </div>
          </div>}
        </section>
        )}
      </WorkspaceSidebar>

      <main className="workspace">
        <header className="toolbar main-bar">
          {drawer && !focusMode && (
            <button aria-label="Open navigation" aria-expanded={navigationOpen} onClick={() => setNavigationOpen(true)}>&#9776;</button>
          )}
          <input ref={titleInputRef} className="title-input" aria-label="Title" value={title} readOnly={isSourceActive}
            onChange={event => { setTitle(event.target.value); setIsDirty(true); }} placeholder="Title" />
          {isNoteActive && (
            <div className="view-modes">
              <button aria-pressed={mdViewMode === "edit"} onClick={() => setMdViewMode("edit")}>Edit</button>
              <button aria-pressed={mdViewMode === "split"} onClick={() => setMdViewMode("split")}>Split</button>
              <button aria-pressed={mdViewMode === "render" || mdViewMode === "html"}
                onClick={() => { if (mdViewMode === "edit" || mdViewMode === "split") togglePreview(); }}>Preview</button>
            </div>
          )}
          {isNoteActive && <button className={isDirty ? "primary-save-action" : ""} onClick={saveCurrentNote}>
            {isDirty ? "Save *" : "Save"}
          </button>}
          <button onClick={() => { setMoreOpen(false); setImportPanelOpen(false); setFocusMode(!focusMode); }}>{focusMode ? "Exit Focus" : "Focus"}</button>
          <button aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)}>More</button>
        </header>
        {moreOpen && (
        <section className="toolbar options-bar">
          {previewSelector}
          <button onClick={() => setImportPanelOpen(!importPanelOpen)}>Import History</button>
          <select aria-label="Theme" value={themeName} onChange={(event) => setThemeName(event.target.value as ThemeName)}>
            <option value="paper">Theme: Paper</option>
            <option value="light">Theme: Light</option>
            <option value="mint">Theme: Mint</option>
            <option value="dark">Theme: Dark</option>
          </select>
          <select aria-label="Read width" value={readWidth} onChange={(event) => setReadWidth(event.target.value as "normal" | "narrow" | "wide")}>
            <option value="normal">Width: Normal</option>
            <option value="narrow">Width: Narrow</option>
            <option value="wide">Width: Wide</option>
          </select>
          {isNoteActive ? (
            <>
              <select aria-label="Export format" value={exportFormat} onChange={(event) => setExportFormat(event.target.value as ExportFormat)}>
                <option value="md">MD</option>
                <option value="txt">TXT</option>
                <option value="html">HTML</option>
                <option value="pdf">PDF</option>
              </select>
              <button onClick={exportCurrentNote}>Export</button>
              <button onClick={() => setIsFavorite((current) => !current)} className={isFavorite ? "active" : ""}>
                {isFavorite ? "Unfavorite" : "Favorite"}
              </button>
              <button onClick={() => setIsPinned((current) => !current)} className={isPinned ? "active" : ""}>
                {isPinned ? "Unpin" : "Pin"}
              </button>
              <input
                className="tags-input"
                value={tagsInput}
                onChange={(event) => setTagsInput(event.target.value)}
                placeholder="tags"
              />
              <select
                aria-label="Note history versions"
                value={selectedVersionId ?? ""}
                onChange={(event) => setSelectedVersionId(event.target.value ? Number(event.target.value) : null)}
              >
                <option value="">Versions</option>
                {noteVersions.map((version) => (
                  <option key={version.id} value={version.id}>
                    {formatDate(version.createdAt)}
                  </option>
                ))}
              </select>
              <button onClick={restoreSelectedVersion} disabled={selectedVersionId === null || activeNoteId === null}>Restore</button>
              <button onClick={() => activeNoteId !== null && void removeNote(activeNoteId)} disabled={activeNoteId === null}>Delete</button>
            </>
          ) : null}
        </section>
        )}

        {importPanelOpen ? (
          <section className={`import-panel ${importPanelOpen ? "open" : "collapsed"}`}>
            <button className="import-panel-toggle" onClick={() => setImportPanelOpen((current) => !current)}>
              <span className="import-panel-title">Recent imports (all projects)</span>
              <span className="import-panel-summary">Files are imported immediately after selection</span>
              <span className="import-panel-arrow" aria-hidden>v</span>
            </button>
            <div className="import-panel-body">
              <div className="import-actions">
                <strong>Sources are imported read-only</strong>
                <button onClick={addSourceFiles}>Add More Sources</button>
              </div>
              <div className="import-history compact">
                {importHistory.length === 0 ? (
                  <span>No history yet.</span>
                ) : (
                  importHistory.map((record) => (
                    <div key={record.id} className="import-history-item">
                      <span className={`import-status ${record.status}`}>{record.status}</span>
                      <span title={record.filePath}>{fileName(record.filePath)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        ) : null}

        {sourcePath ? (
          <div className="source-path">
            <span>{isSourceActive ? "Source" : "Linked source"}: {sourcePath}</span>
            <button className="open-source-btn" onClick={openSourceFile}>Open Original</button>
          </div>
        ) : null}

        {isSourceActive && !focusMode && (
          <section className="content-header">
            {sourceProfile.kind === "html" && (
              <button onClick={() => setMdViewMode(mdViewMode === "html" ? "edit" : "html")}>
                {mdViewMode === "html" ? "View source" : "HTML preview"}
              </button>
            )}
            <div className="browse-tools">
              <input
                value={sourceQuery}
                onChange={(event) => setSourceQuery(event.target.value)}
                placeholder="Find in source"
                aria-label="Find in source"
              />
              <button onClick={() => createNoteFromSource("whole")}>Whole note</button>
              <button onClick={() => createNoteFromSource("selection")} disabled={isPdfSource ? !sourceQuery.trim() : !selectedSnippet.trim() && !sourceQuery.trim()}>
                {isPdfSource ? "Hit excerpt" : "Selection"}
              </button>
              <label>
                Context
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={contextLineCount}
                  onChange={(event) => {
                    const parsed = Number.parseInt(event.target.value, 10);
                    setContextLineCount(Number.isNaN(parsed) ? 0 : Math.max(0, Math.min(20, parsed)));
                  }}
                />
              </label>
              <button onClick={() => createNoteFromSource("context")} disabled={!sourceQuery.trim()}>
                Hit + context
              </button>
              {isPdfSource ? (
                <button
                  className={showPdfTextLayer ? "active" : ""}
                  onClick={() => setShowPdfTextLayer((current) => !current)}
                >
                  Text layer
                </button>
              ) : null}
              <span className="browse-counts">
                {selectedSnippet ? `${selectedSnippet.length} selected` : "No selection"}
                <span>{sourceMatchCount ? `${sourceMatchCount} match(es)` : "No match"}</span>
              </span>
            </div>
          </section>
        )}

        <section className={`panes ${mdViewMode === "split" && isNoteActive ? "split" : ""}`}>
          {mdViewMode === "html" ? (
            <HtmlPreview key={activeSourceId ?? "note"} html={isSourceActive ? content : htmlDocument(content)} />
          ) : isSourceActive ? (
            isPdfSource ? (
              <div className={`pdf-source-layout ${showPdfTextLayer ? "with-text-layer" : ""}`}>
                {activeSourceId ? (
                  <PdfSourceViewer sourceId={activeSourceId} title={title || "PDF source"} onOpenOriginal={openSourceFile} />
                ) : (
                  <div className="pdf-document-fallback">
                    <strong>PDF preview is unavailable.</strong>
                    <button onClick={openSourceFile}>Open Original</button>
                  </div>
                )}
                {showPdfTextLayer ? (
                  <article className="plain-preview source-reader source-reader-pdf text-layer-pane" ref={sourceReaderRef}>
                    <pre>{content || "No extracted text is available for this PDF."}</pre>
                  </article>
                ) : null}
              </div>
            ) : sourceProfile.kind === "md" ? (
              <div className="source-split">
                <article className={`plain-preview source-reader source-reader-${sourceProfile.kind}`} ref={sourceReaderRef}>
                  <pre>{content || "This source is empty."}</pre>
                </article>
                <RichPreview markdown={content} mode={markdownMode} />
              </div>
            ) : (
              <article className={`plain-preview source-reader source-reader-${sourceProfile.kind}`} ref={sourceReaderRef}>
                <pre>{content || "This source is empty."}</pre>
              </article>
            )
          ) : mdViewMode === "edit" ? (
            <textarea
              className="editor single-pane"
              value={content}
              onChange={(event) => { setContent(event.target.value); setIsDirty(true); }}
              onPaste={pasteMarkdown}
              onKeyDown={handleEditorKeyDown}
              placeholder="Write Markdown here&#10;&#10;Ctrl+B bold · Ctrl+I italic · Ctrl+K link · Ctrl+S save"
            />
          ) : mdViewMode === "render" ? (
            <RichPreview markdown={content} mode={markdownMode} />
          ) : (
            <>
              <textarea
                className="editor"
                value={content}
                onChange={(event) => { setContent(event.target.value); setIsDirty(true); }}
                onPaste={pasteMarkdown}
                onKeyDown={handleEditorKeyDown}
                placeholder="Write Markdown here"
              />
              <RichPreview markdown={content} mode={markdownMode} />
            </>
          )}
        </section>
        <footer className="workspace-status" role="status"><span>{status}</span><span>{isDirty ? "Unsaved" : sourceStats}</span></footer>
      </main>
    </div>
  );
}

export default App;
