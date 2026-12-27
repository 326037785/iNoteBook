const path = require("node:path");
const { open } = require("sqlite");
const sqlite3 = require("sqlite3");

let db;

const DEFAULT_PROJECT_TITLE = "Default project";
const MARKDOWN_NOTE_TYPES = new Set([null, "", "md", "snippet", "context", "summary-card", "qa-card"]);

function parseSearchTerms(query) {
  const trimmed = (query || "").trim();
  if (!trimmed) {
    return { terms: [], mode: "AND" };
  }

  const mode = /\s+OR\s+|\|/i.test(trimmed) ? "OR" : "AND";
  const normalized = trimmed.replace(/\s+OR\s+/gi, "|");
  const rawParts =
    mode === "OR"
      ? normalized.split("|")
      : normalized.match(/"[^"]+"|\S+/g) || [];

  const terms = rawParts
    .map((part) => part.trim().replace(/^"|"$/g, ""))
    .map((part) => part.trim())
    .filter(Boolean);

  return { terms, mode };
}

function buildSnippet(content, terms) {
  if (!content) {
    return "";
  }
  const normalizedContent = content.replace(/\s+/g, " ");
  const lowerContent = normalizedContent.toLowerCase();

  let hitIndex = 0;
  let hitLength = 0;
  for (const term of terms) {
    const loweredTerm = term.toLowerCase();
    const index = lowerContent.indexOf(loweredTerm);
    if (index >= 0) {
      hitIndex = index;
      hitLength = loweredTerm.length;
      break;
    }
  }

  const start = Math.max(0, hitIndex - 46);
  const end = Math.min(normalizedContent.length, hitIndex + Math.max(40, hitLength + 40));
  const prefix = start > 0 ? "..." : "";
  const suffix = end < normalizedContent.length ? "..." : "";
  return `${prefix}${normalizedContent.slice(start, end).trim()}${suffix}`;
}

