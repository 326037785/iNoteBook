import FolderContents, { TreeIcon } from "./FolderContents";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FolderApi } from "../../types/folders";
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
  const [status, setStatus] = useState("");
  const [tabs, setTabs] = useState<FileTab[]>([]);
  const [activeId, setActiveId] = useState(0);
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

  function select(tab: FileTab) {
    if (busy) return;
    recent.current = [tab.id, ...recent.current.filter(id => id !== tab.id)];
    setActiveId(tab.id);
    setDir(tab.path ? parent(tab.path) : tab.draftDir);
    setNavigation(false);
    setMore(false);
    setStatus("");
  }

  function close(tab: FileTab) {
    if (busy || (isDirty(tab) && !window.confirm("Discard changes to " + (tab.path || tabName(tab)) + "? Cancel to keep editing."))) return;
    const remaining = tabs.filter(item => item.id !== tab.id);
    setTabs(remaining);
    recent.current = recent.current.filter(id => id !== tab.id);
    if (activeId !== tab.id) return;
    const previous = remaining.find(item => item.id === recent.current[0]);
    if (previous) select(previous);
    else { setActiveId(0); setMore(false); setStatus(""); }
  }

  function addTab(data: Omit<FileTab, "id">) {
    const tab = { ...data, id: ++nextId.current };
    setTabs(current => [...current, tab]);
    select(tab);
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

  async function open(next: string, reload = false) {
    if (busy) return;
    const existing = tabs.find(tab => tab.path === next);
    if (existing && !reload) { select(existing); return; }
    if (existing && isDirty(existing) && !window.confirm("Reload and discard changes to " + next + "?")) return;
    setBusy(true);
    setStatus("");
    try {
      const loaded = await api.read(root, next);
      const data = { file: loaded, text: loaded.kind === "text" ? loaded.text : "" };
      if (existing) {
        update(existing.id, data);
        setMore(false);
      } else {
        addTab({
          ...data, path: next, draftDir: "", draftName: "", mode: "enhanced",
          view: /\.html?$/i.test(next) ? "html" : /\.txt$/i.test(next) ? "edit" : "preview"
        });
      }
    } catch (err) {
      setNavigation(false);
      setStatus(message(err));
    } finally { setBusy(false); }
  }

  async function save() {
    if (busy || file?.kind !== "text" || !editable) return;
    if (path && !dirty) { setStatus("No unsaved changes"); return; }
    const name = draftName.trim() || suggestedTitle(text);
    if (!path && /[\\/]/.test(name)) { setStatus("Enter a filename without directory separators."); return; }
    const next = path || join(draftDir, /\.md$/i.test(name) ? name : name + ".md");
    setBusy(true);
    try {
      const revision = await api.save(root, next, text, path ? file.revision : null);
      update(activeId, { path: next, file: { kind: "text", text, revision } });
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

  function preview() {
    setView(/^\s*(?:<!doctype\s+html\b|<html\b)/i.test(text) ? "html" : "preview");
  }

  useEffect(() => {
    function key(event: KeyboardEvent) {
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
          <button className="new-note-btn" aria-label="New note" title={"New note in " + (dir || title)}
            disabled={busy} onClick={() => newNote()}><TreeIcon type="new" /></button>
          <button aria-label="Refresh" title="Refresh" onClick={refresh}><TreeIcon type="refresh" /></button>
          <button aria-label="Collapse all" title="Collapse all" onClick={collapseAll}><TreeIcon type="collapse" /></button>
        </div>
        <input type="search" className="sidebar-search" placeholder="Filter visible files" value={query}
          onChange={event => { setQuery(event.target.value); if (tree.current) tree.current.scrollTop = 0; }} />
        <div className="folder-contents" ref={tree}>
          <FolderContents api={api} root={root} dir="" expanded={expanded} refresh={revision} query={query}
            selected={path} currentDir={dir} busy={busy} toggle={toggle} open={open} />
          {query.trim() && <p className="sidebar-empty tree-no-match">No matching files</p>}
        </div>
      </WorkspaceSidebar>
      <main className="workspace">
        <header className="toolbar main-bar">
          {drawer && <button aria-label="Open navigation" onClick={() => setNavigation(true)}>&#9776;</button>}
          {tabs.length ? <FileTabs tabs={tabs} activeId={activeId} root={root} busy={busy} select={select} close={close} />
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
          {path && <button disabled={busy} onClick={() => void open(path, true)}>Reload from disk</button>}
          {path && editable && <button disabled={busy} onClick={() => newNote(true)}>Save a copy</button>}
          {path && /\.html?$/i.test(path) && <button onClick={() => setView(view === "html" ? "edit" : "html")}>
            {view === "html" ? "View source" : "HTML preview"}
          </button>}
        </section>}
        {tabs.map(tab => <FilePane key={tab.id} tab={tab} root={root} active={tab.id === activeId}
          busy={busy && activeId === tab.id} change={change} />)}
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
    </div>
  );
}
