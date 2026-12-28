import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FolderFile } from "../../types/folders";
import { pasteMarkdown } from "../markdown";
import { iconFor, TreeIcon } from "./FolderContents";
import HtmlPreview, { htmlDocument } from "./HtmlPreview";
import RichPreview, { type MarkdownMode } from "./RichPreview";
import PdfSourceViewer from "./PdfSourceViewer";

const TabPreview = memo(RichPreview);

export type FileTab = {
  id: number;
  file: Extract<FolderFile, { kind: "text" }> | { kind: "pdf" | "image" };
  path: string;
  draftDir: string;
  draftName: string;
  text: string;
  mode: MarkdownMode;
  view: "edit" | "split" | "preview" | "html";
};

export function isDirty(tab: FileTab) {
  return tab.file.kind === "text" && (tab.text !== tab.file.text || (!tab.path && !!tab.draftName));
}

export function tabName(tab: FileTab) {
  return tab.path.split("/").pop() || tab.draftName.trim() || "Untitled " + tab.id;
}

type TabProps = {
  tabs: FileTab[];
  activeId: number;
  root: string;
  busy: boolean;
  select: (tab: FileTab) => void;
  menu: (event: React.MouseEvent, tab: FileTab) => void;
  close: (tab: FileTab) => void;
};

export function FileTabs({ tabs, activeId, root, busy, select, close, menu }: TabProps) {
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = bar.current!;
    const reveal = () => element.querySelector(".current-tab")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(element);
    const current = element.querySelector(".current-tab");
    if (current) observer.observe(current);
    return () => observer.disconnect();
  }, [activeId, tabs.length]);

  return (
    <div ref={bar} className="file-tabs" role="tablist" aria-label="Open files"
      onWheel={event => {
        if (!event.ctrlKey && !event.deltaX) event.currentTarget.scrollLeft += event.deltaY;
      }}>
      {tabs.map((tab, index) => {
        const name = tabName(tab);
        const active = activeId === tab.id;
        const dirty = isDirty(tab);
        const duplicate = tabs.some(other => other !== tab && tabName(other) === name);
        const folder = tab.path ? tab.path.split("/").slice(0, -1).join("/") : tab.draftDir;
        const full = [root, folder, name].filter(Boolean).join("/").split("/").join( "\\");
        const dot = tab.path ? name.lastIndexOf(".") : -1;
        return (
          <div key={tab.id} className={"file-tab" + (active ? " current-tab" : "")} title={full}
            onContextMenu={event => menu(event, tab)}
            onAuxClick={event => { if (event.button === 1) close(tab); }}>
            <button role="tab" aria-selected={active} aria-controls={"pane-" + tab.id}
              aria-label={name + (duplicate ? " · " + (folder || "/") : "") + (dirty ? " · Unsaved" : "")}
              tabIndex={active ? 0 : -1} disabled={busy} onClick={() => select(tab)}
              onKeyDown={event => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                const next = (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
                select(tabs[next]);
                bar.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next].focus();
              }}>
              <TreeIcon type={iconFor({ directory: false, name: tab.path || "draft.md" })} />
              <span className="tab-basename">{dot > 0 ? name.slice(0, dot) : name}</span>
              {dot > 0 && <span>{name.slice(dot)}</span>}
              {duplicate && <small>{folder || "/"}</small>}
            </button>
            <button className={"tab-close" + (dirty ? " unsaved" : "")} aria-label={"Close " + name}
              title={dirty ? "Unsaved changes · Close" : "Close (Ctrl+W)"} disabled={busy} onClick={() => close(tab)} />
          </div>
        );
      })}
    </div>
  );
}

// Keep binary buffers inside the disposable viewer, never in tab history.
function ImageViewer({ root, tab }: { root: string; tab: FileTab }) {
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    let url = "";
    setError(""); setSrc("");
    window.iNoteBook!.folders.read(root, tab.path).then(file => {
      if (!live) return;
      if (file.kind === "image") {
        url = URL.createObjectURL(new Blob([file.data], { type: file.mime }));
        setSrc(url);
      }
    }).catch(err => { if (live) setError(String(err)); });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [root, tab.path, tab.file]);
  if (src) return <img className="folder-image" src={src} alt={tab.path} />;
  return <p>{error || "Loading…"}</p>;
}

