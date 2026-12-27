import type { Root } from "hast";
import { defaultSchema, type Options } from "rehype-sanitize";
import { visit } from "unist-util-visit";

// HTML parsers treat <a ... /> as an opening tag. Only repair standalone
// anchors in raw HTML nodes, leaving inline and fenced code untouched.
export function closeNamedAnchors() {
  return (tree: Root) => {
    visit(tree, "raw", node => {
      node.value = node.value.replace(/<a\s+((?:name|id)\s*=\s*(?:"[^"]*"|'[^']*'|[\w.-]+))\s*\/>/gi, "<a $1></a>");
    });
  };
}

export const previewSchema: Options = {
  ...defaultSchema,
  strip: [...(defaultSchema.strip ?? []), "style", "iframe", "object", "template"],
  attributes: {
    ...defaultSchema.attributes,
    code: [["className", /^language-./, "math-inline", "math-display"]]
  }
};

export function followAnchor(event: React.MouseEvent<HTMLElement>) {
  const link = (event.target as Element).closest("a");
  const href = link?.getAttribute("href");
  if (!href?.startsWith("#")) return;
  event.preventDefault();
  let fragment = href.slice(1);
  try { fragment = decodeURIComponent(fragment); } catch { return; }
  if (!fragment) {
    event.currentTarget.scrollTop = 0;
    return;
  }
  const key = CSS.escape((previewSchema.clobberPrefix ?? "") + fragment);
  event.currentTarget.querySelector("#" + key + ", a[name=" + key + "]")?.scrollIntoView({ block: "start" });
}