async function ensureColumn(tableName, columnName, definition) {
  const columns = await db.all(`PRAGMA table_info(${tableName})`);
  const exists = columns.some((column) => column.name === columnName);
  if (!exists) {
    await db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${definition};`);
  }
}

async function getDefaultProjectId() {
  let project = await db.get("SELECT id FROM projects ORDER BY id LIMIT 1");
  if (!project) {
    const now = new Date().toISOString();
    const result = await db.run(
      `INSERT INTO projects(title, description, created_at, updated_at)
       VALUES (?, ?, ?, ?)`,
      [DEFAULT_PROJECT_TITLE, "Migrated local workspace", now, now]
    );
    project = { id: result.lastID };
  }
  return project.id;
}

async function migrateLegacyNotesToDefaultProject() {
  const defaultProjectId = await getDefaultProjectId();
  await db.run("UPDATE notes SET project_id = ? WHERE project_id IS NULL", [defaultProjectId]);

  const legacyImports = await db.all(
    `SELECT id, project_id, title, content, source_path, source_type, updated_at
     FROM notes
     WHERE source_path IS NOT NULL AND source_path <> ''`
  );

  for (const note of legacyImports) {
    const sourceProjectId = note.project_id || defaultProjectId;
    const existing = await db.get(
      "SELECT id FROM sources WHERE project_id = ? AND file_path = ?",
      [sourceProjectId, note.source_path]
    );
    if (existing) {
      continue;
    }

    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO sources(
        project_id,
        title,
        source_type,
        file_path,
        extracted_text,
        legacy_note_id,
        created_at,
        updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sourceProjectId,
        note.title,
        note.source_type || "md",
        note.source_path,
        note.content,
        note.id,
        note.updated_at || now,
        note.updated_at || now
      ]
    );
  }
}

function normalizeProjectId(projectId) {
  return Number.isFinite(Number(projectId)) && Number(projectId) > 0 ? Number(projectId) : null;
}

function noteWhereForView(view, projectId) {
  const viewType = (view || "all").toLowerCase();
  const clauses = [
    "project_id = ?",
    "(source_type IS NULL OR source_type = '' OR source_type IN ('md', 'snippet', 'context', 'summary-card', 'qa-card'))"
  ];
  const params = [projectId];

  if (viewType === "favorites") {
    clauses.push("is_favorite = 1");
  } else if (viewType === "pinned") {
    clauses.push("is_pinned = 1");
  }

  return { where: `WHERE ${clauses.join(" AND ")}`, params };
}

async function initializeDatabase(userDataPath) {
  if (db) {
    return db;
  }

  const dbPath = path.join(userDataPath, "inotebook.sqlite");
  db = await open({
    filename: dbPath,
    driver: sqlite3.Database
  });

  await db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  await ensureColumn("notes", "project_id", "project_id INTEGER");
  await ensureColumn("notes", "linked_source_id", "linked_source_id INTEGER");
  await ensureColumn("notes", "source_path", "source_path TEXT");
  await ensureColumn("notes", "source_type", "source_type TEXT");
  await ensureColumn("notes", "is_pinned", "is_pinned INTEGER NOT NULL DEFAULT 0");
  await ensureColumn("notes", "is_favorite", "is_favorite INTEGER NOT NULL DEFAULT 0");
  await ensureColumn("notes", "tags", "tags TEXT NOT NULL DEFAULT ''");

  await db.exec(`
    CREATE TABLE IF NOT EXISTS sources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      source_type TEXT NOT NULL,
      file_path TEXT NOT NULL,
      extracted_text TEXT NOT NULL,
      legacy_note_id INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS note_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      note_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      source_path TEXT,
      source_type TEXT,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      tags TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY(note_id) REFERENCES notes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS import_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      file_path TEXT NOT NULL,
      status TEXT NOT NULL,
      message TEXT,
      created_at TEXT NOT NULL
    );
  `);

  await db.exec(`DROP INDEX IF EXISTS idx_sources_file_path;`);
  await db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_sources_project_file_path ON sources(project_id, file_path);`);
  await db.exec(`CREATE INDEX IF NOT EXISTS idx_sources_file_path_lookup ON sources(file_path);`);
  await db.exec(`CREATE INDEX IF NOT EXISTS idx_sources_project_id ON sources(project_id);`);
  await db.exec(`CREATE INDEX IF NOT EXISTS idx_notes_project_id ON notes(project_id);`);
  await db.exec(`CREATE INDEX IF NOT EXISTS idx_notes_linked_source_id ON notes(linked_source_id);`);
  await db.exec(`CREATE INDEX IF NOT EXISTS idx_notes_source_path ON notes(source_path);`);
  await db.exec(`CREATE INDEX IF NOT EXISTS idx_note_versions_note_id ON note_versions(note_id);`);
  await db.exec(`CREATE INDEX IF NOT EXISTS idx_import_history_created_at ON import_history(created_at DESC);`);

  await migrateLegacyNotesToDefaultProject();

  return db;
}

async function listProjects() {
  if (!db) {
    throw new Error("Database has not been initialized");
  }

  return db.all(
    `SELECT
       id,
       title,
       description,
       created_at AS createdAt,
       (SELECT COUNT(*) FROM notes WHERE project_id = projects.id) AS noteCount,
       (SELECT COUNT(*) FROM sources WHERE project_id = projects.id) AS sourceCount,
       MAX(updated_at,
           COALESCE((SELECT MAX(updated_at) FROM notes WHERE project_id = projects.id), updated_at),
           COALESCE((SELECT MAX(updated_at) FROM sources WHERE project_id = projects.id), updated_at)) AS updatedAt
     FROM projects
     ORDER BY updatedAt DESC, id ASC`
  );
}

async function createProject(payload) {
  if (!db) {
    throw new Error("Database has not been initialized");
  }

  const now = new Date().toISOString();
  const title = payload?.title?.trim() || "Untitled project";
  const description = payload?.description?.trim() || "";
  const result = await db.run(
    `INSERT INTO projects(title, description, created_at, updated_at)
     VALUES (?, ?, ?, ?)`,
    [title, description, now, now]
  );
  return { id: result.lastID, title, description, createdAt: now, updatedAt: now };
}

