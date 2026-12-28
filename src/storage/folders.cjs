const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID, createHash } = require("node:crypto");

const ignored = new Set(["node_modules", "__pycache__"]);
const types = new Set([".md", ".markdown", ".txt", ".html", ".htm", ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".webp"]);
const editable = new Set([".md", ".markdown", ".txt"]);
const extension = name => path.extname(name).toLowerCase();
const revision = data => createHash("sha256").update(data).digest("hex");

function validName(name) {
  return typeof name === "string" && name.length > 0 && !name.startsWith(".") &&
    !/[<>:"/\\|?*\x00-\x1f]|[. ]$/.test(name) && !ignored.has(name.toLowerCase()) &&
    !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name);
}

async function resolveEntry(root, relative, directory) {
  const parts = relative === "" && directory ? [] : relative.split("/");
  let current = root;
  if (await fs.realpath(root) !== root) throw new Error("Folder location changed. Open it again.");
  for (const part of parts) {
    if (!validName(part)) throw new Error("Invalid project path");
    current = path.join(current, part);
    if ((await fs.lstat(current)).isSymbolicLink()) throw new Error("Linked paths are not supported");
  }
  const stat = await fs.stat(current);
  if (directory ? !stat.isDirectory() : !stat.isFile() || !types.has(extension(current))) {
    throw new Error("Unsupported entry");
  }
  return current;
}

async function replace(file, data, check) {
  const temp = path.join(path.dirname(file), "." + randomUUID() + ".tmp");
  try {
    await fs.writeFile(temp, data, { flag: "wx" });
    if (check) await check();
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
}

const stamp = stat => [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(":");

async function pdfChunk(file, begin, end, expected) {
  if (extension(file) !== ".pdf" || !Number.isSafeInteger(begin) || !Number.isSafeInteger(end) ||
      begin < 0 || end <= begin || end - begin > 1024 * 1024) throw new Error("Invalid PDF range");
  const handle = await fs.open(file, "r");
  try {
    const stat = await handle.stat();
    const version = stamp(stat);
    if (!stat.isFile() || begin >= stat.size) throw new Error("Empty or invalid PDF");
    if (expected !== undefined && expected !== version) throw new Error("PDF changed on disk. Reload from disk.");
    const bytes = new Uint8Array(Math.min(end, stat.size) - begin);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, begin + offset);
      if (!bytesRead) throw new Error("Incomplete PDF range");
      offset += bytesRead;
    }
    if (version !== stamp(await handle.stat())) throw new Error("PDF changed during read");
    return { data: bytes.buffer, size: stat.size, version };
  } finally { await handle.close(); }
}

