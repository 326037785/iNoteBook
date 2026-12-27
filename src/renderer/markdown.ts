import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";

const converter = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-" });
converter.use(gfm);
converter.remove(["script", "style", "iframe", "button", "noscript"]);
converter.addRule("formula", {
  filter: (node) => node.hasAttribute("data-note-tex"),
  replacement: (_, node) => {
    const tex = node.textContent || "";
    return node.nodeName === "DIV" ? "\n\n$$\n" + tex + "\n$$\n\n" : "$" + tex + "$";
  }
});

export function pasteMarkdown(event: React.ClipboardEvent<HTMLTextAreaElement>) {
  const plain = event.clipboardData.getData("text/plain");
  const html = event.clipboardData.getData("text/html");
  if (!html || /^\s*(?:<!doctype html|<html\b)/i.test(plain) || /^(?:#{1,6} |~~~|```)/m.test(plain)) return;

  const template = document.createElement("template");
  template.innerHTML = html;
  const root = template.content;
  if (!root.querySelector("h1,h2,h3,h4,h5,h6,p,ul,ol,pre,code,table,blockquote,strong,em,a,.katex,[data-math]")) return;
  for (const math of root.querySelectorAll(".katex-display, .katex, [data-math]")) {
    const tex = math.getAttribute("data-math") || math.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
    if (!tex) continue;
    const replacement = document.createElement(math.matches(".katex-display,div") ? "div" : "span");
    replacement.setAttribute("data-note-tex", "");
    replacement.textContent = tex;
    math.replaceWith(replacement);
  }
  for (const pre of root.querySelectorAll("pre")) {
    const code = pre.querySelector("code");
    if (code) pre.replaceChildren(code);
  }
  const markdown = converter.turndown(root);
  if (!markdown) return;
  // Native insertion keeps the textarea selection and Chromium undo history.
  if (document.execCommand("insertText", false, markdown)) event.preventDefault();
}

// Only adjust the preview. Keep Markdown code and the stored source verbatim.
export function mathDelimiters(text: string): string {
  return text.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[ \t]*$|(?![\s\S]))|(`+)[^\n]*?\2|\\\((.+?)\\\)|\\\[([\s\S]+?)\\\]/gm,
    (raw, _fence, _ticks, inline, block) => {
      if (inline) return "$" + inline.trim() + "$";
      if (block) return "\n\n$$\n" + block.trim() + "\n$$\n\n";
      return raw;
    });
}
