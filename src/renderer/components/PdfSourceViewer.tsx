import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.mjs", import.meta.url).toString();

type PdfSourceViewerProps = {
  sourceId?: number;
  fileData?: ArrayBuffer;
  title: string;
  onOpenOriginal?: () => void;
};

type PdfBridge = {
  getSourcePdfData: (id: number) => Promise<{ ok: boolean; data?: ArrayBuffer | Uint8Array; error?: string }>;
};

function clampPage(page: number, pageCount: number) {
  return Math.max(1, Math.min(page, Math.max(1, pageCount)));
}

async function loadPdfDocument(data: Uint8Array) {
  try {
    return await pdfjsLib.getDocument({ data: data.slice() }).promise;
  } catch (error) {
    console.error("[pdf] worker-backed load failed, retrying without worker", error);
    return pdfjsLib.getDocument({ data: data.slice(), disableWorker: true } as unknown as Parameters<typeof pdfjsLib.getDocument>[0]).promise;
  }
}

function PdfSourceViewer({ sourceId, fileData, title, onOpenOriginal }: PdfSourceViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const documentRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [scale, setScale] = useState(1.15);
  const [status, setStatus] = useState("Loading PDF...");

  useEffect(() => {
    let disposed = false;

    async function loadDocument() {
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;

      if (documentRef.current) {
        await documentRef.current.destroy();
        documentRef.current = null;
      }

      setPageCount(0);
      setPageNumber(1);
      setStatus("Loading PDF...");

      try {
        const bridge = (window as Window & { iNoteBook?: PdfBridge }).iNoteBook;
        if (!bridge) {
          throw new Error("Electron preload API is unavailable");
        }

        const result = fileData ? { ok: true, data: fileData, error: undefined } : await bridge.getSourcePdfData(sourceId!);
        if (!result.ok || !result.data) {
          throw new Error(result.error ?? "PDF data unavailable");
        }

        const data = result.data instanceof Uint8Array ? result.data : new Uint8Array(result.data);
        const pdfDocument = await loadPdfDocument(data);

        if (disposed) {
          await pdfDocument.destroy();
          return;
        }

        documentRef.current = pdfDocument;
        setPageCount(pdfDocument.numPages);
        setStatus("");
      } catch (error) {
        console.error("[pdf] load failed", error);
        if (!disposed) {
          const message = error instanceof Error ? error.message : "Unknown PDF error";
          setStatus(`PDF preview failed: ${message}. Open the original file instead.`);
        }
      }
    }

    if (sourceId || fileData) {
      loadDocument();
    }

    return () => {
      disposed = true;
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
      const currentDocument = documentRef.current;
      documentRef.current = null;
      currentDocument?.destroy().catch((error) => {
        console.error("[pdf] cleanup failed", error);
      });
    };
  }, [sourceId, fileData]);

  useEffect(() => {
    let disposed = false;

    async function renderPage() {
      const pdfDocument = documentRef.current;
      const canvas = canvasRef.current;
      if (!pdfDocument || !canvas || pageCount === 0) {
        return;
      }

      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
      setStatus("Rendering page...");

      try {
        const page = await pdfDocument.getPage(clampPage(pageNumber, pageCount));
        if (disposed) {
          return;
        }

        const viewport = page.getViewport({ scale });
        const dpr = window.devicePixelRatio || 1;
        const context = canvas.getContext("2d");
        if (!context) {
          throw new Error("Canvas context unavailable");
        }

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
        context.clearRect(0, 0, viewport.width, viewport.height);

        const renderTask = page.render({
          canvas,
          canvasContext: context,
          viewport
        });
        renderTaskRef.current = renderTask;
        await renderTask.promise;
        renderTaskRef.current = null;

        if (!disposed) {
          setStatus("");
        }
      } catch (error) {
        renderTaskRef.current = null;
        if ((error as { name?: string })?.name === "RenderingCancelledException") {
          return;
        }
        console.error("[pdf] render failed", error);
        if (!disposed) {
          setStatus("PDF page render failed.");
        }
      }
    }

    renderPage();

    return () => {
      disposed = true;
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
    };
  }, [pageNumber, pageCount, scale]);

  return (
    <div className="pdf-viewer">
      <div className="pdf-viewer-toolbar">
        <strong title={title}>{title}</strong>
        <button onClick={() => setPageNumber((current) => clampPage(current - 1, pageCount))} disabled={pageNumber <= 1}>
          Prev
        </button>
        <span>
          {pageNumber} / {pageCount || "-"}
        </span>
        <button onClick={() => setPageNumber((current) => clampPage(current + 1, pageCount))} disabled={pageNumber >= pageCount}>
          Next
        </button>
        <button onClick={() => setScale((current) => Math.max(0.6, Number((current - 0.15).toFixed(2))))}>-</button>
        <span>{Math.round(scale * 100)}%</span>
        <button onClick={() => setScale((current) => Math.min(2.4, Number((current + 0.15).toFixed(2))))}>+</button>
        {onOpenOriginal && <button onClick={onOpenOriginal}>Open Original</button>}
      </div>
      <div className="pdf-canvas-stage">
        {status ? <div className="pdf-status">{status}</div> : null}
        <canvas ref={canvasRef} aria-label={title} />
      </div>
    </div>
  );
}

export default PdfSourceViewer;
