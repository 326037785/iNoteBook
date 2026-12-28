const fs = require("node:fs/promises");
const path = require("node:path");

// Originals go to the system Recycle Bin; temporary copies support session undo.
function fileTrash(userData, resolve, stamp) {
  const history = [];
  let cache;
  const canUndo = root => history.some(batch => batch.root === root);
  const discard = batch => fs.rm(batch.directory, { recursive: true, force: true }).catch(() => {});

  return {
    canUndo,
    async trash(root, paths, confirm, move) {
      if (!Array.isArray(paths) || !paths.length || !paths.every(p => typeof p === "string" && p)) {
        throw new Error("Select files to delete.");
      }
      const entries = [];
      for (const relative of new Set(paths)) {
        const file = await resolve(root, relative);
        entries.push({ relative, file, stamp: stamp(await fs.stat(file)) });
      }
      if (!await confirm(entries.map(entry => entry.file))) return { paths: [], canUndo: canUndo(root) };
      const verify = async entry => {
        const file = await resolve(root, entry.relative);
        if (file !== entry.file || stamp(await fs.stat(file)) !== entry.stamp) {
          throw new Error("File changed. Check it before deleting: " + entry.relative);
        }
      };
      if (!cache) cache = await fs.mkdtemp(path.join(userData, "file-undo-"));
      const batch = { root, directory: await fs.mkdtemp(path.join(cache, "batch-")), entries: [] };
      try {
        // Finish backups and validate the whole selection before moving any files.
        for (const [index, entry] of entries.entries()) {
          await verify(entry);
          entry.backup = path.join(batch.directory, String(index));
          await fs.copyFile(entry.file, entry.backup, fs.constants.COPYFILE_EXCL);
        }
        for (const entry of entries) await verify(entry);
      } catch (error) {
        await discard(batch);
        throw error;
      }
      let error;
      for (const entry of entries) {
        try {
          await verify(entry);
          await move(entry.file);
          batch.entries.push(entry);
        } catch (err) { error = entry.relative + ": " + err.message; break; }
      }
      if (batch.entries.length) {
        history.push(batch);
        if (history.length > 20) await discard(history.shift());
        for (const entry of entries.slice(batch.entries.length)) await fs.rm(entry.backup, { force: true }).catch(() => {});
      } else await discard(batch);
      return { paths: batch.entries.map(entry => entry.relative), error, canUndo: canUndo(root) };
    },
    async undo(root) {
      const batch = [...history].reverse().find(entry => entry.root === root);
      if (!batch) return { paths: [], canUndo: false };
      const restored = [];
      const remaining = [];
      const errors = [];
      for (const entry of batch.entries) {
        try {
          const dir = path.posix.dirname(entry.relative);
          const parent = await resolve(root, dir === "." ? "" : dir, true);
          // Never replace a file created after deletion, including linked paths.
          await fs.copyFile(entry.backup, path.join(parent, path.posix.basename(entry.relative)), fs.constants.COPYFILE_EXCL);
          restored.push(entry.relative);
        } catch (error) {
          remaining.push(entry);
          errors.push(entry.relative + ": " + (error.code === "EEXIST" ? "Name already exists; existing file kept." : error.message));
        }
      }
      batch.entries = remaining;
      if (!remaining.length) {
        history.splice(history.indexOf(batch), 1);
        await discard(batch);
      }
      return { paths: restored, error: errors.join("\n") || undefined, canUndo: canUndo(root) };
    },
    async dispose() {
      history.length = 0;
      if (cache) await fs.rm(cache, { recursive: true, force: true });
    }
  };
}

module.exports = { fileTrash };