async function updateProject(payload) {
  if (!db) {
    throw new Error("Database has not been initialized");
  }

  const id = normalizeProjectId(payload?.id);
  const title = payload?.title?.trim();
  if (!id || !title) {
    return { ok: false, error: "Project id and title are required" };
  }

  const project = await db.get("SELECT id FROM projects WHERE id = ?", [id]);
  if (!project) {
    return { ok: false, error: "Project not found" };
  }

  const now = new Date().toISOString();
  const description = payload?.description?.trim() ?? "";
  await db.run(
    `UPDATE projects
     SET title = ?,
         description = ?,
         updated_at = ?
     WHERE id = ?`,
    [title, description, now, id]
  );
  return { ok: true, id, title, description, updatedAt: now };
}

async function deleteProject(id) {
  if (!db) {
    throw new Error("Database has not been initialized");
  }

  const projectId = normalizeProjectId(id);
  if (!projectId) {
    return { ok: false, error: "Invalid project id" };
  }

  const projectCount = await db.get("SELECT COUNT(*) AS count FROM projects");
  if ((projectCount?.count ?? 0) <= 1) {
    return { ok: false, error: "At least one project is required" };
  }

  const project = await db.get("SELECT id, title FROM projects WHERE id = ?", [projectId]);
  if (!project) {
    return { ok: false, error: "Project not found" };
  }

  await db.exec("BEGIN");
  try {
    await db.run("DELETE FROM notes WHERE project_id = ?", [projectId]);
    await db.run("DELETE FROM sources WHERE project_id = ?", [projectId]);
    await db.run("DELETE FROM projects WHERE id = ?", [projectId]);
    await db.exec("COMMIT");
    return { ok: true, project };
  } catch (error) {
    await db.exec("ROLLBACK");
    throw error;
  }
}

async function getActiveProjectId(projectId) {
  const normalized = normalizeProjectId(projectId);
  if (normalized) {
    const project = await db.get("SELECT id FROM projects WHERE id = ?", [normalized]);
    if (project) {
      return project.id;
    }
  }
  return getDefaultProjectId();
}

async function listNotes(projectId) {
  return listNotesByView("all", projectId);
}

async function searchNotes(query, projectId) {
  if (!db) {
    throw new Error("Database has not been initialized");
  }

  const activeProjectId = await getActiveProjectId(projectId);
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    return listNotes(activeProjectId);
  }

  const { terms, mode } = parseSearchTerms(trimmedQuery);
  if (terms.length === 0) {
    return listNotes(activeProjectId);
  }

  const compareOperator = mode === "OR" ? " OR " : " AND ";
  const clauses = [];
  const params = [activeProjectId];
  for (const term of terms) {
    clauses.push("(title LIKE ? OR content LIKE ? OR source_path LIKE ? OR tags LIKE ?)");
    const keyword = `%${term}%`;
    params.push(keyword, keyword, keyword, keyword);
  }

  const rows = await db.all(
    `SELECT
       id,
       project_id AS projectId,
       linked_source_id AS linkedSourceId,
       title,
       content,
       updated_at AS updatedAt,
       source_path AS sourcePath,
       source_type AS sourceType,
       is_pinned AS isPinned,
       is_favorite AS isFavorite,
       tags
     FROM notes
     WHERE project_id = ?
       AND (source_type IS NULL OR source_type = '' OR source_type IN ('md', 'snippet', 'context', 'summary-card', 'qa-card'))
       AND ${clauses.join(compareOperator)}
     ORDER BY is_pinned DESC, datetime(updated_at) DESC`,
    params
  );

  return rows.map((row) => ({
    id: row.id,
    projectId: row.projectId,
    linkedSourceId: row.linkedSourceId,
    title: row.title,
    updatedAt: row.updatedAt,
    sourcePath: row.sourcePath,
    sourceType: row.sourceType,
    isPinned: row.isPinned,
    isFavorite: row.isFavorite,
    tags: row.tags,
    snippet: buildSnippet(row.content, terms)
  }));
}

async function listNotesByView(view, projectId) {
  if (!db) {
    throw new Error("Database has not been initialized");
  }

  const activeProjectId = await getActiveProjectId(projectId);
  const { where, params } = noteWhereForView(view, activeProjectId);

  return db.all(
    `SELECT
      id,
      project_id AS projectId,
      linked_source_id AS linkedSourceId,
      title,
      updated_at AS updatedAt,
      source_path AS sourcePath,
      source_type AS sourceType,
      is_pinned AS isPinned,
      is_favorite AS isFavorite,
      tags
     FROM notes
     ${where}
     ORDER BY is_pinned DESC, datetime(updated_at) DESC`,
    params
  );
}

