const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("iNoteBook", {
  folders: {
    list: () => ipcRenderer.invoke("folders:list"),
    choose: title => ipcRenderer.invoke("folders:choose", title),
    forget: root => ipcRenderer.invoke("folders:forget", root),
    entries: (root, dir) => ipcRenderer.invoke("folders:entries", root, dir),
    read: (root, file) => ipcRenderer.invoke("folders:read", root, file),
    save: (root, file, text, revision) => ipcRenderer.invoke("folders:save", root, file, text, revision)
  },
  listProjects: () => ipcRenderer.invoke("projects:list"),
  createProject: (payload) => ipcRenderer.invoke("projects:create", payload),
  updateProject: (payload) => ipcRenderer.invoke("projects:update", payload),
  deleteProject: (id) => ipcRenderer.invoke("projects:delete", id),
  listNotes: (projectId) => ipcRenderer.invoke("notes:list", projectId),
  listNotesByView: (view, projectId) => ipcRenderer.invoke("notes:list-view", view, projectId),
  searchNotes: (query, projectId) => ipcRenderer.invoke("notes:search", query, projectId),
  getNote: (id) => ipcRenderer.invoke("notes:get", id),
  saveNote: (payload) => ipcRenderer.invoke("notes:save", payload),
  deleteNote: (id) => ipcRenderer.invoke("notes:delete", id),
  listNoteVersions: (noteId) => ipcRenderer.invoke("notes:versions", noteId),
  restoreNoteVersion: (noteId, versionId) => ipcRenderer.invoke("notes:restore-version", noteId, versionId),
  importNotes: (projectId) => ipcRenderer.invoke("notes:import", projectId),
  importHistory: (limit) => ipcRenderer.invoke("notes:import-history", limit),
  pickImportFiles: () => ipcRenderer.invoke("notes:pick-import-files"),
  importSelectedNotes: (filePaths, projectId) => ipcRenderer.invoke("notes:import-selected", filePaths, projectId),
  exportNote: (payload) => ipcRenderer.invoke("notes:export", payload),
  writeSourceFile: (payload) => ipcRenderer.invoke("notes:write-source", payload),
  listSources: (projectId, sourceType) => ipcRenderer.invoke("sources:list", projectId, sourceType),
  searchSources: (query, projectId, sourceType) => ipcRenderer.invoke("sources:search", query, projectId, sourceType),
  getSource: (id) => ipcRenderer.invoke("sources:get", id),
  deleteSource: (payload) => ipcRenderer.invoke("sources:delete", payload),
  getSourcePdfData: (id) => ipcRenderer.invoke("sources:pdf-data", id),
  openSourceFile: (filePath) => ipcRenderer.invoke("shell:open-path", filePath)
});
