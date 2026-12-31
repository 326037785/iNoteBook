import { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy, RenderTask, TextLayer } from "pdfjs-dist";
import type { PdfChunk } from "../../types/folders";

type PdfSourceViewerProps = {
  position?: { page: number; scale: number };
  sourceId?: number;
  root?: string;
  reload?: object;
  title: string;
  onOpenOriginal?: () => void;
};

const chunkSize = 256 * 1024;
type Read = (begin: number, end: number, version?: string) => Promise<PdfChunk>;

// PDF.js can combine adjacent ranges. Bound each individual IPC message.
async function readRange(read: Read, begin: number, end: number, version: string, signal: AbortSignal) {
  const data = end - begin > 1024 * 1024 ? new Uint8Array(end - begin) : null;
  for (let pos = begin; pos < end; pos += 1024 * 1024) {
    signal.throwIfAborted();
    const part = await read(pos, Math.min(end, pos + 1024 * 1024), version);
    if (!data) return new Uint8Array(part.data);
    data.set(new Uint8Array(part.data), pos - begin);
  }
  return data!;
}

function pageMatches(layer: HTMLElement, query: string) {
  const nodes = Array.from(layer.querySelectorAll('span[role="presentation"]'))
    .map(span => span.firstChild).filter((node): node is Text => node instanceof Text);
  const text = nodes.map(node => node.data).join("").toLowerCase();
  const ranges: Range[] = [];
  let i = 0, offset = 0;
  function locate(index: number) {
    while (i < nodes.length - 1 && offset + nodes[i].length < index) offset += nodes[i++].length;
    return Math.min(nodes[i].length, index - offset);
  }
  for (let at = text.indexOf(query); at >= 0; at = text.indexOf(query, at + query.length)) {
    const range = new Range();
    const start = locate(at);
    range.setStart(nodes[i], start);
    const end = locate(at + query.length);
    range.setEnd(nodes[i], end);
    ranges.push(range);
  }
  return ranges;
}