async function getNote(id) {
  if (!db) {
    throw new Error("Database has not been initialized");
  }

  return db.get(
    `SELECT
      id,
      project_id AS projectId,
      linked_source_id AS linkedSourceId,
      title,
      content,
      updated_at AS updatedAt,
      source_path AS sourcePath,
      source_type AS sourceType,
      is_pinned AS isPinned,
      is_favorite AS isFavorite,
      tags
     FROM notes
     WHERE id = ?`,
    [id]
  );
}

async function getNoteBySourcePath(sourcePath) {
  if (!db) {
    throw new Error("Database has not been initialized");
  }
  if (!sourcePath) {
    return null;
  }
  return db.get(
    `SELECT
      id,
      project_id AS projectId,
      linked_source_id AS linkedSourceId,
      title,
      content,
      updated_at AS updatedAt,
      source_path AS sourcePath,
      source_type AS sourceType,
      is_pinned AS isPinned,
      is_favorite AS isFavorite,
      tags
     FROM notes
     WHERE source_path = ?
     ORDER BY datetime(updated_at) DESC
     LIMIT 1`,
    [sourcePath]
  );
}

async function listSources(projectId, sourceType = "all") {
  if (!db) {
    throw new Error("Database has not been initialized");
  }

  const activeProjectId = await getActiveProjectId(projectId);
  const params = [activeProjectId];
  const where = ["project_id = ?"];
  if (sourceType && sourceType !== "all") {
    where.push("source_type = ?");
    params.push(sourceType);
  }

  return db.all(
    `SELECT
       id,
       project_id AS projectId,
       title,
       source_type AS sourceType,
       file_path AS filePath,
       updated_at AS updatedAt,
       substr(replace(replace(extracted_text, char(10), ' '), char(13), ' '), 1, 160) AS snippet
     FROM sources
     WHERE ${where.join(" AND ")}
     ORDER BY datetime(updated_at) DESC`,
    params
  );
}

async function searchSources(query, projectId, sourceType = "all") {
  if (!db) {
    throw new Error("Database has not been initialized");
  }

  const activeProjectId = await getActiveProjectId(projectId);
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    return listSources(activeProjectId, sourceType);
  }

  const { terms, mode } = parseSearchTerms(trimmedQuery);
  if (terms.length === 0) {
    return listSources(activeProjectId, sourceType);
  }

  const compareOperator = mode === "OR" ? " OR " : " AND ";
  const where = ["project_id = ?"];
  const params = [activeProjectId];
  if (sourceType && sourceType !== "all") {
    where.push("source_type = ?");
    params.push(sourceType);
  }

  const clauses = [];
  for (const term of terms) {
    clauses.push("(title LIKE ? OR extracted_text LIKE ? OR file_path LIKE ?)");
    const keyword = `%${term}%`;
    params.push(keyword, keyword, keyword);
  }
  where.push(`(${clauses.join(compareOperator)})`);

  const rows = await db.all(
    `SELECT
       id,
       project_id AS projectId,
       title,
       source_type AS sourceType,
       file_path AS filePath,
       extracted_text AS extractedText,
       updated_at AS updatedAt
     FROM sources
     WHERE ${where.join(" AND ")}
     ORDER BY datetime(updated_at) DESC`,
    params
  );

  return rows.map((row) => ({
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    sourceType: row.sourceType,
    filePath: row.filePath,
    updatedAt: row.updatedAt,
    snippet: buildSnippet(row.extractedText, terms)
  }));
}

async function getSource(id) {
  if (!db) {
    throw new Error("Database has not been initialized");
  }

  return db.get(
    `SELECT
       id,
       project_id AS projectId,
       title,
       source_type AS sourceType,
       file_path AS filePath,
       extracted_text AS extractedText,
       legacy_note_id AS legacyNoteId,
       created_at AS createdAt,
       updated_at AS updatedAt
     FROM sources
     WHERE id = ?`,
    [id]
  );
}

