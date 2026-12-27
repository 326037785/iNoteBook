import { useEffect, useRef, useState } from "react";
import type { FolderApi, FolderEntry } from "../../types/folders";

type Props = {
  api: FolderApi;
  root: string;
  dir: string;
  entries: FolderEntry[];
  query: string;
  selected: string;
  busy: boolean;
  browse: (dir: string) => void;
  open: (path: string) => void;
};

function Thumbnail({ api, root, path }: Pick<Props, "api" | "root"> & { path: string }) {
  const frame = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState("");

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    let request = 0;
    const observer = new IntersectionObserver(([entry]) => {
      const id = ++request;
      if (!entry.isIntersecting) {
        setUrl("");
        return;
      }
      api.read(root, path).then(file => {
        if (id === request && file.kind === "image") setUrl(file.url);
      }).catch(error => console.warn("[thumbnail]", path, error));
    }, { root: element.closest(".folder-contents"), rootMargin: "100px 0px" });
    observer.observe(element);
    return () => { request++; observer.disconnect(); };
  }, [api, root, path]);

  return <span className="thumbnail" ref={frame} aria-hidden="true">
    {url ? <img src={url} alt="" decoding="async" /> : path.split(".").pop()?.toUpperCase()}
  </span>;
}

const isImage = (entry: FolderEntry) => !entry.directory && /\.(png|jpe?g|gif|webp)$/i.test(entry.name);

export default function FolderContents({ api, root, dir, entries, query, selected, busy, browse, open }: Props) {
  const [expanded, setExpanded] = useState<boolean | null>(null);
  const [grid, setGrid] = useState(true);
  const scroll = useRef<HTMLDivElement>(null);
  const filter = query.trim().toLowerCase();
  const visible = entries.filter(entry => entry.name.toLowerCase().includes(filter));
  const documents = visible.filter(entry => !isImage(entry));
  const images = visible.filter(isImage);
  const showImages = expanded ?? (!documents.length || !!filter);

  useEffect(() => {
    setExpanded(null);
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [filter]);

  function item(entry: FolderEntry, thumbnail = false) {
    const next = dir ? dir + "/" + entry.name : entry.name;
    return <li key={next}>
      <button disabled={busy} title={entry.name} aria-current={selected === next ? "page" : undefined}
        onClick={() => entry.directory ? browse(next) : open(next)}>
        {thumbnail && <Thumbnail api={api} root={root} path={next} />}
        <span>{entry.directory ? "▸ " + entry.name + "/" : entry.name}</span>
      </button>
    </li>;
  }

  return <div className="folder-contents" ref={scroll}>
    {documents.length > 0 && <ul className="folder-list">{documents.map(entry => item(entry))}</ul>}
    {images.length > 0 && <>
      <div className="image-group">
        <button aria-expanded={showImages} onClick={() => setExpanded(!showImages)}>
          {showImages ? "▾" : "▸"} Images ({images.length})
        </button>
        {showImages && <button onClick={() => setGrid(!grid)}>{grid ? "List" : "Grid"}</button>}
      </div>
      {showImages && <ul className={grid ? "folder-list image-grid" : "folder-list"}>
        {images.map(entry => item(entry, grid))}
      </ul>}
    </>}
    {!visible.length && <p className="sidebar-empty">No matching documents.</p>}
  </div>;
}
