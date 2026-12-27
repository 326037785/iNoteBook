import { useEffect, useState, type ComponentProps } from "react";

type Props = Pick<ComponentProps<"img">, "width" | "height" | "title" | "alt"> & {
  src: string;
  root?: string;
  dir: string;
};

function imageLocation(src: string, root: string | undefined, dir: string) {
  const github = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/i.exec(src);
  const remote = github
    ? "https://raw.githubusercontent.com/" + [github[1], github[2], github[3], github[4]].join("/")
    : /^https?:\/\//i.test(src) ? src : undefined;
  if (!root || (!github && (remote || /^(?:[a-z]+:|[\\/])/i.test(src)))) return { remote };

  const parts = dir ? dir.split("/") : [];
  if (github) {
    const repo = github[2].toLowerCase();
    const at = parts.map(p => p.toLowerCase()).lastIndexOf(repo);
    if (at >= 0) parts.splice(at + 1);
    else if (root.split(/[\\/]/).pop()?.toLowerCase() === repo) parts.length = 0;
    else return { remote };
  }
  try {
    for (const segment of decodeURIComponent((github?.[4] ?? src).split(/[?#]/)[0]).split("/")) {
      if (segment === "..") { if (!parts.pop()) return { remote }; }
      else if (segment && segment !== ".") parts.push(segment);
    }
  } catch { return { remote }; }
  const file = parts.join("/");
  return { remote, file: /\.(png|jpe?g|webp|gif)$/i.test(file) ? file : undefined };
}

export default function MarkdownImage({ root, dir, src, alt, ...attributes }: Props) {
  const { file, remote } = imageLocation(src, root, dir);
  const [local, setLocal] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!root || !file) return;
    let active = true;
    window.iNoteBook?.folders.read(root, file).then(image => {
      if (active) setLocal(image.kind === "image" ? image.url : "");
    }).catch(() => { if (active) setLocal(""); });
    return () => { active = false; };
  }, [root, file]);

  if (file && local === null) return <span>{alt}</span>;
  const url = local || remote;
  const label = alt || file?.split("/").pop() || "Image unavailable";
  if (!url || failed) return remote ? <a href={remote}>{label}</a> : <span>{label}</span>;
  return <img {...attributes} src={url} alt={alt ?? ""} loading="lazy" referrerPolicy="no-referrer"
    onError={() => setFailed(true)} />;
}
