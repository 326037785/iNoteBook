const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { folderStore } = require("../src/storage/folders.cjs");

test("Batch deletion is cancellable, undoable and never overwrites replacement files", async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "inotebook-trash-"));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const store = folderStore(base);
  const root = await store.register(base, "project");
  await fs.mkdir(path.join(root, "assets"));
  const paths = Array.from({ length: 5 }, (_, i) => `assets/${i}.png`);
  for (const file of paths) await fs.writeFile(path.join(root, file), file);
  const bin = path.join(base, "bin");
  await fs.mkdir(bin);
  const move = file => fs.rename(file, path.join(bin, path.basename(file)));
  const yes = async () => true;
  assert.deepEqual((await store.trashMany(root, paths, async () => false, move)).paths, []);
  assert.equal(store.canUndoTrash(root), false);
  await assert.rejects(store.trashMany(root, [paths[0], "../folders.json"], yes, move));
  await assert.rejects(store.trashMany(root, ["assets"], yes, move));
  assert.equal((await fs.readdir(path.join(root, "assets"))).length, 5);
  await assert.rejects(store.trashMany(root, paths, async () => {
    await fs.writeFile(path.join(root, paths[4]), "changed");
    return true;
  }, move), /changed/);
  assert.equal((await fs.readdir(bin)).length, 0);
  await fs.writeFile(path.join(root, paths[4]), paths[4]);

  const deleted = await store.trashMany(root, [...paths, paths[0]], yes, move);
  assert.deepEqual(deleted.paths, paths);
  assert.equal(deleted.canUndo, true);
  assert.deepEqual(await fs.readdir(path.join(root, "assets")), []);
  await fs.writeFile(path.join(root, paths[0]), "replacement");
  const restored = await store.undoTrash(root);
  assert.deepEqual(restored.paths, paths.slice(1));
  assert.match(restored.error, /already exists/);
  assert.equal(restored.canUndo, true);
  assert.equal(await fs.readFile(path.join(root, paths[0]), "utf8"), "replacement");
  await fs.rename(path.join(root, paths[0]), path.join(base, "replacement.png"));
  assert.deepEqual((await store.undoTrash(root)).paths, [paths[0]]);
  assert.equal(store.canUndoTrash(root), false);
  for (const file of paths) assert.equal(await fs.readFile(path.join(root, file), "utf8"), file);

  const partial = await store.trashMany(root, paths, yes, async file => {
    if (file.endsWith("2.png")) throw new Error("file locked");
    await move(file);
  });
  assert.deepEqual(partial.paths, paths.slice(0, 2));
  assert.match(partial.error, /locked/);
  assert.equal((await fs.readdir(path.join(root, "assets"))).length, 3);
  assert.deepEqual((await store.undoTrash(root)).paths, paths.slice(0, 2));

  await store.trashMany(root, [paths[0]], yes, move);
  await store.trashMany(root, [paths[1]], yes, move);
  assert.deepEqual((await store.undoTrash(root)).paths, [paths[1]]);
  assert.deepEqual((await store.undoTrash(root)).paths, [paths[0]]);
  await store.trashMany(root, [paths[0]], yes, move);
  await fs.rename(path.join(root, "assets"), path.join(root, "original-assets"));
  await fs.symlink(bin, path.join(root, "assets"), "junction");
  const linked = await store.undoTrash(root);
  assert.equal(linked.paths.length, 0);
  assert.match(linked.error, /Linked paths/);
  assert.equal(linked.canUndo, true);
  await store.dispose();
  assert.equal(store.canUndoTrash(root), false);
  assert.equal((await fs.readdir(base)).some(name => name.startsWith("file-undo-")), false);
});

test("Image pastes keep separate files and retry occupied names without overwriting", async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "inotebook-images-"));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const store = folderStore(base);
  const root = await store.register(base, "project");
  await fs.mkdir(path.join(root, "notes"));
  const bytes = Uint8Array.of(1, 2, 3).buffer;
  const names = await Promise.all(Array.from({ length: 5 }, () => store.asset(root, "notes", bytes, "image/png")));
  assert.equal(new Set(names).size, 5);
  for (const name of names) assert.deepEqual((await store.read(root, "notes/" + name)).data, bytes);

  const write = fs.writeFile;
  let occupied;
  const mocked = t.mock.method(fs, "writeFile", async (file, data, options) => {
    if (!occupied) {
      occupied = file;
      await write(file, "existing image", { flag: "wx" });
    }
    return write(file, data, options);
  });
  const retried = await store.asset(root, "notes", bytes, "image/png");
  assert.equal(mocked.mock.callCount(), 2);
  assert.equal(await fs.readFile(occupied, "utf8"), "existing image");
  assert.deepEqual((await store.read(root, "notes/" + retried)).data, bytes);
  mocked.mock.restore();

  const repeated = t.mock.method(fs, "writeFile", async () => { throw Object.assign(new Error("occupied"), { code: "EEXIST" }); });
  await assert.rejects(store.asset(root, "notes", bytes, "image/png"), /unique image filename/);
  assert.equal(repeated.mock.callCount(), 5);
  repeated.mock.restore();

  const denied = t.mock.method(fs, "writeFile", async () => { throw Object.assign(new Error("denied"), { code: "EACCES" }); });
  await assert.rejects(store.asset(root, "notes", bytes, "image/png"), { code: "EACCES" });
  assert.equal(denied.mock.callCount(), 1);
  denied.mock.restore();
});

