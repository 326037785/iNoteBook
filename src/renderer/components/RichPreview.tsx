import { isValidElement, useEffect, useMemo, useRef } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import rehypeSlug from "rehype-slug";
import remarkGemoji from "remark-gemoji";
import { closeNamedAnchors, followAnchor, previewSchema } from "../markdownHtml";
import MarkdownImage from "./MarkdownImage";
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

function RichPreview({ markdown, mode, imageRoot, imageDir = "" }: RichPreviewProps) {
  const imageRenderer = useMemo<Components>(() => ({
    img({ src = "", alt, title, width, height }) {
      return <MarkdownImage key={src} root={imageRoot} dir={imageDir} src={src}
        alt={alt} title={title} width={width} height={height} />;
    }
  }), [imageRoot, imageDir]);
  const enhanced = mode === "enhanced";
  return (
    <article className="preview markdown-body" onClick={followAnchor}>
      <ReactMarkdown
        remarkPlugins={enhanced ? [remarkGfm, remarkMath, remarkGemoji] : mode === "gfm" ? [remarkGfm, remarkGemoji] : []}
        rehypePlugins={[
          closeNamedAnchors, rehypeRaw, rehypeSlug, [rehypeSanitize, previewSchema],
          ...(enhanced ? [rehypeKatex] : []), rehypeHighlight
        ]}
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