export default function PdfSourceViewer({ position, sourceId, root, reload, title, onOpenOriginal }: PdfSourceViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [pageNumber, setPageNumber] = useState(position?.page ?? 1);
  const [scale, setScale] = useState(position?.scale ?? 1.15);
  const viewer = useRef<HTMLDivElement>(null);
  const zoom = useCallback((step: number) => {
    setScale(current => step === 0 ? 1.15 : Math.max(0.6, Math.min(2.4, +(current + step * 0.15).toFixed(2))));
  }, []);
  useEffect(() => {
    const element = viewer.current!;
    const onZoom = (event: Event) => zoom((event as CustomEvent<number>).detail);
    element.addEventListener("pdfzoom", onZoom);
    return () => element.removeEventListener("pdfzoom", onZoom);
  }, [zoom]);
  const [status, setStatus] = useState("Loading PDF…");
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Range[]>([]);
  const [index, setIndex] = useState(0);
  const pageCount = pdf?.numPages ?? 0;
  const path = root ? title : "";

  useEffect(() => {
    if (position && pdf) { position.page = pageNumber; position.scale = scale; }
  }, [position, pdf, pageNumber, scale]);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    let task: PDFDocumentLoadingTask | undefined;
    function stop() {
      if (signal.aborted) return;
      controller.abort();
      void task?.destroy().catch(error => console.error("PDF cleanup failed", error));
    }
    function fail(error: unknown) {
      if (signal.aborted) return;
      stop();
      setPdf(undefined);
      setStatus("PDF preview failed. " + String(error));
    }
    async function load() {
      setPdf(undefined);
      setStatus("Loading PDF…");
      const api = window.iNoteBook!;
      const read: Read = (begin, end, version) => root
        ? api.folders.pdf(root, path, begin, end, version)
        : api.getSourcePdfData(sourceId!, begin, end, version);
      const [lib, first] = await Promise.all([import("pdfjs-dist"), read(0, chunkSize)]);
      if (signal.aborted) return;
      lib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.mjs", import.meta.url).toString();
      const bytes = new Uint8Array(first.data);
      if (bytes.length === first.size) task = lib.getDocument({ data: bytes });
      else {
        const range = new lib.PDFDataRangeTransport(first.size, bytes, true);
        range.requestDataRange = (begin, end) => {
          readRange(read, begin, end, first.version, signal)
            .then(data => { if (!signal.aborted) range.onDataRange(begin, data); }).catch(fail);
        };
        task = lib.getDocument({ range, rangeChunkSize: chunkSize, disableAutoFetch: true, disableStream: true });
      }
      const document = await task.promise;
      if (signal.aborted) return;
      setPageNumber(Math.min(position?.page ?? 1, document.numPages));
      setPdf(document);
    }
    void load().catch(fail);
    return stop;
  }, [sourceId, root, path, reload, position]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const layer = layerRef.current!;
    if (!pdf) return;
    let disposed = false;
    let page: PDFPageProxy | undefined;
    let render: RenderTask | undefined;
    let textLayer: TextLayer | undefined;
    async function draw(document: PDFDocumentProxy) {
      setStatus("Rendering page…");
      const [next, lib] = await Promise.all([document.getPage(pageNumber), import("pdfjs-dist")]);
      if (disposed) return;
      page = next;
      const viewport = page.getViewport({ scale });
      const dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(12000000 / (viewport.width * viewport.height)));
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = Math.floor(viewport.width) + "px";
      canvas.style.height = Math.floor(viewport.height) + "px";
      render = page.render({ canvas, viewport, transform: [dpr, 0, 0, dpr, 0, 0] });
      await render.promise;
      if (disposed) return;
      layer.style.setProperty("--total-scale-factor", String(viewport.scale * viewport.userUnit));
      textLayer = new lib.TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport });
      await textLayer.render();
      if (!disposed) setStatus("");
    }
    void draw(pdf).catch(() => {
      if (!disposed) setStatus(textLayer ? "Text selection unavailable" : "PDF page render failed.");
    });
    return () => {
      disposed = true;
      render?.cancel();
      textLayer?.cancel();
      layer.replaceChildren();
      canvas.width = canvas.height = 0;
      page?.cleanup();
    };
  }, [pdf, pageNumber, scale]);

  useEffect(() => {
    const term = query.trim().toLowerCase();
    setIndex(0);
    setMatches(!status && term ? pageMatches(layerRef.current!, term) : []);
  }, [query, status, pageNumber, scale]);

  useEffect(() => {
    const range = matches[index];
    if (!range) return;
    const highlight = CSS.highlights.get("pdf-hit") ?? new Highlight();
    highlight.add(range);
    CSS.highlights.set("pdf-hit", highlight);
    range.endContainer.parentElement?.scrollIntoView({ block: "center", inline: "nearest" });
    return () => { highlight.delete(range); };
  }, [matches, index]);

  return (
    <div className="pdf-viewer" ref={viewer}>
      <div className="pdf-viewer-toolbar">
        <strong title={title}>{title.split("/").pop()}</strong>
        <button onClick={() => setPageNumber(pageNumber - 1)} disabled={!pdf || pageNumber <= 1}>Prev</button>
        <span>{pageNumber} / {pageCount || "-"}</span>
        <button onClick={() => setPageNumber(pageNumber + 1)} disabled={pageNumber >= pageCount}>Next</button>
        <button disabled={scale <= 0.6} onClick={() => zoom(-1)}>-</button>
        <span>{Math.round(scale * 100)}%</span>
        <button disabled={scale >= 2.4} onClick={() => zoom(1)}>+</button>
        <input className="pdf-find" type="search" aria-label="Find on PDF page" placeholder="Find on page"
          value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => {
            if (e.key === "Enter" && matches.length && !e.nativeEvent.isComposing) {
              setIndex((index + (e.shiftKey ? -1 : 1) + matches.length) % matches.length);
            }
          }} />
        {query && <span>{matches.length ? index + 1 : 0}/{matches.length}</span>}
        {onOpenOriginal && <button onClick={onOpenOriginal}>Open Original</button>}
      </div>
      <div className="pdf-canvas-stage">
        {status && <div className="pdf-status">{status}</div>}
        <div className="pdf-sheet">
          <canvas ref={canvasRef} aria-label={title} />
          <div className="pdf-text" ref={layerRef} />
        </div>
      </div>
    </div>
  );
}