test("Folder projects keep originals on disk and protect conflicting edits", async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "inotebook-folders-"));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const store = folderStore(base);
  const root = await store.register(base, "知识库");
  await assert.rejects(store.register(base, "知识库"), { code: "EEXIST" });
  await store.register(root);
  assert.deepEqual(await folderStore(base).list(), [root]);
  assert.deepEqual(await fs.readdir(root), []);
  await fs.mkdir(path.join(root, "章节"));
  await fs.mkdir(path.join(root, ".git"));
  await fs.mkdir(path.join(root, "node_modules"));
  await fs.writeFile(path.join(root, "code.py"), "print(1)");
  await store.save(root, "第一篇.md", "正文", null);
  await store.save(root, "章节/第二篇.md", "内容", null);
  assert.deepEqual((await store.entries(root, "")).map(entry => entry.name), ["章节", "第一篇.md"]);
  await assert.rejects(store.save(root, "第一篇.md", "duplicate", null), { code: "EEXIST" });
  await assert.rejects(store.save(root, "../outside.md", "outside", null));
  await assert.rejects(store.read(root, "../folders.json"));
  await assert.rejects(store.read(base, "folders.json"));
  await fs.symlink(base, path.join(root, "linked"), "junction");
  await assert.rejects(store.save(root, "linked/outside.md", "outside", null));
  const name = "章节/笔记.txt";
  const file = path.join(root, name);
  await fs.writeFile(file, "\uFEFFa\r\nb");
  const original = await store.read(root, name);
  assert.equal(original.text, "a\nb");
  const rev = await store.save(root, name, "a\nb\nc", original.revision);
  assert.equal(await fs.readFile(file, "utf8"), "\uFEFFa\r\nb\r\nc");
  await fs.writeFile(file, "external");
  await assert.rejects(store.save(root, name, "conflict", rev), /changed on disk/);
  await store.save(root, "章节/检索.md", "first\n中文检索\nlast", null);
  assert.deepEqual(await store.search(root, "检索", true), [{ path: "章节/检索.md", line: 2, snippet: "中文检索" }]);
  assert.deepEqual(await store.search(root, "章节/检", false), [{ path: "章节/检索.md" }]);
  await assert.rejects(store.search(base, "", false));
  await assert.rejects(store.asset(root, "linked", new ArrayBuffer(1), "image/png"));
  await assert.rejects(store.asset(root, "", new ArrayBuffer(1), "text/html"));
  const bytes = Uint8Array.of(1,2,3).buffer;
  const asset = await store.asset(root, "章节", bytes, "image/png");
  assert.match(asset, /^assets\/[\w-]+\.png$/);
  assert.deepEqual((await store.read(root, "章节/" + asset)).data, bytes);
  await store.save(root, "lesson.html", "<html></html>", null);
  await assert.rejects(store.save(root, "lesson.html", "overwrite", null), { code: "EEXIST" });
  await fs.writeFile(path.join(root, "sample.pdf"), "0123456789");
  const first = await store.pdf(root, "sample.pdf", 0, 4);
  assert.equal(Buffer.from(first.data).toString(), "0123");
  const tail = await store.pdf(root, "sample.pdf", 7, 14, first.version);
  assert.equal(Buffer.from(tail.data).toString(), "789");
  await assert.rejects(store.pdf(root, "sample.pdf", -1, 1));
  await assert.rejects(store.pdf(root, "sample.pdf", 0, 1024 * 1024 + 1));
  await assert.rejects(store.pdf(root, "第一篇.md", 0, 4));
  await fs.appendFile(path.join(root, "sample.pdf"), "new");
  await assert.rejects(store.pdf(root, "sample.pdf", 4, 8, first.version), /changed/);
  const cancel = async () => false;
  const yes = async () => true;
  const unexpected = () => assert.fail("Unexpected trash operation");
  assert.equal(await store.trash(root, "sample.pdf", cancel, unexpected), false);
  await assert.rejects(store.trash(root, "章节", yes, unexpected));
  await assert.rejects(store.trash(root, "../folders.json", yes, unexpected));
  await assert.rejects(store.trash(root, "linked/sample.pdf", yes, unexpected));
  await assert.rejects(store.trash(root, "sample.pdf", async file => {
    await fs.appendFile(file, "changed during confirmation");
    return true;
  }, unexpected), /changed/);
  await assert.rejects(store.trash(root, "sample.pdf", yes, async () => { throw Error("trash unavailable"); }), /unavailable/);
  assert.equal(await store.trash(root, "sample.pdf", yes, file => fs.rename(file, path.join(base, "removed.pdf"))), true);
  const renamed = await store.rename(root, "章节/检索.md", "知识点.md");
  assert.equal(renamed, "章节/知识点.md");
  assert.equal((await store.read(root, renamed)).text, "first\n中文检索\nlast");
  await assert.rejects(store.read(root, "章节/检索.md"));
  await assert.rejects(store.rename(root, renamed, "../越界.md"));
  await assert.rejects(store.rename(root, renamed, "bad.txt"));
  await assert.rejects(store.rename(root, "章节", "目录"));
  await assert.rejects(store.rename(root, "linked/知识点.md", "bad.md"));
  await assert.rejects(store.rename(root, renamed, "第二篇.md"), /already exists/);
  assert.equal((await store.read(root, "章节/第二篇.md")).text, "内容");
  await store.forget(root);
  assert.deepEqual(await store.list(), []);
  assert.equal(await fs.readFile(file, "utf8"), "external");
  assert.equal(await fs.readFile(path.join(root, "第一篇.md"), "utf8"), "正文");
});
