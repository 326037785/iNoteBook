import { useCallback, useEffect, useRef, useState } from "react";
import type { FolderApi, FolderEntry, FolderFile } from "../../types/folders";
import { pasteMarkdown } from "../markdown";
import WorkspaceSidebar, { useDrawerLayout } from "./WorkspaceSidebar";
import HtmlPreview, { htmlDocument } from "./HtmlPreview";
import RichPreview, { type MarkdownMode } from "./RichPreview";
import PdfSourceViewer from "./PdfSourceViewer";

type Props = { root: string; theme: string; api: FolderApi; onBack: () => void };
type View = "edit" | "split" | "preview" | "html";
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
  const [entries, setEntries] = useState<FolderEntry[]>([]);
  const [query, setQuery] = useState("");
  const [path, setPath] = useState("");
  const [file, setFile] = useState<FolderFile | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftDir, setDraftDir] = useState("");
  const [text, setText] = useState("");
  const [view, setView] = useState<View>("edit");
  const [mode, setMode] = useState<MarkdownMode>("enhanced");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const listing = useRef(0);
  const editor = useRef<HTMLTextAreaElement>(null);
  const title = root.split(/[\\/]/).pop() || root;
  const editable = file?.kind === "text" && !/\.html?$/i.test(path);
  const dirty = file?.kind === "text" && (text !== file.text || (!path && !!draftName));
  const canLeave = () => !busy && (!dirty || window.confirm("Discard unsaved changes? Cancel to keep editing."));
  const visible = entries.filter(entry => entry.name.toLowerCase().includes(query.trim().toLowerCase()));

  const refresh = useCallback(async () => {
    const id = ++listing.current;
    try {
      const next = await api.entries(root, dir);
      if (listing.current === id) setEntries(next);
    } catch (err) {
      if (listing.current === id) { setEntries([]); setStatus(message(err)); }
    }
  }, [api, root, dir]);

  useEffect(() => {
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { window.removeEventListener("focus", refresh); listing.current++; };
  }, [refresh]);
  useEffect(() => { if (!drawer) setNavigation(false); }, [drawer]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (busy || dirty) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy, dirty]);

  function browse(next: string) {
    setEntries([]);
    setStatus("");
    setQuery("");
    setDir(next);
  }

  function newNote(copy = false) {
    if (busy || (!copy && !canLeave())) return;
    setDraftDir(copy ? parent(path) : dir);
    setDraftName(copy ? path.split("/").pop()?.replace(/\.[^.]+$/, "") + " copy" : "");
    setPath("");
    setFile({ kind: "text", text: "", revision: "" });
    if (!copy) setText("");
    setView("edit");
    setNavigation(false);
    setMore(false);
    setStatus("");
    requestAnimationFrame(() => editor.current?.focus());
  }

  async function open(next: string) {
    if (!canLeave()) return;
    setBusy(true);
    setStatus("");
    try {
      const loaded = await api.read(root, next);
      setFile(loaded);
      setPath(next);
      setText(loaded.kind === "text" ? loaded.text : "");
      setView(/\.html?$/i.test(next) ? "html" : /\.txt$/i.test(next) ? "edit" : "preview");
      setMore(false);
      setNavigation(false);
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
      setPath(next);
      setFile({ kind: "text", text, revision });
      setStatus("Saved");
      setQuery("");
      if (parent(next) !== dir) browse(parent(next));
      else await refresh();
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
      if (event.key.toLowerCase() === "s") { event.preventDefault(); if (!event.repeat) void save(); }
      if (event.key.toLowerCase() === "n") { event.preventDefault(); if (!event.repeat) newNote(); }
      if (event.key === "Enter" && editable) {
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
        <h1 title={root}>{title}</h1>
        <button className="new-note-btn" disabled={busy} onClick={() => newNote()}>+ New note</button>
        <div className="folder-location">
          {dir && <button onClick={() => browse(parent(dir))} aria-label="Parent folder">&uarr;</button>}
          <span title={dir || root}>{dir || "Files"}</span>
          <button aria-label="Refresh" onClick={() => void refresh()}>&#8635;</button>
        </div>
        <input type="search" className="sidebar-search" placeholder="Filter this folder" value={query}
          onChange={event => setQuery(event.target.value)} />
        <ul className="folder-list">
          {visible.map(entry => {
            const next = join(dir, entry.name);
            return <li key={next}>
              <button disabled={busy} title={entry.name} aria-current={path === next ? "page" : undefined}
                onClick={() => entry.directory ? browse(next) : void open(next)}>
                {entry.directory ? "▸ " + entry.name + "/" : entry.name}
              </button>
            </li>;
          })}
          {!visible.length && <li className="sidebar-empty">No matching documents.</li>}
        </ul>
      </WorkspaceSidebar>
      <main className="workspace">
        <header className="toolbar main-bar">
          {drawer && <button aria-label="Open navigation" onClick={() => setNavigation(true)}>&#9776;</button>}
          {file && !path
            ? <input className="title-input" aria-label="Filename" value={draftName} disabled={busy}
                placeholder={suggestedTitle(text) + ".md"} onChange={event => setDraftName(event.target.value)} />
            : <strong className="folder-title" title={path || root}>{path || title}</strong>}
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
        {more && <section className="toolbar options-bar">
          {editable && <select aria-label="Render as" value={view === "html" ? "html" : mode} onChange={event => {
            if (event.target.value === "html") setView("html");
            else { setMode(event.target.value as MarkdownMode); setView("preview"); }
          }}>
            <option value="enhanced">MD + Math + Mermaid</option>
            <option value="gfm">GitHub Markdown</option>
            <option value="commonmark">CommonMark</option>
            <option value="html">HTML preview</option>
          </select>}
          {path && <button disabled={busy} onClick={() => void open(path)}>Reload from disk</button>}
          {path && editable && <button disabled={busy} onClick={() => newNote(true)}>Save a copy</button>}
          {path && /\.html?$/i.test(path) && <button onClick={() => setView(view === "html" ? "edit" : "html")}>
            {view === "html" ? "View source" : "HTML preview"}
          </button>}
        </section>}
        <section className={"panes " + (view === "split" ? "split" : "")}>
          {!file ? <div className="folder-empty">
            <h2>{title}</h2>
            <p>Open a document or create a Markdown note in this folder.</p>
            <button disabled={busy} onClick={() => newNote()}>+ New note</button>
          </div> : file.kind === "pdf" ? <PdfSourceViewer key={path} title={path} fileData={file.data} />
            : file.kind === "image" ? <img className="folder-image" src={file.url} alt={path} />
            : view === "html" ? <HtmlPreview key={path} html={htmlDocument(text)} />
            : <>
              {view !== "preview" && <textarea ref={editor} className="editor" value={text} readOnly={!editable || busy}
                onChange={event => setText(event.target.value)} onPaste={editable ? pasteMarkdown : undefined}
                placeholder="Write or paste Markdown here" />}
              {view !== "edit" && <RichPreview markdown={text} mode={mode} imageRoot={root} imageDir={path ? parent(path) : draftDir} />}
            </>}
        </section>
        <footer className="workspace-status" role="status" title={status}>
          <span>{busy ? "Working…" : status || (path ? root : join(root, file ? draftDir : dir))}</span>
          <span>{dirty ? "Unsaved · Ctrl+S" : editable ? "UTF-8" : file ? "Read only" : ""}</span>
        </footer>
      </main>
    </div>
  );
}
