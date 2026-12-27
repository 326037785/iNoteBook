import { useEffect, useRef, useState } from "react";

type Props = {
  initial: string;
  file?: boolean;
  save: (value: string) => Promise<void>;
  close: () => void;
};

export default function RenameDialog({ initial, file, save, close }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const suffix = file ? initial.match(/\.[^.]+$/)?.[0] ?? "" : "";
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const input = dialog.querySelector("input")!;
    input.focus();
    input.setSelectionRange(0, initial.length - suffix.length);
    return () => dialog.close();
  }, [initial, suffix]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !value.trim()) return;
    setBusy(true);
    try {
      const name = value.trim();
      const next = suffix && !name.includes(".") ? name + suffix : name;
      if (next !== initial) await save(next);
      close();
    } catch (err) {
      setError(String(err).replace(/^Error: Error invoking remote method '[^']+': Error: /, ""));
      setBusy(false);
    }
  }

  return <dialog className="rename-dialog" aria-labelledby="rename-label" ref={ref}
    onKeyDown={event => event.stopPropagation()}
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <form onSubmit={submit}>
      <label id="rename-label" htmlFor="rename-input">{file ? "Rename file" : "Rename note"}</label>
      <input id="rename-input" value={value} disabled={busy} onChange={event => { setValue(event.target.value); setError(""); }} />
      {error && <small role="alert">{error}</small>}
      <div>
        <button type="button" disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" disabled={busy || !value.trim()}>Rename</button>
      </div>
    </form>
  </dialog>;
}
