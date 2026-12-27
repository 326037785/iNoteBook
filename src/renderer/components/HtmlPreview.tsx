import { useState } from "react";

export function htmlDocument(text: string): string {
  return text.trim().match(/^(`{3,}|~{3,})html\s*\n([\s\S]*?)\n\1$/i)?.[2] ?? text;
}

export default function HtmlPreview({ html }: { html: string }) {
  const [interactive, setInteractive] = useState(false);
  const policy = "default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'unsafe-inline'; " +
    "img-src data: blob:; media-src data: blob:; font-src data:;" +
    (interactive ? " script-src 'unsafe-inline' blob:;" : "");
  const documentText = '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + policy + '">' + html;
  return (
    <div className="html-preview">
      <label>
        <input type="checkbox" checked={interactive} onChange={(event) => setInteractive(event.target.checked)} />
        Run scripts · trusted HTML only
      </label>
      <iframe key={String(interactive)} title="HTML preview" sandbox={interactive ? "allow-scripts" : ""}
        referrerPolicy="no-referrer" srcDoc={documentText} />
    </div>
  );
}
