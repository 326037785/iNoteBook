const { windowLayout, rememberLayout } = require("./window-layout.cjs");
const { app, BrowserWindow, ipcMain, session, Menu, shell, dialog } = require("electron");
const { pathToFileURL } = require("node:url");
const fs = require("node:fs/promises");
const path = require("node:path");
const { PDFParse } = require("pdf-parse");
const {
  initializeDatabase,
  listNotes,
  listNotesByView,
  searchNotes,
  saveNote,
  renameNote,
  deleteNote,
  getNote,
  listProjects,
  createProject,
  updateProject,
  deleteProject,
  listSources,
  searchSources,
  getSource,
  getSourceByFilePath,
  deleteSource,
  saveSource,
  listNoteVersions,
  restoreNoteVersion,
  addImportHistory,
  listImportHistory
} = require("../storage/db.cjs");

const NOTEBOOKLM_URL = "https://notebooklm.google.com/";
const SESSION_PARTITION = "persist:notebooklm";
const DEFAULT_PROXY = process.env.INOTEBOOK_PROXY || "http://127.0.0.1:7890";

let mainWindow;
let notebookWindow;
const htmlImporter = {
  sourceType: "html",
  dialogLabel: "HTML",
  async extract(filePath) {
    return fs.readFile(filePath, "utf8");
  },
  title: getBaseTitle
};
const SOURCE_IMPORTERS = {
  ".html": { ...htmlImporter, dialogExtension: "html" },
  ".htm": { ...htmlImporter, dialogExtension: "htm" },
  ".md": {
    sourceType: "md",
    dialogLabel: "Markdown",
    dialogExtension: "md",
    async extract(filePath) {
      return fs.readFile(filePath, "utf8");
    },
    title(filePath, content) {
      const heading = content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => /^#{1,6}\s+/.test(line));
      return heading?.replace(/^#{1,6}\s+/, "").trim() || getBaseTitle(filePath);
    }
  },
  ".txt": {
    sourceType: "txt",
    dialogLabel: "Text",
    dialogExtension: "txt",
    async extract(filePath) {
      return fs.readFile(filePath, "utf8");
    },
    title(filePath, content) {
      const firstLine = content.split(/\r?\n/).find((line) => line.trim());
      return firstLine && firstLine.length <= 80 ? firstLine.trim() : getBaseTitle(filePath);
    }
  },
  ".pdf": {
    sourceType: "pdf",
    dialogLabel: "PDF",
    dialogExtension: "pdf",
    async extract(filePath) {
      return extractStructuredPdfContent(filePath);
    },
    title(filePath) {
      return getBaseTitle(filePath);
    }
  }
};
const SUPPORTED_IMPORT_EXTENSIONS = new Set(Object.keys(SOURCE_IMPORTERS));

function normalizeFileMeta(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  return {
    path: filePath,
    extension: extension.replace(".", ""),
    name: path.basename(filePath)
  };
}

function getSupportedFileFilters() {
  const sourceFilters = Object.values(SOURCE_IMPORTERS).map((importer) => ({
    name: importer.dialogLabel,
    extensions: [importer.dialogExtension]
  }));
  return [
    { name: "Supported sources", extensions: sourceFilters.map((filter) => filter.extensions[0]) },
    ...sourceFilters
  ];
}

function getSourceImporter(filePath) {
  return SOURCE_IMPORTERS[path.extname(filePath).toLowerCase()] ?? null;
}

function getBaseTitle(filePath) {
  return path.basename(filePath, path.extname(filePath));
}

function buildExportHtml(title, renderedHtml, content) {
  const escapedFallback = content
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title}</title>
    <style>
      body { font-family: "Segoe UI", "Microsoft YaHei", sans-serif; margin: 24px; color: #111827; }
      h1 { margin-bottom: 16px; }
      pre { white-space: pre-wrap; line-height: 1.6; background: #f5f7fb; padding: 14px; border-radius: 8px; }
      table { border-collapse: collapse; width: 100%; }
      th, td { border: 1px solid #d0d7e2; padding: 6px 8px; }
      code { background: #eef2f7; padding: 2px 4px; border-radius: 4px; }
    </style>
  </head>
  <body>
    <h1>${title}</h1>
    ${renderedHtml && renderedHtml.trim() ? renderedHtml : `<pre>${escapedFallback}</pre>`}
  </body>
</html>`;
}

async function parsePdfText(buffer) {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return (result.text || "").trim();
  } finally {
    await parser.destroy();
  }
}

async function extractStructuredPdfContent(filePath) {
  const buffer = await fs.readFile(filePath);
  const rawText = await parsePdfText(buffer);
  if (!rawText) {
    return "";
  }

  const pages = rawText
    .split("\f")
    .map((page) => page.trim())
    .filter(Boolean);

  if (pages.length <= 1) {
    return rawText;
  }

  const chunks = [`# PDF Import: ${path.basename(filePath)}`, ""];
  for (let index = 0; index < pages.length; index += 1) {
    chunks.push(`## Page ${index + 1}`);
    chunks.push("");
    chunks.push(pages[index]);
    chunks.push("");
  }
  return chunks.join("\n").trim();
}

async function importOneSource(filePath, projectId) {
  const importer = getSourceImporter(filePath);
  if (!importer) {
    await addImportHistory({ filePath, status: "skipped", message: "unsupported extension" });
    return { imported: null, skipped: { filePath, reason: "unsupported" } };
  }

  const duplicate = await getSourceByFilePath(filePath, projectId);
  if (duplicate) {
    await addImportHistory({ filePath, status: "skipped", message: "duplicate source path in project" });
    return { imported: null, skipped: { filePath, reason: "duplicate" } };
  }

  const content = await importer.extract(filePath);
  if (!content.trim()) {
    await addImportHistory({ filePath, status: "skipped", message: "empty content" });
    return { imported: null, skipped: { filePath, reason: "empty" } };
  }

  const importedTitle = importer.title(filePath, content);
  const saved = await saveSource({
    projectId,
    title: importedTitle,
    extractedText: content,
    filePath,
    sourceType: importer.sourceType
  });
  await addImportHistory({ filePath, status: "imported", message: `saved as ${importer.sourceType} source ${saved.id}` });
  return {
    imported: {
      id: saved.id,
      title: importedTitle,
      sourcePath: filePath,
      sourceType: importer.sourceType
    },
    skipped: null
  };
}

async function importFiles(projectId) {
  if (!mainWindow) {
    return [];
  }

  const selection = await dialog.showOpenDialog(mainWindow, {
    title: "Import local notes",
    properties: ["openFile", "multiSelections"],
    filters: getSupportedFileFilters()
  });

  if (selection.canceled || selection.filePaths.length === 0) {
    return [];
  }

  const imported = [];
  for (const filePath of selection.filePaths) {
    const result = await importOneSource(filePath, projectId);
    if (result.imported) {
      imported.push(result.imported);
    }
  }

  return imported;
}

async function pickImportFiles() {
  if (!mainWindow) {
    return [];
  }

  const selection = await dialog.showOpenDialog(mainWindow, {
    title: "Select files to import",
    properties: ["openFile", "multiSelections"],
    filters: getSupportedFileFilters()
  });

  if (selection.canceled || selection.filePaths.length === 0) {
    return [];
  }

  return selection.filePaths.map(normalizeFileMeta).filter((item) => SUPPORTED_IMPORT_EXTENSIONS.has(`.${item.extension}`));
}

async function importSelectedFiles(filePaths, projectId) {
  const imported = [];
  const skipped = [];
  for (const filePath of filePaths) {
    const result = await importOneSource(filePath, projectId);
    if (result.imported) {
      imported.push(result.imported);
    }
    if (result.skipped) {
      skipped.push(result.skipped);
    }
  }
  return { imported, skipped };
}

async function exportCurrentNote(payload) {
  if (!mainWindow) {
    throw new Error("Main window is not available");
  }

  const title = payload.title?.trim() || "untitled-note";
  const content = payload.content ?? "";
  const format = payload.format ?? "md";

  const extension = format === "txt" ? "txt" : format === "html" ? "html" : format === "pdf" ? "pdf" : "md";
  const savePath = await dialog.showSaveDialog(mainWindow, {
    title: "Export note",
    defaultPath: `${title}.${extension}`,
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }]
  });

  if (savePath.canceled || !savePath.filePath) {
    return { exported: false };
  }

  if (extension === "md" || extension === "txt") {
    await fs.writeFile(savePath.filePath, content, "utf8");
    return { exported: true, filePath: savePath.filePath };
  }

  const htmlDocument = buildExportHtml(title, payload.renderedHtml ?? "", content);
  if (extension === "html") {
    await fs.writeFile(savePath.filePath, payload.htmlSource ?? htmlDocument, "utf8");
    return { exported: true, filePath: savePath.filePath };
  }

  const hiddenWindow = new BrowserWindow({
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  try {
    await hiddenWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(htmlDocument)}`);
    const pdfBuffer = await hiddenWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: "A4",
      margins: { top: 16, bottom: 16, left: 12, right: 12 }
    });
    await fs.writeFile(savePath.filePath, pdfBuffer);
    return { exported: true, filePath: savePath.filePath };
  } finally {
    hiddenWindow.close();
  }
}

async function writeSourceFile(payload) {
  const filePath = payload?.filePath;
  const content = payload?.content ?? "";
  const extension = path.extname(filePath || "").toLowerCase();

  if (!filePath || typeof filePath !== "string") {
    return { ok: false, error: "Invalid path" };
  }

  if (extension !== ".md" && extension !== ".txt") {
    return { ok: false, error: "Only Markdown and text files can be edited directly" };
  }

  await fs.writeFile(filePath, content, "utf8");
  return { ok: true };
}

async function removeSource(payload) {
  const sourceId = Number(payload?.id);
  const deleteOriginal = Boolean(payload?.deleteOriginal);
  if (!Number.isFinite(sourceId) || sourceId <= 0) {
    return { ok: false, error: "Invalid source id" };
  }

  const source = await getSource(sourceId);
  if (!source) {
    return { ok: false, error: "Source not found" };
  }

  if (deleteOriginal) {
    try {
      if (!(await fs.lstat(source.filePath)).isFile()) throw new Error("Expected an original file");
      await shell.trashItem(source.filePath);
    } catch (error) {
      return { ok: false, error: `Could not delete original file: ${error.message}` };
    }
  }

  return deleteSource(sourceId);
}

function getOfflineUrl() {
  if (process.env.VITE_DEV_SERVER_URL) {
    return `${process.env.VITE_DEV_SERVER_URL}?mode=offline`;
  }

  const rendererPath = path.join(app.getAppPath(), "dist", "index.html");
  return `${pathToFileURL(rendererPath).href}?mode=offline`;
}

async function createWindow() {
  await initializeDatabase(app.getPath("userData"));
  const iconPath = path.join(app.getAppPath(), "assets", "icon.ico");

  const layout = windowLayout();
  mainWindow = new BrowserWindow({
    ...layout.bounds,
    backgroundColor: "#10161f",
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  });

  // Windows can round the initial frame size at fractional display scales.
  const { x, y, width, height } = layout.bounds;
  mainWindow.setBounds({ x, y, width, height });
  rememberLayout(mainWindow);
  if (layout.maximized) mainWindow.maximize();
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });
  mainWindow.webContents.on("will-frame-navigate", (event) => {
    if (!event.isMainFrame && !["about:srcdoc", "about:blank"].includes(event.url)) event.preventDefault();
  });
  mainWindow.webContents.on("will-prevent-unload", event => {
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: "warning",
      message: "A folder note has unsaved changes or a file operation is in progress.",
      buttons: ["Keep editing", "Leave anyway"],
      defaultId: 0,
      cancelId: 0
    });
    if (choice === 1) event.preventDefault();
  });
  mainWindow.on("closed", () => { mainWindow = null; });
  await mainWindow.loadURL(getOfflineUrl());
}

async function openNotebook() {
  if (notebookWindow) {
    notebookWindow.focus();
    return;
  }
  notebookWindow = new BrowserWindow({
    width: 1280, height: 850,
    webPreferences: { partition: SESSION_PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false }
  });
  notebookWindow.on("closed", () => { notebookWindow = null; });
  const persistentSession = session.fromPartition(SESSION_PARTITION);
  try {
    await persistentSession.setProxy({
      proxyRules: DEFAULT_PROXY,
      proxyBypassRules: "<local>"
    });
  } catch (error) {
    console.error("[proxy] failed to apply proxy settings", error);
  }

  if (notebookWindow) await notebookWindow.loadURL(NOTEBOOKLM_URL);
}

function registerIpcHandlers() {
  const folders = require("../storage/folders.cjs").folderStore(app.getPath("userData"));
  app.once("will-quit", event => {
    event.preventDefault();
    folders.dispose().catch(error => console.error("[file undo cleanup]", error)).finally(() => app.quit());
  });
  const folderActions = {
    canUndoTrash: folders.canUndoTrash,
    undoTrash: folders.undoTrash,
    trashMany: (root, paths, dirty = []) => folders.trashMany(root, paths, async files => {
      const result = await dialog.showMessageBox(mainWindow, {
        type: "warning", title: files.length === 1 ? "Delete file" : "Delete files",
        message: files.length === 1 ? "Move this file to the Recycle Bin?" : `Move these ${files.length} files to the Recycle Bin?`,
        detail: files.join("\n") + (dirty.length ? "\n\nUnsaved changes in these tabs will be discarded:\n" + dirty.join("\n") : "") +
          "\n\nUndo deletion from the navigation pane during this session.",
        buttons: ["Cancel", "Move to Recycle Bin"], cancelId: 0, defaultId: 0, noLink: true
      });
      return result.response === 1;
    }, file => shell.trashItem(file)),
    list: folders.list,
    entries: folders.entries,
    forget: folders.forget,
    search: folders.search,
    asset: folders.asset,
    read: folders.read,
    pdf: folders.pdf,
    rename: folders.rename,
    trash: (root, relative, dirty) => folders.trash(root, relative, async file => {
      const result = await dialog.showMessageBox(mainWindow, {
        type: "warning", title: "Delete file", message: "Move this file to the Recycle Bin?",
        detail: file + (dirty ? "\n\nUnsaved changes in this tab will be discarded." : ""),
        buttons: ["Cancel", "Move to Recycle Bin"], cancelId: 0, defaultId: 0, noLink: true
      });
      return result.response === 1;
    }, file => shell.trashItem(file)),
    save: folders.save,
    async choose(title) {
      const create = title !== undefined;
      const result = await dialog.showOpenDialog(mainWindow, {
        title: create ? "Choose a parent directory for " + title : "Open folder",
        buttonLabel: create ? "Create project here" : "Open folder",
        properties: ["openDirectory"]
      });
      if (result.canceled || !result.filePaths.length) return null;
      return folders.register(result.filePaths[0], title);
    }
  };
  for (const [name, action] of Object.entries(folderActions)) {
    ipcMain.handle("folders:" + name, (event, ...args) => {
      if (!mainWindow || event.senderFrame !== mainWindow.webContents.mainFrame) throw new Error("Workspace required");
      return action(...args);
    });
  }

  ipcMain.handle("projects:list", async () => listProjects());
  ipcMain.handle("projects:create", async (_event, payload) => createProject(payload ?? {}));
  ipcMain.handle("projects:update", async (_event, payload) => updateProject(payload ?? {}));
  ipcMain.handle("projects:delete", async (_event, id) => deleteProject(id));
  ipcMain.handle("notes:list", async (_event, projectId) => listNotes(projectId));
  ipcMain.handle("notes:list-view", async (_event, view, projectId) => listNotesByView(view, projectId));
  ipcMain.handle("notes:search", async (_event, query, projectId) => searchNotes(query, projectId));
  ipcMain.handle("notes:get", async (_event, id) => getNote(id));
  ipcMain.handle("notes:save", async (_event, payload) => saveNote(payload));
  ipcMain.handle("notes:rename", async (_event, id, title) => renameNote(id, title));
  ipcMain.handle("notes:delete", async (_event, id) => deleteNote(id));
  ipcMain.handle("notes:versions", async (_event, noteId) => listNoteVersions(noteId));
  ipcMain.handle("notes:restore-version", async (_event, noteId, versionId) => restoreNoteVersion(noteId, versionId));
  ipcMain.handle("notes:import", async (_event, projectId) => importFiles(projectId));
  ipcMain.handle("notes:import-history", async (_event, limit) => listImportHistory(limit));
  ipcMain.handle("notes:pick-import-files", async () => pickImportFiles());
  ipcMain.handle("notes:import-selected", async (_event, filePaths, projectId) => importSelectedFiles(filePaths ?? [], projectId));
  ipcMain.handle("notes:export", async (_event, payload) => exportCurrentNote(payload ?? {}));
  ipcMain.handle("notes:write-source", async (_event, payload) => writeSourceFile(payload ?? {}));
  ipcMain.handle("sources:list", async (_event, projectId, sourceType) => listSources(projectId, sourceType));
  ipcMain.handle("sources:search", async (_event, query, projectId, sourceType) => searchSources(query, projectId, sourceType));
  ipcMain.handle("sources:get", async (_event, id) => getSource(id));
  ipcMain.handle("sources:delete", async (_event, payload) => removeSource(payload ?? {}));
  ipcMain.handle("sources:pdf-data", async (event, id, begin, end, version) => {
    if (!mainWindow || event.senderFrame !== mainWindow.webContents.mainFrame) throw new Error("Workspace required");
    const source = await getSource(id);
    if (source?.sourceType !== "pdf") throw new Error("PDF source not found");
    return require("../storage/folders.cjs").pdfChunk(source.filePath, begin, end, version);
  });
  ipcMain.handle("shell:open-path", async (_event, filePath) => {
    if (!filePath || typeof filePath !== "string") {
      return { ok: false, error: "Invalid path" };
    }
    const error = await shell.openPath(filePath);
    return error ? { ok: false, error } : { ok: true };
  });
}

function buildMenu() {
  const template = [
    {
      label: "Workspace",
      submenu: [
        {
          label: "Open Offline Workspace",
          click: async () => {
            if (mainWindow) mainWindow.focus();
            else await createWindow();
          }
        },
        {
          label: "Open NotebookLM",
          click: () => openNotebook().catch((error) => console.error("[notebook]", error))
        },
        { type: "separator" },
        { role: "reload" },
        { role: "toggleDevTools" }
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

app.whenReady().then(async () => {
  registerIpcHandlers();
  buildMenu();
  await createWindow();

  app.on("activate", async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
