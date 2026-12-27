export type FolderEntry = { name: string; directory: boolean };
export type FolderFile =
  | { kind: "text"; text: string; revision: string }
  | { kind: "image"; data: ArrayBuffer; mime: string };

export type Hit = { path: string; line?: number; snippet?: string };
export type PdfChunk = { data: ArrayBuffer; size: number; version: string };
export type FolderApi = {
  rename: (root: string, path: string, name: string) => Promise<string>;
  trash: (root: string, path: string, dirty: boolean) => Promise<boolean>;
  pdf: (root: string, path: string, begin: number, end: number, version?: string) => Promise<PdfChunk>;
  search: (root: string, query: string | null, content: boolean) => Promise<Hit[]>;
  asset: (root: string, dir: string, bytes: ArrayBuffer, mime: string) => Promise<string>;
  list: () => Promise<string[]>;
  choose: (title?: string) => Promise<string | null>;
  forget: (root: string) => Promise<void>;
  entries: (root: string, directory: string) => Promise<FolderEntry[]>;
  read: (root: string, path: string) => Promise<FolderFile>;
  save: (root: string, path: string, text: string, revision: string | null) => Promise<string>;
};
