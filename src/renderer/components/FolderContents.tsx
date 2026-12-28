import { useEffect, useState } from "react";
import type { FolderApi, FolderEntry } from "../../types/folders";

type Props = {
  api: FolderApi;
  root: string;
  dir: string;
  expanded: Set<string>;
  refresh: number;
  query: string;
  selected: string;
  selection: Set<string>;
  pick: (event: React.MouseEvent<HTMLButtonElement>, path: string) => void;
  currentDir: string;
  busy: boolean;
  toggle: (dir: string) => void;
  menu: (event: React.MouseEvent, path: string) => void;
};

const icons = {
  image: <><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" /><circle cx="5" cy="6" r="1" /><path d="m2 12 3.5-3 2 2 3-4 4 5" /></>,
  markdown: <><rect x="1" y="3" width="14" height="10" rx="1" /><path d="M3.5 10V6l2 2.5L7.5 6v4M11.5 6v4m-1.5-1.5 1.5 1.5L13 8.5" /></>,
  pdf: <><path d="M3 1.5h6l4 4v9H3zM9 2v4h4" /><path d="M5 12c3-3 3-8 2-6s2 6 4 5-6-2-6 1Z" /></>,
  html: <path d="m5 4-4 4 4 4m6-8 4 4-4 4M9.5 2l-3 12" />,
  text: <path d="M3 1.5h7l3 3v10H3zM5.5 6h5m-5 2.5h5m-5 2.5h3" />,
  arrow: <path d="m6 3 5 5-5 5" />,
  new: <path d="M8 14.5H2.5v-13H9L13 5v2M9 2v4h4M12 9v6m-3-3h6" />,
  refresh: <path d="M14 2v5H9m5 0a6 6 0 1 0-.8 4" />,
  collapse: <path d="M5 2h9v9M2 5h9v9H2zM4.5 9.5h4" />
};

export function TreeIcon({ type }: { type: keyof typeof icons }) {
  return <svg className={"tree-icon icon-" + type} viewBox="0 0 16 16" width="16" height="16"
    fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true">{icons[type]}</svg>;
}

export function iconFor(entry: FolderEntry) {
  if (entry.directory) return "arrow";
  if (/\.(md|markdown)$/i.test(entry.name)) return "markdown";
  if (/\.html?$/i.test(entry.name)) return "html";
  if (/\.pdf$/i.test(entry.name)) return "pdf";
  if (/\.(png|jpe?g|gif|webp)$/i.test(entry.name)) return "image";
  return "text";
}

export default function FolderContents(props: Props) {
  const { api, root, dir, expanded, refresh, query, selected, busy, toggle } = props;
  const [entries, setEntries] = useState<FolderEntry[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api.entries(root, dir).then(next => {
      if (active) { setEntries(next); setError(""); }
    }).catch(err => {
      if (active) setError(String(err));
    });
    return () => { active = false; };
  }, [api, root, dir, refresh]);

  if (error) return <p className="sidebar-empty" title={error}>Cannot open folder</p>;
  if (!entries) return null;
  if (!entries.length) return <p className="sidebar-empty">Empty folder</p>;

  const level = dir ? dir.split("/").length : 0;
  const filter = query.trim().toLowerCase();
  return (
    <ul className="file-tree">
      {entries.map(entry => {
        const next = dir ? dir + "/" + entry.name : entry.name;
        const isOpen = entry.directory && expanded.has(next);
        return (
          <li key={next} className={entry.name.toLowerCase().includes(filter) ? "tree-match" : undefined}>
            <button disabled={busy} title={root + "\\" + next.split("/").join( "\\")}
              style={isOpen && level < 4 ? { position: "sticky", top: level * 23, zIndex: 4 - level } : undefined}
              data-current-folder={entry.directory && props.currentDir === next || undefined}
              aria-expanded={entry.directory ? isOpen : undefined}
              aria-current={selected === next ? "page" : undefined}
              data-file-path={!entry.directory ? next : undefined}
              aria-pressed={!entry.directory ? props.selection.has(next) : undefined}
              onContextMenu={event => { if (!entry.directory) props.menu(event, next); }}
              onClick={event => entry.directory ? toggle(next) : props.pick(event, next)}>
              <TreeIcon type={iconFor(entry)} />
              <span>{entry.name}</span>
            </button>
            {isOpen && <FolderContents {...props} dir={next} />}
          </li>
        );
      })}
    </ul>
  );
}
