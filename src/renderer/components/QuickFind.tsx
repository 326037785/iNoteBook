import { useEffect, useRef, useState } from "react";
import type { FolderApi, Hit } from "../../types/folders";
import type { FileTab } from "./FileTabs";

const modes = { files: "Files", project: "Project text", find: "Find", outline: "Outline" };
export type FindMode = keyof typeof modes;

function localHits(tab: FileTab, query: string, outline: boolean) {
  const hits: Hit[] = [];
  let fence = "";
  for (const [index, line] of tab.text.split("\n").entries()) {
    if (outline) {
      const marker = line.match(/^ {0,3}(\x60{3,}|~{3,})/)?.[1];
      if (marker) {
        if (!fence) fence = marker;
        else if (marker.startsWith(fence)) fence = "";
        continue;
      }
      if (fence || !/^ {0,3}#{1,6}\s/.test(line)) continue;
    }
    const at = line.toLowerCase().indexOf(query.toLowerCase());
    if (at >= 0) hits.push({ path: tab.path, line: index + 1, snippet: line.slice(Math.max(0, at - 35), at + 115) });
    if (hits.length === 100) break;
  }
  return hits;
}

export default function QuickFind({ mode, switchMode, api, root, active, close, choose }: {
  mode: FindMode; switchMode: (mode: FindMode) => void; api: FolderApi; root: string;
  active?: FileTab; close: () => void; choose: (hit: Hit, query: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [index, setIndex] = useState(0);
  const [hint, setHint] = useState("");
  const query = value.trim();
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    el.querySelector("input")?.focus();
    return () => el.close();
  }, []);
  useEffect(() => {
    setIndex(0);
    setHits([]);
    setHint("");
    if (!query && (mode === "find" || mode === "project")) { setHint("Type to search"); return; }
    if (mode === "find" || mode === "outline") {
      if (active) setHits(localHits(active, query, mode === "outline"));
      return;
    }
    let live = true;
    setHint("Searching…");
    const timer = setTimeout(() => {
      api.search(root, mode === "files" ? query.replace(/\\/g, "/") : query, mode === "project")
        .then(results => { if (live) { setHits(results); setHint(""); } })
        .catch(() => { if (live) setHint("Cannot search this folder"); });
    }, 150);
    return () => { live = false; clearTimeout(timer); void api.search(root, null, false).catch(() => {}); };
  }, [query, mode, root, api, active]);
  useEffect(() => { dialog.current?.querySelector(".chosen")?.scrollIntoView({ block: "nearest" }); }, [index]);
  return <dialog ref={dialog} className="quick-find" aria-label="Search" onCancel={close}
    onClick={e => { if (e.target === dialog.current) close(); }}
    onKeyDown={e => {
      if (e.nativeEvent.isComposing || !hits.length || e.target instanceof HTMLButtonElement) return;
      if (e.key === "Enter") { e.preventDefault(); choose(hits[index], query); }
      if (["ArrowUp", "ArrowDown"].includes(e.key)) {
        e.preventDefault();
        setIndex((index + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length);
      }
    }}>
    <div>
      <nav>{(Object.keys(modes) as FindMode[]).map(key => <button key={key} aria-pressed={mode === key}
        disabled={(key === "outline" || key === "find") && active?.file.kind !== "text"}
        onClick={() => switchMode(key)}>{modes[key]}</button>)}
        <button aria-label="Close search" onClick={close}>×</button></nav>
      <input type="search" aria-label="Search query" placeholder={mode === "project" ? "Search saved Markdown and TXT files" : modes[mode]}
        value={value} onChange={e => setValue(e.target.value)} />
      <div className="hits">
        {hits.map((hit, n) => <button key={n} className={index === n ? "chosen" : ""}
          onClick={() => choose(hit, query)}>
          {hit.path || "Untitled"}{hit.line && " · " + hit.line}
          {hit.snippet && <small>{hit.snippet}</small>}
        </button>)}
        <small>{hint || (!hits.length ? "No matches" : hits.length === 100 ? "First 100 matches · Refine your search" : "")}</small>
      </div>
    </div>
  </dialog>;
}