export const FilePane = memo(function FilePane({ tab, root, active, side, busy, change, insert, swap, dismiss }: {
  tab: FileTab; root: string; active: boolean; side: boolean; busy: boolean;
  change: (id: number, text: string) => void;
  insert: (tab: FileTab, el: HTMLTextAreaElement, images: File[], text?: string) => void;
  swap: () => void; dismiss: () => void;
}) {
  const { path, file, text, view, mode, draftDir } = tab;
  const editable = !/\.html?$/i.test(path);
  const editor = useRef<HTMLTextAreaElement>(null);
  const panel = useRef<HTMLElement>(null);
  const position = useRef({ page: 1, scale: 1.15 });
  const top = useRef(0);
  const visible = active || side;
  const [warm, setWarm] = useState(true);
  useEffect(() => {
    if (visible) { setWarm(true); return; }
    const timer = setTimeout(() => setWarm(false), 15000);
    return () => clearTimeout(timer);
  }, [visible]);
  const mounted = visible || warm;
  useLayoutEffect(() => {
    if (active && editable && (view === "edit" || view === "split")) editor.current?.focus({ preventScroll: true });
    const preview = panel.current?.querySelector(".preview");
    if (visible && preview) preview.scrollTop = top.current;
  }, [active, side, editable, view, visible]);
  function images(files: FileList) {
    return Array.from(files).filter(f => /^image\/(png|jpeg|gif|webp)$/.test(f.type));
  }
  const html = view === "html" || (side && !editable);
  const showEditor = !side && (view === "edit" || view === "split");
  return (
    <section ref={panel} role="tabpanel" id={"pane-" + tab.id} aria-label={tabName(tab)} hidden={!visible}
      className={"document-pane" + (side ? " reference" : "")}
      onScrollCapture={e => {
        const el = e.target as HTMLElement;
        if (visible && el.classList.contains("preview")) top.current = el.scrollTop;
      }}>
      {side && <div className="reference-bar">
        <strong title={path}>{tabName(tab)}</strong>
        <button disabled={busy} onClick={swap}>Swap</button>
        <button aria-label="Close reference" onClick={dismiss}>×</button>
      </div>}
      <div className={"panes " + (!side && view === "split" ? "split" : "")}>
        {file.kind === "pdf" ? visible && <PdfSourceViewer root={root} title={path} reload={file} position={position.current} />
          : file.kind === "image" ? mounted && <ImageViewer root={root} tab={tab} />
          : <>
            <textarea hidden={!showEditor} ref={editor} className="editor" value={text} readOnly={!editable || busy}
              onChange={event => change(tab.id, event.target.value)}
              onPaste={event => {
                if (!editable || busy) return;
                let files = images(event.clipboardData.files);
                if (!files.length) {
                  files = Array.from(event.clipboardData.items)
                    .map(item => item.kind === "file" ? item.getAsFile() : null)
                    .filter((file): file is File => !!file && /^image\/(png|jpeg|gif|webp)$/.test(file.type));
                }
                if (files.length) {
                  event.preventDefault();
                  insert(tab, event.currentTarget, files, event.clipboardData.getData("text/plain"));
                } else pasteMarkdown(event);
              }}
              onDragOver={event => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
              onDrop={event => {
                if (!event.dataTransfer.files.length) return;
                event.preventDefault();
                const files = images(event.dataTransfer.files);
                if (editable && !busy && files.length) insert(tab, event.currentTarget, files);
              }}
              placeholder="Write or paste Markdown here" />
            {mounted && (html ? <HtmlPreview html={htmlDocument(text)} />
              : (side || view !== "edit") && <TabPreview markdown={text} mode={mode} imageRoot={root}
                imageDir={path ? path.split("/").slice(0, -1).join("/") : draftDir} />)}
          </>}
      </div>
    </section>
  );
});
