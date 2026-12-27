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

function folderStore(userData) {
  const registry = path.join(userData, "folders.json");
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
  return {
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
    async read(root, relative) {
      const file = await resolve(root, relative);
      const data = await fs.readFile(file);
      const ext = extension(file);
      if (ext === ".pdf") return { kind: "pdf", data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) };
      if (!editable.has(ext) && ![".html", ".htm"].includes(ext)) {
        return { kind: "image", url: "data:image/" + ext.slice(1).replace(/^jpg$/, "jpeg") + ";base64," + data.toString("base64") };
      }
      const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
      if (text.includes("\0")) throw new Error("Only UTF-8 text files are supported");
      return { kind: "text", text: text.replace(/\r\n/g, "\n"), revision: revision(data) };
    },
    save: (root, relative, text, expected) => serialize(async () => {
      if (typeof text !== "string" || !editable.has(extension(relative))) throw new Error("Only Markdown and text are editable");
      let data;
      if (expected === null) {
        if (!relative.split("/").every(validName)) throw new Error("Invalid project path");
        const name = path.posix.basename(relative);
        if (!validName(name) || extension(name) !== ".md") throw new Error("Choose a valid Markdown filename");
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

module.exports = { folderStore };
