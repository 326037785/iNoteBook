import { useState } from "react";
import type { ProjectSummary } from "../../types/note";

type ProjectHomeProps = {
  projects: ProjectSummary[];
  onOpen: (id: number) => void;
  folders: string[];
  onFolder: (root: string) => void;
  onForget: (root: string) => Promise<void>;
  onCreate: (title?: string) => Promise<void>;
  onRename: (project: ProjectSummary, title: string) => Promise<void>;
  onDelete: (project: ProjectSummary) => Promise<void>;
};

export default function ProjectHome({ projects, folders, onFolder, onForget, onOpen, onCreate, onRename, onDelete }: ProjectHomeProps) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<ProjectSummary | "new" | null>(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const directories = folders.filter(root => root.toLowerCase().includes(query.trim().toLowerCase()));
  const matches = projects.filter(p => p.title.toLowerCase().includes(query.trim().toLowerCase()));

  async function apply(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
      setEditing(null);
      setQuery("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="project-home">
      <div className="home-brand">iNoteBook</div>
      <header>
        <h1>Projects <small>{projects.length + folders.length}</small></h1>
        <input type="search" aria-label="Find project" placeholder="Find project" value={query}
          onChange={e => setQuery(e.target.value)} />
        <button disabled={busy} onClick={() => void apply(() => onCreate())}>Open Folder</button>
        <button className="home-primary" disabled={busy} onClick={() => { setEditing("new"); setTitle(""); }}>+ New project</button>
      </header>
      {editing && (
        <form onSubmit={e => {
          e.preventDefault();
          if (title.trim()) void apply(() => editing === "new" ? onCreate(title.trim()) : onRename(editing, title.trim()));
        }}>
          <label htmlFor="project-title">{editing === "new" ? "New project" : "Rename project"}</label>
          <input id="project-title" key={editing === "new" ? "new" : editing.id} value={title} autoFocus
            onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === "Escape") setEditing(null); }} />
          <button className="home-primary" disabled={busy || !title.trim()}>{editing === "new" ? "Create" : "Save"}</button>
          <button type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="project-grid">
        {directories.map(root => (
          <article key={root}>
            <button className="project-open" disabled={busy} onClick={() => onFolder(root)}>
              <strong>{root.split(/[\\/]/).pop() || root}</strong>
              <span>{root}</span>
            </button>
            <footer>
              <small>Folder</small>
              <button disabled={busy} onClick={() => void apply(() => onForget(root))}>Remove</button>
            </footer>
          </article>
        ))}
        {matches.map(p => (
          <article key={p.id}>
            <button className="project-open" disabled={busy} onClick={() => onOpen(p.id)}>
              <strong>{p.title}</strong>
              <span>SQLite &middot; {p.noteCount} {p.noteCount === 1 ? "note" : "notes"} · {p.sourceCount} {p.sourceCount === 1 ? "source" : "sources"}</span>
            </button>
            <footer>
              <time dateTime={p.updatedAt}>{new Date(p.updatedAt).toLocaleDateString()}</time>
              <button disabled={busy} onClick={() => { setEditing(p); setTitle(p.title); }}>Rename</button>
              <button disabled={busy || projects.length <= 1} onClick={() => void apply(() => onDelete(p))}>Delete</button>
            </footer>
          </article>
        ))}
      </div>
      {!directories.length && !matches.length && <p>No matching project.</p>}
    </main>
  );
}