async function getSourceByFilePath(filePath, projectId = null) {
  if (!db) {
    throw new Error("Database has not been initialized");
  }
  if (!filePath) {
    return null;
  }

  const normalizedProjectId = normalizeProjectId(projectId);
  if (normalizedProjectId) {
    return db.get(
      `SELECT
         id,
         project_id AS projectId,
         title,
         source_type AS sourceType,
         file_path AS filePath,
         extracted_text AS extractedText,
         created_at AS createdAt,
         updated_at AS updatedAt
       FROM sources
       WHERE project_id = ? AND file_path = ?
       LIMIT 1`,
      [normalizedProjectId, filePath]
    );
  }

  return db.get(
    `SELECT
       id,
       project_id AS projectId,
       title,
       source_type AS sourceType,
       file_path AS filePath,
       extracted_text AS extractedText,
       created_at AS createdAt,
       updated_at AS updatedAt
     FROM sources
     WHERE file_path = ?
     LIMIT 1`,
    [filePath]
  );
}

async function deleteSource(id) {
  if (!db) {
    throw new Error("Database has not been initialized");
  }

  const source = await getSource(id);
  if (!source) {
    return { ok: false, error: "Source not found" };
  }

  const now = new Date().toISOString();
  await db.run("UPDATE notes SET linked_source_id = NULL WHERE linked_source_id = ?", [id]);
  await db.run("DELETE FROM sources WHERE id = ?", [id]);
  await db.run("UPDATE projects SET updated_at = ? WHERE id = ?", [now, source.projectId]);
  return { ok: true, source };
}

async function saveSource(payload) {
  if (!db) {
    throw new Error("Database has not been initialized");
  }

  const now = new Date().toISOString();
  const projectId = await getActiveProjectId(payload.projectId);
  const existing = await getSourceByFilePath(payload.filePath, projectId);
  if (existing) {
    return { id: existing.id, updatedAt: existing.updatedAt, duplicate: true };
  }

  const result = await db.run(
    `INSERT INTO sources(
      project_id,
      title,
      source_type,
      file_path,
      extracted_text,
      created_at,
      updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      projectId,
      payload.title,
      payload.sourceType,
      payload.filePath,
      payload.extractedText,
      now,
      now
    ]
  );

  await db.run("UPDATE projects SET updated_at = ? WHERE id = ?", [now, projectId]);
  return { id: result.lastID, updatedAt: now, duplicate: false };
}

async function snapshotCurrentNoteIfNeeded(noteId) {
  if (!noteId) {
    return;
  }
  const current = await db.get(
    `SELECT id, title, content, source_path, source_type, is_pinned, is_favorite, tags
     FROM notes WHERE id = ?`,
    [noteId]
  );
  if (!current) {
    return;
  }
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO note_versions (
      note_id,
      title,
      content,
      source_path,
      source_type,
      is_pinned,
      is_favorite,
      tags,
      created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      current.id,
      current.title,
      current.content,
      current.source_path,
      current.source_type,
      current.is_pinned,
      current.is_favorite,
      current.tags,
      now
    ]
  );
}

async function saveNote(payload) {
  if (!db) {
    throw new Error("Database has not been initialized");
  }

  const now = new Date().toISOString();
  const projectId = await getActiveProjectId(payload.projectId);
  const sourceType = payload.sourceType ?? null;
  if (!MARKDOWN_NOTE_TYPES.has(sourceType)) {
    throw new Error("Only Markdown notes can be saved in notes");
  }

  if (payload.id) {
    await snapshotCurrentNoteIfNeeded(payload.id);
    await db.run(
      `UPDATE notes
       SET project_id = ?,
           linked_source_id = ?,
           title = ?,
           content = ?,
           updated_at = ?,
           source_path = ?,
           source_type = ?,
           is_pinned = ?,
           is_favorite = ?,
           tags = ?
       WHERE id = ?`,
      [
        projectId,
        payload.linkedSourceId ?? null,
        payload.title,
        payload.content,
        now,
        payload.sourcePath ?? null,
        sourceType,
        payload.isPinned ? 1 : 0,
        payload.isFavorite ? 1 : 0,
        payload.tags ?? "",
        payload.id
      ]
    );
    await db.run("UPDATE projects SET updated_at = ? WHERE id = ?", [now, projectId]);
    return { id: payload.id, updatedAt: now };
  }

  const result = await db.run(
    `INSERT INTO notes(
      project_id,
      linked_source_id,
      title,
      content,
      updated_at,
      source_path,
      source_type,
      is_pinned,
      is_favorite,
      tags
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      projectId,
      payload.linkedSourceId ?? null,
      payload.title,
      payload.content,
      now,
      payload.sourcePath ?? null,
      sourceType,
      payload.isPinned ? 1 : 0,
      payload.isFavorite ? 1 : 0,
      payload.tags ?? ""
    ]
  );
  await db.run("UPDATE projects SET updated_at = ? WHERE id = ?", [now, projectId]);
  return { id: result.lastID, updatedAt: now };
}

