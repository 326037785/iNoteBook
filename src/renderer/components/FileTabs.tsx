import { memo, useLayoutEffect, useRef } from "react";
import type { FolderFile } from "../../types/folders";
import { pasteMarkdown } from "../markdown";
import { iconFor, TreeIcon } from "./FolderContents";
import HtmlPreview, { htmlDocument } from "./HtmlPreview";
import RichPreview, { type MarkdownMode } from "./RichPreview";
import PdfSourceViewer from "./PdfSourceViewer";

const TabPreview = memo(RichPreview);

export type FileTab = {
  id: number;
  file: FolderFile;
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
  close: (tab: FileTab) => void;
};

export function FileTabs({ tabs, activeId, root, busy, select, close }: TabProps) {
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

// Keep each editor mounted so Chromium retains its selection, undo history and scroll position.
export const FilePane = memo(function FilePane({ tab, root, active, busy, change }: {
  tab: FileTab; root: string; active: boolean; busy: boolean; change: (id: number, text: string) => void;
}) {
  const { path, file, text, view, mode, draftDir } = tab;
  const editable = !/\.html?$/i.test(path);
  const editor = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (active && editable) editor.current?.focus({ preventScroll: true });
  }, [active, editable, view]);
  return (
    <section role="tabpanel" id={"pane-" + tab.id} aria-label={tabName(tab)} hidden={!active}
      className={"panes " + (view === "split" ? "split" : "")}>
      {file.kind === "pdf" ? <PdfSourceViewer title={path} fileData={file.data} />
        : file.kind === "image" ? <img className="folder-image" src={file.url} alt={path} />
        : view === "html" ? <HtmlPreview html={htmlDocument(text)} />
        : <>
          {view !== "preview" && <textarea ref={editor} className="editor" value={text} readOnly={!editable || busy}
            onChange={event => change(tab.id, event.target.value)} onPaste={editable ? pasteMarkdown : undefined}
            placeholder="Write or paste Markdown here" />}
          {view !== "edit" && <TabPreview markdown={text} mode={mode} imageRoot={root}
            imageDir={path ? path.split("/").slice(0, -1).join("/") : draftDir} />}
        </>}
    </section>
  );
});