function folderStore(userData) {
  const registry = path.join(userData, "folders.json");
  let searchId = 0;
  let queue = Promise.resolve();
  function serialize(action) {
    const pending = queue.then(action);
    queue = pending.catch(() => {});
    return pending;
  }
  async function list() {
    try {
      const roots = JSON.parse(await fs.readFile(registry, "utf8"));
      if (!Array.isArray(roots) || !roots.every(p => typeof p === "string" && path.isAbsolute(p))) {
        throw new Error("Invalid folders.json");
      }
      return roots;
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  }
  async function resolve(root, relative, directory = false) {
    if (!(await list()).includes(root)) throw new Error("Open this folder first");
    return resolveEntry(root, relative, directory);
  }
  const deleted = require("./file-trash.cjs").fileTrash(userData, resolve, stamp);
  return {
    canUndoTrash: root => deleted.canUndo(root),
    trashMany: (root, paths, confirm, move) => serialize(() => deleted.trash(root, paths, confirm, move)),
    undoTrash: root => serialize(() => deleted.undo(root)),
    dispose: () => serialize(() => deleted.dispose()),
    list,
    register: (parent, title) => serialize(async () => {
      const roots = await list();
      const folder = await fs.realpath(parent);
      if (!(await fs.stat(folder)).isDirectory()) throw new Error("Select a directory");
      let root = folder;
      if (title !== undefined) {
        if (!validName(title)) throw new Error("Choose a valid folder name");
        root = path.join(folder, title);
        await fs.mkdir(root);
      }
      root = await fs.realpath(root);
      await replace(registry, JSON.stringify([root, ...roots.filter(p => p !== root)], null, 2));
      return root;
    }),
    forget: root => serialize(async () => {
      await replace(registry, JSON.stringify((await list()).filter(p => p !== root), null, 2));
    }),
    async entries(root, relative) {
      const dir = await resolve(root, relative, true);
      const entries = await fs.readdir(dir, { withFileTypes: true });
      return entries.filter(e => validName(e.name) && !e.isSymbolicLink() &&
        (e.isDirectory() || (e.isFile() && types.has(extension(e.name)))))
        .map(e => ({ name: e.name, directory: e.isDirectory() }))
        .sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    },

    async search(root, query, content) {
      const id = ++searchId;
      if (query === null) return [];
      const needle = query.toLowerCase();
      const hits = [];
      const pending = [""];
      while (pending.length && id === searchId) {
        const folder = pending.pop();
        let entries;
        try {
          entries = await fs.readdir(await resolve(root, folder, true), { withFileTypes: true });
        } catch (error) { if (!folder) throw error; continue; }
        for (const entry of entries) {
          if (id !== searchId || hits.length >= 100) return hits;
          if (!validName(entry.name) || entry.isSymbolicLink()) continue;
          const name = folder ? folder + "/" + entry.name : entry.name;
          if (entry.isDirectory()) { pending.push(name); continue; }
          if (!entry.isFile() || !types.has(extension(name))) continue;
          if (!content) {
            if (name.toLowerCase().includes(needle)) hits.push({ path: name });
          } else if (editable.has(extension(name))) {
            try {
              const file = await resolveEntry(root, name, false);
              const lines = (await fs.readFile(file, "utf8")).split("\n");
              for (let n = 0; n < lines.length && hits.length < 100; n++) {
                const at = lines[n].toLowerCase().indexOf(needle);
                if (at >= 0) hits.push({ path: name, line: n + 1, snippet: lines[n].slice(Math.max(0, at - 35), at + 85) });
              }
            } catch { /* Skip files removed or inaccessible during the scan. */ }
          }
        }
      }
      return hits;
    },
    async asset(root, dir, bytes, mime) {
      const ext = new Map([["image/png","png"],["image/jpeg","jpg"],["image/webp","webp"],["image/gif","gif"]]).get(mime);
      if (!ext || !(bytes instanceof ArrayBuffer) || !bytes.byteLength) throw new Error("Unsupported image");
      const parent = await resolve(root, dir, true);
      try { await fs.mkdir(path.join(parent, "assets")); }
      catch (error) { if (error.code !== "EEXIST") throw error; }
      const dest = await resolve(root, dir ? dir + "/assets" : "assets", true);
      for (let attempt = 0; attempt < 5; attempt++) {
        const name = randomUUID() + "." + ext;
        try {
          // Exclusive creation also protects simultaneous pastes from overwriting files.
          await fs.writeFile(path.join(dest, name), Buffer.from(bytes), { flag: "wx" });
          return "assets/" + name;
        } catch (error) {
          if (error.code !== "EEXIST") throw error;
        }
      }
      throw new Error("Could not create a unique image filename. Please paste again.");
    },
    rename: (root, relative, name) => serialize(async () => {
      const file = await resolve(root, relative);
      if (!validName(name) || extension(name) !== extension(file)) throw new Error("Choose a valid name with the same file extension.");
      const destination = path.join(path.dirname(file), name);
      if (file === destination) return relative;
      const existing = await fs.lstat(destination).catch(error => {
        if (error.code !== "ENOENT") throw error;
      });
      if (existing) {
        const caseChange = file.toLowerCase() === destination.toLowerCase() && !existing.isSymbolicLink() &&
          await fs.realpath(file) === await fs.realpath(destination);
        if (!caseChange) throw new Error("A file or folder with that name already exists.");
      }
      await fs.rename(file, destination);
      return path.posix.join(path.posix.dirname(relative), name);
    }),
    trash: (root, relative, confirm, move) => serialize(async () => {
      const file = await resolve(root, relative);
      const before = stamp(await fs.stat(file));
      if (!await confirm(file)) return false;
      const current = await resolve(root, relative);
      if (current !== file || stamp(await fs.stat(current)) !== before) throw new Error("File changed. Check it before deleting.");
      await move(current);
      return true;
    }),
    async pdf(root, relative, begin, end, version) {
      return pdfChunk(await resolve(root, relative), begin, end, version);
    },
    async read(root, relative) {
      const file = await resolve(root, relative);
      const ext = extension(file);
      if (ext === ".pdf") throw new Error("Use PDF range reads");
      const data = await fs.readFile(file);
      if (!editable.has(ext) && ![".html", ".htm"].includes(ext)) {
        return { kind: "image", data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), mime: "image/" + ext.slice(1).replace(/^jpg$/, "jpeg") };
      }
      const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
      if (text.includes("\0")) throw new Error("Only UTF-8 text files are supported");
      return { kind: "text", text: text.replace(/\r\n/g, "\n"), revision: revision(data) };
    },
    save: (root, relative, text, expected) => serialize(async () => {
      if (typeof text !== "string" || !(editable.has(extension(relative)) || (expected === null && extension(relative) === ".html"))) throw new Error("Only Markdown and text are editable");
      let data;
      if (expected === null) {
        if (!relative.split("/").every(validName)) throw new Error("Invalid project path");
        const name = path.posix.basename(relative);
        if (!validName(name) || ![".md", ".html"].includes(extension(name))) throw new Error("Choose a Markdown or HTML filename");
        const parent = await resolve(root, relative.slice(0, -name.length).replace(/\/$/, ""), true);
        data = Buffer.from(text);
        await fs.writeFile(path.join(parent, name), data, { flag: "wx" });
      } else {
        const file = await resolve(root, relative);
        const verify = async () => {
          const bytes = await fs.readFile(file);
          if (revision(bytes) !== expected) throw new Error("File changed on disk. Reload it or save a copy.");
          return bytes;
        };
        const previous = await verify();
        const bom = previous.subarray(0, 3).equals(Buffer.from([239, 187, 191])) ? "\uFEFF" : "";
        data = Buffer.from(bom + (previous.includes("\r\n") ? text.replace(/\r?\n/g, "\r\n") : text));
        await replace(file, data, verify);
      }
      return revision(data);
    })
  };
}

module.exports = { folderStore, pdfChunk };
