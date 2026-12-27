export type NoteSummary = {
  id: number;
  projectId?: number;
  linkedSourceId?: number | null;
  title: string;
  updatedAt: string;
  sourcePath?: string | null;
  sourceType?: string | null;
  isPinned?: number;
  isFavorite?: number;
  tags?: string;
  snippet?: string;
};

export type NoteRecord = NoteSummary & {
  content: string;
};

export type ProjectSummary = {
  noteCount: number;
  sourceCount: number;
  id: number;
  title: string;
  description: string;
  createdAt: string;
  updatedAt: string;
};

export type SourceSummary = {
  id: number;
  projectId: number;
  title: string;
  sourceType: "md" | "txt" | "pdf" | string;
  filePath: string;
  updatedAt: string;
  snippet?: string;
};

export type SourceRecord = SourceSummary & {
  extractedText: string;
  legacyNoteId?: number | null;
  createdAt: string;
};
