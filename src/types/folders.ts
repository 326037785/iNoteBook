export type FolderEntry = { name: string; directory: boolean };
export type FolderFile =
  | { kind: "text"; text: string; revision: string }
  | { kind: "pdf"; data: ArrayBuffer }
  | { kind: "image"; url: string };

export type FolderApi = {
  list: () => Promise<string[]>;
  choose: (title?: string) => Promise<string | null>;
  forget: (root: string) => Promise<void>;
  entries: (root: string, directory: string) => Promise<FolderEntry[]>;
  read: (root: string, path: string) => Promise<FolderFile>;
  save: (root: string, path: string, text: string, revision: string | null) => Promise<string>;
};
