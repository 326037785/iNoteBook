import { useEffect, useMemo, useRef } from "react";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

type RichPreviewProps = {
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

function RichPreview({ markdown }: RichPreviewProps) {
  return (
    <article className="preview markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, rehypeHighlight]}
        components={{
          code(props) {
            const { className, children } = props;
            const text = String(children ?? "");
            const lang = className?.replace("language-", "") || "";

            if (lang === "mermaid") {
              return <MermaidBlock chart={text} />;
            }

            return (
              <pre>
                <code className={className}>{children}</code>
              </pre>
            );
          }
        }}
      >
        {markdown}
      </ReactMarkdown>
    </article>
  );
}

export default RichPreview;
