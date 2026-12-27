import { isValidElement, useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

import { mathDelimiters } from "../markdown";

export type MarkdownMode = "enhanced" | "gfm" | "commonmark";

type RichPreviewProps = {
  mode: MarkdownMode;
  imageRoot?: string;
  imageDir?: string;
  markdown: string;
};

type MermaidBlockProps = {
  chart: string;
};

function MermaidBlock({ chart }: MermaidBlockProps) {
  const ref = useRef<HTMLDivElement>(null);
  const chartId = useMemo(() => `mermaid-${Math.random().toString(36).slice(2)}`, []);

  useEffect(() => {
    let active = true;

    import("mermaid")
      .then((module) => {
        const mermaid = module.default;
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "neutral" });
        return mermaid.render(chartId, chart);
      })
      .then(({ svg }) => {
        if (active && ref.current) {
          ref.current.innerHTML = svg;
        }
      })
      .catch((error) => {
        console.error("[mermaid] render failed", error);
        if (ref.current) {
          ref.current.textContent = "Mermaid render failed. Check console for details.";
        }
      });

    return () => {
      active = false;
    };
  }, [chart, chartId]);

  return <div className="mermaid-panel" ref={ref} />;
}

function FolderImage({ root, dir, src, alt }: { root: string; dir: string; src: string; alt: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let active = true;
    setUrl("");
    async function load() {
      const parts = dir ? dir.split("/") : [];
      for (const segment of decodeURIComponent(src.split(/[?#]/)[0]).split("/")) {
        if (segment === "..") { if (!parts.pop()) return; }
        else if (segment && segment !== ".") parts.push(segment);
      }
      const file = parts.join("/");
      if (!/\.(png|jpe?g|webp|gif)$/i.test(file)) return;
      const image = await window.iNoteBook?.folders.read(root, file);
      if (active && image?.kind === "image") setUrl(image.url);
    }
    load().catch(error => console.warn("[image]", error));
    return () => { active = false; };
  }, [root, dir, src]);
  return url ? <img src={url} alt={alt} /> : <span>{alt || src}</span>;
}

function RichPreview({ markdown, mode, imageRoot, imageDir = "" }: RichPreviewProps) {
  const imageRenderer = useMemo(() => imageRoot ? {
    img({ src = "", alt = "" }: { src?: string; alt?: string }) {
      return /^(?:[a-z]+:|\/)/i.test(src) ? <img src={src} alt={alt} /> :
        <FolderImage root={imageRoot} dir={imageDir} src={src} alt={alt} />;
    }
  } : {}, [imageRoot, imageDir]);
  const enhanced = mode === "enhanced";
  return (
    <article className="preview markdown-body">
      <ReactMarkdown
        remarkPlugins={enhanced ? [remarkGfm, remarkMath] : mode === "gfm" ? [remarkGfm] : []}
        rehypePlugins={enhanced ? [rehypeKatex, rehypeHighlight] : [rehypeHighlight]}
        components={{
          ...imageRenderer,
          pre({ children }) {
            if (enhanced && isValidElement(children) && children.props.className?.split(" ").includes("language-mermaid")) {
              return <MermaidBlock chart={String(children.props.children).trim()} />;
            }
            return <pre>{children}</pre>;
          }
        }}
      >
        {enhanced ? mathDelimiters(markdown) : markdown}
      </ReactMarkdown>
    </article>
  );
}

export default RichPreview;