async function listNoteVersions(noteId) {
  if (!db) {
    throw new Error("Database has not been initialized");
  }

  return db.all(
    `SELECT id, note_id AS noteId, title, created_at AS createdAt
     FROM note_versions
     WHERE note_id = ?
     ORDER BY datetime(created_at) DESC
     LIMIT 50`,
    [noteId]
  );
}

async function restoreNoteVersion(noteId, versionId) {
  if (!db) {
    throw new Error("Database has not been initialized");
  }
  await snapshotCurrentNoteIfNeeded(noteId);
  const version = await db.get(
    `SELECT title, content, source_path, source_type, is_pinned, is_favorite, tags
     FROM note_versions
     WHERE id = ? AND note_id = ?`,
    [versionId, noteId]
  );
  if (!version) {
    return { ok: false };
  }
  const now = new Date().toISOString();
  await db.run(
    `UPDATE notes
     SET title = ?,
         content = ?,
         source_path = ?,
         source_type = ?,
         is_pinned = ?,
         is_favorite = ?,
         tags = ?,
         updated_at = ?
     WHERE id = ?`,
    [
      version.title,
      version.content,
      version.source_path,
      version.source_type,
      version.is_pinned,
      version.is_favorite,
      version.tags,
      now,
      noteId
    ]
  );
  return { ok: true };
}

async function addImportHistory(record) {
  if (!db) {
    throw new Error("Database has not been initialized");
  }
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO import_history(file_path, status, message, created_at)
     VALUES (?, ?, ?, ?)`,
    [record.filePath, record.status, record.message ?? "", now]
  );
}

async function listImportHistory(limit = 30) {
  if (!db) {
    throw new Error("Database has not been initialized");
  }
  return db.all(
    `SELECT id, file_path AS filePath, status, message, created_at AS createdAt
     FROM import_history
     ORDER BY datetime(created_at) DESC
     LIMIT ?`,
    [Math.max(1, Math.min(200, limit))]
  );
}

async function renameNote(id, title) {
  if (!Number.isSafeInteger(id) || typeof title !== "string" || !title.trim()) throw new Error("A title is required");
  await snapshotCurrentNoteIfNeeded(id);
  const now = new Date().toISOString();
  const result = await db.run("UPDATE notes SET title = ?, updated_at = ? WHERE id = ?", [title.trim(), now, id]);
  if (!result.changes) throw new Error("Note no longer exists");
  await db.run("UPDATE projects SET updated_at = ? WHERE id = (SELECT project_id FROM notes WHERE id = ?)", [now, id]);
}

async function deleteNote(id) {
  if (!db) {
    throw new Error("Database has not been initialized");
  }

  await db.run("DELETE FROM notes WHERE id = ?", [id]);
  return { ok: true };
}

module.exports = {
  initializeDatabase,
  listProjects,
  createProject,
  updateProject,
  deleteProject,
  listNotes,
  listNotesByView,
  searchNotes,
  saveNote,
  getNote,
  getNoteBySourcePath,
  renameNote,
  deleteNote,
  listNoteVersions,
  restoreNoteVersion,
  listSources,
  searchSources,
  getSource,
  getSourceByFilePath,
  deleteSource,
  saveSource,
  addImportHistory,
  listImportHistory
};
