import FolderContents, { TreeIcon } from "./FolderContents";
import { useCallback, useEffect, useRef, useState } from "react";
import RenameDialog from "./RenameDialog";
import QuickFind, { type FindMode } from "./QuickFind";
import type { FolderApi, Hit } from "../../types/folders";
import WorkspaceSidebar, { useDrawerLayout } from "./WorkspaceSidebar";
import { FilePane, FileTabs, isDirty, tabName, type FileTab } from "./FileTabs";
import type { MarkdownMode } from "./RichPreview";

type Props = { root: string; theme: string; api: FolderApi; onBack: () => void };
const join = (dir: string, name: string) => dir ? dir + "/" + name : name;
const parent = (path: string) => path.split("/").slice(0, -1).join("/");
const message = (error: unknown) => String(error).replace(/^Error: Error invoking remote method '[^']+': Error: /, "");

function suggestedTitle(text: string) {
  return (text.match(/^#{1,6}\s+(.+)$/m)?.[1] || text.trim().split("\n")[0] || "New note")
    .replace(/[<>:"/\\|?*#\x00-\x1f]/g, " ").trim().slice(0, 64).replace(/[. ]+$/, "") || "New note";
}

export default function FolderWorkspace({ root, api, theme, onBack }: Props) {
  const drawer = useDrawerLayout();
  const [navigation, setNavigation] = useState(false);
  const [dir, setDir] = useState("");
  const [expanded, setExpanded] = useState(new Set<string>());
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState(new Set<string>());
  const selectionAnchor = useRef("");
  const [canUndoTrash, setCanUndoTrash] = useState(false);
  const [status, setStatus] = useState("");
  const [tabs, setTabs] = useState<FileTab[]>([]);
  const [activeId, setActiveId] = useState(0);
  const [find, setFind] = useState<FindMode>();
  const [renaming, setRenaming] = useState<string>();
  const [menu, setMenu] = useState<{ x: number; y: number; path: string; id?: number; paths?: string[]; image?: { url: string; original: string } }>();
  const [sideId, setSideId] = useState(0);
  const [ratio, setRatio] = useState(50);
  const [jump, setJump] = useState<{ hit: Hit; term: string; outline: boolean }>();
  const history = useRef<{ back: number[]; forward: number[] }>({ back: [], forward: [] });
  const nextId = useRef(0);
  const recent = useRef<number[]>([]);
  const active = tabs.find(tab => tab.id === activeId);
  const { path = "", file, draftName = "", draftDir = "", text = "", view, mode } = active ?? {};
  const dirty = !!active && isDirty(active);
  const unsaved = tabs.filter(isDirty);
  const update = useCallback((id: number, patch: Partial<FileTab>) => {
    setTabs(current => current.map(tab => tab.id === id ? { ...tab, ...patch } : tab));
  }, []);
  const change = useCallback((id: number, value: string) => {
    update(id, { text: value });
    setStatus("");
  }, [update]);
  const setView = (value: FileTab["view"]) => update(activeId, { view: value });
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const tree = useRef<HTMLDivElement>(null);
  const title = root.split(/[\\/]/).pop() || root;
  const editable = file?.kind === "text" && !/\.html?$/i.test(path);
  const canLeave = () => !busy && (!unsaved.length || window.confirm(
    "Discard changes in these tabs? Cancel to keep editing.\n\n" +
    unsaved.map(tab => tab.path || tabName(tab)).join("\n")
  ));

  const refresh = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);
  useEffect(() => { if (!drawer) setNavigation(false); }, [drawer]);
  useEffect(() => {
    let live = true;
    api.canUndoTrash(root).then(value => { if (live) setCanUndoTrash(value); }).catch(err => setStatus(message(err)));
    return () => { live = false; };
  }, [api, root]);
  useEffect(() => {
    setSelection(new Set());
    selectionAnchor.current = "";
  }, [query, expanded]);
  useEffect(() => {
    const element = tree.current;
    if (!element) return;
    const observer = new MutationObserver(() => {
      const visible = new Set(visibleFiles());
      setSelection(current => [...current].some(path => !visible.has(path))
        ? new Set([...current].filter(path => visible.has(path))) : current);
    });
    observer.observe(element, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [drawer]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (busy || unsaved.length) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy, unsaved.length]);

  function toggle(next: string) {
    const folders = new Set(expanded);
    if (folders.has(next)) {
      folders.delete(next);
      setDir(parent(next));
    } else {
      folders.add(next);
      setDir(next);
    }
    setExpanded(folders);
    setQuery("");
  }

  function collapseAll() {
    setExpanded(new Set());
    setDir("");
    setQuery("");
  }

  function select(tab: FileTab, navigating = false) {
    if (busy) return;
    if (tab.id !== activeId && activeId && !navigating) {
      history.current.back = [...history.current.back.slice(-99), activeId];
      history.current.forward = [];
    }
    if (tab.id === sideId) setSideId(activeId);
    recent.current = [tab.id, ...recent.current.filter(id => id !== tab.id)];
    setActiveId(tab.id);
    setDir(tab.path ? parent(tab.path) : tab.draftDir);
    setNavigation(false);
    setMore(false);
    setStatus("");
  }

  function close(tab: FileTab) {
    if (busy || (isDirty(tab) && !window.confirm("Discard changes to " + (tab.path || tabName(tab)) + "? Cancel to keep editing."))) return;
    removeTab(tab);
  }

  function visibleFiles() {
    return Array.from(tree.current?.querySelectorAll<HTMLButtonElement>("[data-file-path]") ?? [])
      .filter(button => button.getClientRects().length).map(button => button.dataset.filePath!);
  }

  function pick(event: React.MouseEvent<HTMLButtonElement>, next: string) {
    const additive = event.ctrlKey || event.metaKey;
    const visible = visibleFiles();
    if (event.shiftKey) {
      const start = visible.indexOf(selectionAnchor.current);
      const end = visible.indexOf(next);
      const range = start < 0 ? [next] : visible.slice(Math.min(start, end), Math.max(start, end) + 1);
      setSelection(new Set([...(additive ? selection : []), ...range]));
      if (start < 0) selectionAnchor.current = next;
    } else if (additive) {
      const selected = new Set(selection);
      if (selected.has(next)) selected.delete(next); else selected.add(next);
      setSelection(selected);
      selectionAnchor.current = next;
    } else {
      setSelection(new Set([next]));
      selectionAnchor.current = next;
      const button = event.currentTarget;
      void open(next).then(() => { if (!drawer) requestAnimationFrame(() => button.focus()); });
    }
  }

  async function trash(next: string | string[]) {
    const paths = typeof next === "string" ? [next] : next;
    if (!paths.length || busy) return;
    setBusy(true);
    setMenu(undefined);
    try {
      const result = await api.trashMany(root, paths, tabs.filter(t => paths.includes(t.path) && isDirty(t)).map(t => t.path));
      setCanUndoTrash(result.canUndo);
      if (!result.paths.length && !result.error) return;
      const removed = new Set(result.paths);
      const remaining = tabs.filter(tab => !removed.has(tab.path));
      setTabs(remaining);
      recent.current = recent.current.filter(id => remaining.some(tab => tab.id === id));
      if (!remaining.some(tab => tab.id === sideId) || removed.has(path)) setSideId(0);
      if (removed.has(path)) setActiveId(recent.current[0] || remaining[0]?.id || 0);
      setSelection(current => new Set([...current].filter(path => !removed.has(path))));
      refresh();
      setStatus((result.paths.length ? `Moved ${result.paths.length} file(s) to Recycle Bin · Undo deletion in navigation` : "") +
        (result.error ? " · " + result.error : ""));
    } catch (err) { setStatus(message(err)); }
    finally { setBusy(false); requestAnimationFrame(() => tree.current?.focus()); }
  }

  async function undoDeletion() {
    if (busy || !canUndoTrash) return;
    setBusy(true);
    try {
      const result = await api.undoTrash(root);
      setCanUndoTrash(result.canUndo);
      refresh();
      setStatus((result.paths.length ? `Restored ${result.paths.length} file(s)` : "") + (result.error ? " · " + result.error : ""));
    } catch (err) { setStatus(message(err)); }
    finally { setBusy(false); requestAnimationFrame(() => tree.current?.focus()); }
  }

  function removeTab(tab: FileTab) {
    if (tab.id === sideId || tabs.length <= 2) setSideId(0);
    const remaining = tabs.filter(item => item.id !== tab.id);
    setTabs(remaining);
    recent.current = recent.current.filter(id => id !== tab.id);
    if (activeId !== tab.id) return;
    const previous = recent.current.map(id => remaining.find(t => t.id === id && t.id !== sideId)).find(Boolean);
    if (previous) select(previous, true);
    else if (remaining.length) { select(remaining[0], true); setSideId(0); }
    else { setActiveId(0); setMore(false); setStatus(""); }
  }

  function addTab(data: Omit<FileTab, "id">, beside = false) {
    const tab = { ...data, id: ++nextId.current };
    setTabs(current => [...current, tab]);
    if (beside && activeId) { setSideId(tab.id); setNavigation(false); }
    else select(tab);
  }

  function newNote(copy = false) {
    if (busy) return;
    addTab({
      draftDir: copy ? parent(path) : dir,
      draftName: copy ? path.split("/").pop()?.replace(/\.[^.]+$/, "") + " copy" : "",
      path: "", text: copy ? text : "", view: "edit", mode: "enhanced",
      file: { kind: "text", text: "", revision: "" }
    });
  }

  async function open(next: string, reload = false, beside = false) {
    if (busy) return;
    const existing = tabs.find(tab => tab.path === next);
    if (existing && !reload) {
      if (beside && activeId && existing.id !== activeId) { setSideId(existing.id); setNavigation(false); }
      else select(existing);
      return;
    }
    if (existing && isDirty(existing) && !window.confirm("Reload and discard changes to " + next + "?")) return;
    setBusy(true);
    setStatus("");
    try {
      const loaded: FileTab["file"] = /\.pdf$/i.test(next) ? { kind: "pdf" }
        : /\.(png|jpg|jpeg|gif|webp)$/i.test(next) ? { kind: "image" } : await api.read(root, next);
      const data = { file: loaded, text: loaded.kind === "text" ? loaded.text : "" };
      if (existing) {
        update(existing.id, data);
        setMore(false);
      } else {
        addTab({
          ...data, path: next, draftDir: "", draftName: "", mode: "enhanced",
          view: /\.html?$/i.test(next) ? "html" : /\.txt$/i.test(next) ? "edit" : "preview"
        }, beside);
      }
    } catch (err) {
      setNavigation(false);
      setJump(undefined);
      setStatus(message(err));
    } finally { setBusy(false); }
  }

  async function save() {
    if (busy || file?.kind !== "text" || !editable) return;
    if (path && !dirty) { setStatus("No unsaved changes"); return; }
    const name = draftName.trim() || suggestedTitle(text);
    if (!path && /[\\/]/.test(name)) { setStatus("Enter a filename without directory separators."); return; }
    const next = path || join(draftDir, /\.(md|html)$/i.test(name) ? name : name + ".md");
    setBusy(true);
    try {
      const revision = await api.save(root, next, text, path ? file.revision : null);
      update(activeId, { path: next, view: /\.html$/i.test(next) ? "html" : view, file: { kind: "text", text, revision } });
      setStatus("Saved");
      setQuery("");
      setDir(parent(next));
      if (!path) {
        const folders = new Set(expanded);
        for (let folder = parent(next); folder; folder = parent(folder)) folders.add(folder);
        setExpanded(folders);
      }
      refresh();
    } catch (err) {
      setStatus(String(err).includes("EEXIST") ? "Name already exists. Choose another filename." : message(err));
    } finally { setBusy(false); }
  }

  // Native edits keep Chromium's undo stack, including actions from a preview.
  function replaceSelection(el: HTMLTextAreaElement, start: number, end: number, value: string) {
    const hidden = el.hidden;
    el.hidden = false;
    el.readOnly = false;
    el.focus();
    el.setSelectionRange(start, end);
    if (!document.execCommand("insertText", false, value)) {
      change(activeId, el.value.slice(0, start) + value + el.value.slice(end));
    }
    el.hidden = hidden;
  }

  async function insert(tab: FileTab, el: HTMLTextAreaElement, images: File[], pastedText = "") {
    const start = el.selectionStart, end = el.selectionEnd;
    const links: string[] = [];
    setBusy(true);
    let failure = "";
    try {
      for (const image of images) {
        const src = await api.asset(root, tab.path ? parent(tab.path) : tab.draftDir, await image.arrayBuffer(), image.type);
        links.push("![Image](" + src + ")");
      }
    } catch (err) { failure = message(err); }
    setBusy(false);
    refresh();
    if (links.length || pastedText) replaceSelection(el, start, end, [pastedText, ...links].filter(Boolean).join("\n"));
    setStatus(failure || "Image saved to assets/");
  }

  async function localize(image: { url: string; original: string }) {
    const editor = document.querySelector<HTMLTextAreaElement>("#pane-" + activeId + " textarea");
    const at = text.indexOf(image.original);
    if (!editor || at < 0 || text.lastIndexOf(image.original) !== at) {
      setStatus("Image URL must occur exactly once in the source.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(image.url, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw Error("Download failed");
      const blob = await response.blob();
      const src = await api.asset(root, parent(path) || draftDir, await blob.arrayBuffer(), blob.type);
      replaceSelection(editor, at, at + image.original.length, src);
      refresh();
      setStatus("Image saved to assets/ · Ctrl+S to save the note");
    } catch { setStatus("Could not save image. Check site permissions, format and folder access."); }
    finally { setBusy(false); }
  }

  function context(event: React.MouseEvent, path: string, id?: number) {
    event.preventDefault();
    if (busy) return;
    const paths = id === undefined ? (selection.has(path) ? [...selection] : [path]) : [path];
    if (id === undefined && !selection.has(path)) { setSelection(new Set([path])); selectionAnchor.current = path; }
    setMenu({ path, id, paths, x: Math.min(event.clientX, innerWidth - 218), y: Math.min(event.clientY, innerHeight - 188) });
  }

  function navigate(direction: "back" | "forward") {
    const list = history.current[direction];
    while (list.length) {
      const id = list.pop();
      const target = tabs.find(t => t.id === id);
      if (target && id !== activeId) {
        history.current[direction === "back" ? "forward" : "back"].push(activeId);
        select(target, true);
        break;
      }
    }
  }

  function choose(hit: Hit, term: string) {
    setFind(undefined);
    if (hit.line) setJump({ hit, term, outline: find === "outline" });
    if (hit.path && hit.path !== path) void open(hit.path);
  }

  useEffect(() => {
    if (!jump || busy || !active || path !== jump.hit.path) return;
    const panel = document.getElementById("pane-" + activeId);
    if (jump.outline && view !== "edit") {
      const heading = Array.from(panel?.querySelectorAll(".preview :is(h1,h2,h3,h4,h5,h6)") ?? [])
        .find(h => h.textContent?.trim() === jump.hit.snippet?.replace(/^\s*#+\s*/, "").trim());
      if (heading) { heading.scrollIntoView({ block: "start" }); setJump(undefined); return; }
    }
    if (view !== "edit" && view !== "split") { update(activeId, { view: "edit" }); return; }
    const editor = panel?.querySelector("textarea");
    if (!editor) return;
    const lines = text.split("\n");
    const n = Math.min(lines.length, jump.hit.line!) - 1;
    const offset = n ? lines.slice(0, n).join("\n").length + 1 : 0;
    const at = jump.outline ? 0 : lines[n].toLowerCase().indexOf(jump.term.toLowerCase());
    const start = offset + Math.max(0, at);
    editor.focus();
    editor.setSelectionRange(start, start + (jump.outline || at < 0 ? lines[n].length : jump.term.length));
    const before = editor.value.slice(0, start);
    const mirror = editor.cloneNode() as HTMLTextAreaElement;
    mirror.style.cssText = "position:absolute;visibility:hidden;height:0;width:" + editor.offsetWidth + "px";
    mirror.value = before + "|";
    editor.after(mirror);
    editor.scrollTop = mirror.scrollHeight - editor.clientHeight / 2;
    mirror.remove();
    setJump(undefined);
  }, [jump, active, activeId, busy, path, text, view, update]);

  function preview() {
    setView(/^\s*(?:<!doctype\s+html\b|<html\b)/i.test(text) ? "html" : "preview");
  }

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.isComposing || busy) return;
      const target = event.target instanceof Element ? event.target : document.activeElement;
      const editing = !!target?.closest("input, textarea, [contenteditable=true]");
      const inNavigation = !!target?.closest(".folder-contents, .file-selection-actions") || !!menu?.paths;
      if (!editing && inNavigation && !find && !renaming) {
        const command = (event.ctrlKey || event.metaKey) && !event.altKey;
        if (command && event.key.toLowerCase() === "z" && !event.shiftKey) {
          event.preventDefault(); setMenu(undefined); if (!event.repeat) void undoDeletion(); return;
        }
        if (command && event.key.toLowerCase() === "a") {
          event.preventDefault(); setSelection(new Set(visibleFiles())); return;
        }
        if (event.key === "Delete" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
          event.preventDefault(); if (!event.repeat) void trash(menu?.paths || [...selection]); return;
        }
        if (event.key === "Escape") { setSelection(new Set()); setMenu(undefined); return; }
      }
      if (event.key === "Escape") setMenu(undefined);
      if (event.altKey && !find && ["ArrowLeft", "ArrowRight"].includes(event.key)) {
        event.preventDefault();
        navigate(event.key === "ArrowLeft" ? "back" : "forward");
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const key = event.key.toLowerCase();
        if (!find && key === "f" && !event.shiftKey && file?.kind === "pdf") {
          event.preventDefault();
          document.querySelector<HTMLInputElement>("#pane-" + activeId + " .pdf-find")?.select();
          return;
        }
        const mode = key === "p" ? "files" : key === "f" ? (event.shiftKey ? "project" : "find") : key === "o" ? "outline" : undefined;
        if (mode && (mode === "files" || mode === "project" || file?.kind === "text")) {
          event.preventDefault(); setNavigation(false); setMenu(undefined); setFind(mode); return;
        }
      }
      if (find) return;
      if (event.key === "Escape") { setNavigation(false); setMore(false); }
      if (navigation || !(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() === "w" && active) {
        event.preventDefault();
        if (!event.repeat) close(active);
        return;
      }
      if (event.key === "Tab" && tabs.length) {
        event.preventDefault();
        const index = tabs.findIndex(tab => tab.id === activeId);
        select(tabs[(index + (event.shiftKey ? -1 : 1) + tabs.length) % tabs.length]);
        return;
      }
      if (event.key.toLowerCase() === "s") { event.preventDefault(); if (!event.repeat) void save(); }
      if (event.key.toLowerCase() === "n") { event.preventDefault(); if (!event.repeat) newNote(); }
      if (event.key === "Enter" && editable && !busy) {
        event.preventDefault();
        if (view === "preview" || view === "html") setView("edit");
        else preview();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  return (
    <div className={"app-shell theme-" + theme}>
      <WorkspaceSidebar drawer={drawer} open={navigation} onClose={() => setNavigation(false)}>
        <button className="back-projects" onClick={() => { if (canLeave()) onBack(); }}>&larr; All projects</button>
        <div className="tree-heading">
          <button className="tree-root" title={root} onClick={() => setDir("")}>{title}</button>
          <button aria-label="Search project" title="Files (Ctrl+P) · Project text (Ctrl+Shift+F)"
            disabled={busy} onClick={() => { setNavigation(false); setFind("files"); }}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
              <circle cx="6.5" cy="6.5" r="5"/><path d="M10 10l4.5 4.5"/>
            </svg>
          </button>
          <button className="new-note-btn" aria-label="New note" title={"New note in " + (dir || title)}
            disabled={busy} onClick={() => newNote()}><TreeIcon type="new" /></button>
          <button aria-label="Refresh" title="Refresh" onClick={refresh}><TreeIcon type="refresh" /></button>
          <button aria-label="Collapse all" title="Collapse all" onClick={collapseAll}><TreeIcon type="collapse" /></button>
        </div>
        <input type="search" className="sidebar-search" placeholder="Filter visible files" value={query}
          onChange={event => { setQuery(event.target.value); if (tree.current) tree.current.scrollTop = 0; }} />
        {(selection.size > 0 || canUndoTrash) && <div className="file-selection-actions">
          {selection.size > 0 && <button disabled={busy} onClick={() => void trash([...selection])}>Delete {selection.size} file(s)…</button>}
          {canUndoTrash && <button disabled={busy} title="Undo the latest deletion (Ctrl+Z in navigation)" onClick={() => void undoDeletion()}>Undo deletion</button>}
        </div>}
        <div className="folder-contents" ref={tree} tabIndex={0} aria-label="Project files">
          <FolderContents api={api} root={root} dir="" expanded={expanded} refresh={revision} query={query}
            selected={path} selection={selection} pick={pick} currentDir={dir} busy={busy} toggle={toggle} menu={context} />
          {query.trim() && <p className="sidebar-empty tree-no-match">No matching files</p>}
        </div>
      </WorkspaceSidebar>
      <main className="workspace">
        <header className="toolbar main-bar">
          {drawer && <button aria-label="Open navigation" onClick={() => setNavigation(true)}>&#9776;</button>}
          {tabs.length ? <FileTabs tabs={tabs} activeId={activeId} root={root} busy={busy} select={select} close={close} menu={(e, tab) => context(e, tab.path, tab.id)} />
            : <strong className="folder-title" title={root}>{title}</strong>}
          {editable && <>
            <div className="view-modes">
              <button aria-pressed={view === "edit"} onClick={() => setView("edit")}>Edit</button>
              <button aria-pressed={view === "split"} onClick={() => setView("split")}>Split</button>
              <button aria-pressed={view === "preview" || view === "html"} onClick={preview}>Preview</button>
            </div>
            <button disabled={busy} onClick={() => void save()}>{dirty ? "Save *" : "Save"}</button>
          </>}
          {file && <button aria-expanded={more} onClick={() => setMore(!more)}>More</button>}
        </header>
        {file && !path && <div className="toolbar draft-name">
          <label htmlFor="draft-filename">Filename</label>
          <input id="draft-filename" className="title-input" value={draftName} disabled={busy}
            placeholder={suggestedTitle(text) + ".md"} onChange={event => update(activeId, { draftName: event.target.value })} />
          {/^\s*(?:<!doctype\s+html\b|<html\b)/i.test(text) && !/\.html$/i.test(draftName) &&
            <button disabled={busy} onClick={() => update(activeId, { draftName: (draftName || suggestedTitle(text.match(/<title>(.*?)<\/title>/i)?.[1] || "Document")).replace(/\.md$/i, "") + ".html" })}>Use .html</button>}
        </div>}
        {more && <section className="toolbar options-bar">
          {editable && <select aria-label="Render as" value={view === "html" ? "html" : mode} onChange={event => {
            if (event.target.value === "html") setView("html");
            else { update(activeId, { mode: event.target.value as MarkdownMode, view: "preview" }); }
          }}>
            <option value="enhanced">MD + Math + Mermaid</option>
            <option value="gfm">GitHub Markdown</option>
            <option value="commonmark">CommonMark</option>
            <option value="html">HTML preview</option>
          </select>}
          {editable && view !== "html" && <form onSubmit={event => {
            event.preventDefault();
            const input = event.currentTarget.querySelector("input")!;
            if (!URL.canParse(input.value)) { setStatus("Enter a valid URL"); return; }
            const source = new URL(input.value);
            if (!["https:", "http:"].includes(source.protocol)) { setStatus("Use an HTTP or HTTPS link"); return; }
            const editor = document.querySelector<HTMLTextAreaElement>("#pane-" + activeId + " textarea")!;
            const link = (text ? "\n\n" : "") + "[Source](<" + source.href + ">)";
            replaceSelection(editor, text.length, text.length, link);
            input.value = "";
          }}>
            <input required type="url" aria-label="Source URL" placeholder="https://…" disabled={busy} />
            <button disabled={busy}>Add source</button>
          </form>}
          {tabs.length > 1 && <select aria-label="Compare with" disabled={busy} value={sideId} onChange={e => setSideId(Number(e.target.value))}>
            <option value={0}>Compare with…</option>
            {tabs.filter(t => t.id !== activeId).map(t => <option key={t.id} value={t.id}>{t.path || tabName(t)}</option>)}
          </select>}
          {path && <button disabled={busy} onClick={() => void open(path, true)}>Reload from disk</button>}
          {path && <button className="danger" disabled={busy} onClick={() => void trash(path)}>Delete file…</button>}
          {path && editable && <button disabled={busy} onClick={() => newNote(true)}>Save a copy</button>}
          {path && /\.html?$/i.test(path) && <button onClick={() => setView(view === "html" ? "edit" : "html")}>
            {view === "html" ? "View source" : "HTML preview"}
          </button>}
        </section>}
        {file && <div onContextMenu={event => {
          const img = event.target;
          if (!busy && editable && img instanceof HTMLImageElement && img.closest(".preview") &&
              !img.closest(".reference") && img.dataset.originalSrc && /^https?:\/\//i.test(img.src)) {
            event.preventDefault();
            setMenu({ x: Math.min(event.clientX, innerWidth - 218), y: Math.min(event.clientY, innerHeight - 60),
              path, image: { url: img.src, original: img.dataset.originalSrc } });
          }
        }} className={"document-deck" + (sideId ? " comparing" : "")}
          style={sideId ? { gridTemplateColumns: "minmax(0," + ratio + "fr) 7px minmax(0," + (100 - ratio) + "fr)" } : undefined}>
          {tabs.map(tab => <FilePane key={tab.id} tab={tab} root={root} active={tab.id === activeId}
            busy={busy} change={change} side={sideId === tab.id} insert={insert}
            swap={() => select(tab)} dismiss={() => setSideId(0)} />)}
          {!!sideId && <div className="compare-handle" role="separator" aria-label="Resize comparison" tabIndex={0}
            aria-orientation="vertical" aria-valuenow={Math.round(ratio)} aria-valuemin={20} aria-valuemax={80}
            onPointerDown={e => { if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={e => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId) || !(e.buttons & 1)) return;
              const rect = e.currentTarget.parentElement!.getBoundingClientRect();
              setRatio(Math.max(20, Math.min(80, (e.clientX - rect.left) * 100 / rect.width)));
            }}
            onKeyDown={e => {
              if (e.key === "ArrowLeft" || e.key === "ArrowRight")
                setRatio(Math.max(20, Math.min(80, ratio + (e.key === "ArrowLeft" ? -5 : 5))));
            }}
            onDoubleClick={() => setRatio(50)} />}
        </div>}
        {!file && <section className="panes folder-empty">
          <h2>{title}</h2>
          <p>Open a document or create a Markdown note in this folder.</p>
          <button disabled={busy} onClick={() => newNote()}>+ New note</button>
        </section>}
        <footer className="workspace-status" role="status" title={status || join(root, path || draftDir || dir)}>
          <span>{busy ? "Working…" : status || path || join(root, file ? draftDir : dir)}</span>
          <span>{dirty ? "Unsaved · Ctrl+S" : editable ? "UTF-8" : file ? "Read only" : ""}</span>
        </footer>
      </main>
      {renaming && <RenameDialog file initial={renaming.split("/").pop()!} close={() => setRenaming(undefined)}
        save={async name => {
          const target = tabs.find(tab => tab.path === renaming);
          if (tabs.some(tab => tab !== target && tab.path === join(parent(renaming), name))) {
            throw new Error("That file is already open.");
          }
          setBusy(true);
          try {
            const next = await api.rename(root, renaming, name);
            if (target) update(target.id, { path: next });
            setSelection(current => new Set([...current].map(path => path === renaming ? next : path)));
            if (selectionAnchor.current === renaming) selectionAnchor.current = next;
            setQuery("");
            refresh();
            setStatus("Renamed · " + next);
          } finally { setBusy(false); }
        }} />}
      {find && <QuickFind key={find} mode={find} switchMode={setFind} api={api} root={root} active={active}
        close={() => setFind(undefined)} choose={choose} />}
      {menu && <div className="context-cover" onClick={() => setMenu(undefined)}
        onContextMenu={e => { e.preventDefault(); setMenu(undefined); }}>
        <div className="file-menu" role="menu" style={{ left: menu.x, top: menu.y }}>
          {menu.image ? <button role="menuitem" autoFocus onClick={() => void localize(menu.image!)}>Save image locally</button> : <>
          {(!menu.paths || menu.paths.length === 1) && <>
          <button role="menuitem" autoFocus disabled={!menu.path} onClick={() => {
            const absolute = root.replace(/[\\/]$/, "") + "\\" + menu.path.replace(/\//g, "\\");
            void navigator.clipboard.writeText(absolute).then(() => setStatus("Path copied"), () => setStatus("Could not copy path"));
          }}>Copy absolute path</button>
          {active && (menu.id ? menu.id !== activeId : menu.path !== path) &&
            <button role="menuitem" onClick={() => {
              if (menu.id) setSideId(menu.id);
              else void open(menu.path, false, true);
            }}>Open to the side</button>}
          {active && tabs.length > 1 && (menu.id === activeId || (!menu.id && menu.path === path)) &&
            <button role="menuitem" onClick={() => {
              const other = tabs.find(t => t.id === sideId) ?? tabs.find(t => t.id === recent.current[1]) ?? tabs.find(t => t.id !== activeId)!;
              select(other); setSideId(activeId);
            }}>Move to the side</button>}
          {menu.path && <button role="menuitem" onClick={() => setRenaming(menu.path)}>Rename…</button>}
          </>}
          {menu.path && <button className="danger" role="menuitem" autoFocus={!!menu.paths && menu.paths.length > 1}
            onClick={() => void trash(menu.paths || menu.path)}>{menu.paths && menu.paths.length > 1 ? `Delete ${menu.paths.length} files…` : "Delete file…"}</button>}
          </>}
        </div>
      </div>}
    </div>
  );
}
