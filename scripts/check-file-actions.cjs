// Run after build:renderer. All files and application data are disposable.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

if (!process.versions.electron) {
  const profile = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "inotebook-file-actions-"));
  const env = { ...process.env, INOTEBOOK_CHECK_DIR: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  try {
    const result = require("node:child_process").spawnSync(require("electron"), [__filename], { env, stdio: "inherit", timeout: 60000 });
    if (result.error) throw result.error;
    assert.equal(result.status, 0);
  } finally { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); }
} else {
  const { app, dialog, shell } = require("electron");
  const profile = process.env.INOTEBOOK_CHECK_DIR;
  let root = path.join(profile, "project");
  fs.mkdirSync(path.join(root, "assets"), { recursive: true });
  root = fs.realpathSync.native(root);
  fs.mkdirSync(path.join(profile, "bin"));
  fs.writeFileSync(path.join(root, "note.md"), "Original feedback");
  for (let i = 0; i < 5; i++) fs.writeFileSync(path.join(root, "assets", `${i}.png`), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"));
  app.setAppPath(path.resolve(__dirname, ".."));
  app.setPath("userData", profile);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] });
  let confirmations = 0;
  dialog.showMessageBox = async (_, options) => {
    assert.equal(options.cancelId, 0);
    assert.equal(options.defaultId, 0);
    assert(options.detail.includes(path.join(root, "assets", "0.png")));
    return { response: confirmations++ === 0 ? 0 : 1 };
  };
  shell.trashItem = async file => {
    assert.equal(path.dirname(file), path.join(root, "assets"));
    fs.renameSync(file, path.join(profile, "bin", path.basename(file)));
  };
  app.once("browser-window-created", (_, win) => {
    win.hide();
    win.webContents.setBackgroundThrottling(false);
    win.webContents.once("did-finish-load", () => verify(win, root).then(() => {
      assert.equal(confirmations, 2);
      win.close();
    }).catch(error => { console.error(error); app.exit(1); }));
  });
  require("../src/main/main.cjs");
}

async function verify(win, root) {
  const wc = win.webContents;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const run = fn => wc.executeJavaScript("(" + fn.toString() + ")()", true);
  const key = async (keyCode, modifiers = []) => {
    wc.sendInputEvent({ type: "keyDown", keyCode, modifiers });
    wc.sendInputEvent({ type: "keyUp", keyCode, modifiers });
    await wait(180);
  };
  await run(async () => {
    window.waitForCheck = async fn => {
      for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 40)); }
      throw Error("Timed out: " + fn);
    };
    window.clickCheck = async (selector, text) => {
      let button;
      await waitForCheck(() => button = [...document.querySelectorAll(selector)].find(el => !el.disabled && (!text || el.textContent === text)));
      button.click();
      await new Promise(r => setTimeout(r, 120));
    };
    await clickCheck("button", "Open Folder");
    await clickCheck(".file-tree button", "note.md");
    await clickCheck(".view-modes button", "Edit");
    document.querySelector("textarea.editor").focus();
  });
  await key("a", ["control"]);
  await key("Backspace");
  assert.equal(await run(() => document.querySelector("textarea.editor").value), "");
  await key("z", ["control"]);
  assert.equal(await run(() => document.querySelector("textarea.editor").value), "Original feedback");
  console.log("Editor Ctrl+A, clear and Ctrl+Z restore text OK");
  await run(async () => {
    await clickCheck(".file-tree button", "assets");
    await waitForCheck(() => document.querySelectorAll('[data-file-path^="assets/"]').length === 5);
    window.pickCheck = (name, options) => {
      const button = document.querySelector(`[data-file-path="assets/${name}.png"]`);
      button.focus();
      button.dispatchEvent(new MouseEvent("click", { bubbles: true, ...options }));
    };
    pickCheck(0, { ctrlKey: true });
    await new Promise(r => setTimeout(r, 80));
    pickCheck(2, { ctrlKey: true });
  });
  await wait(120);
  assert.equal(await run(() => document.querySelectorAll('.file-tree [aria-pressed=true]').length), 2);
  await run(() => pickCheck(4, { shiftKey: true }));
  await wait(100);
  assert.deepEqual(await run(() => [...document.querySelectorAll('.file-tree [aria-pressed=true]')].map(el => el.dataset.filePath)), ["assets/2.png", "assets/3.png", "assets/4.png"]);
  await run(() => pickCheck(0, { ctrlKey: true, shiftKey: true }));
  await wait(100);
  assert.equal(await run(() => document.querySelectorAll('.file-tree [aria-pressed=true]').length), 5);
  assert.equal(await run(() => document.querySelector(".current-tab").textContent), "note.md");
  await key("Delete");
  assert.equal(fs.readdirSync(path.join(root, "assets")).length, 5);
  assert.equal(await run(() => document.querySelectorAll('.file-tree [aria-pressed=true]').length), 5);
  await run(async () => {
    document.querySelector('[data-file-path="assets/1.png"]').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    await clickCheck(".file-menu button", "Delete 5 files…");
    await waitForCheck(() => !document.querySelector('[data-file-path^="assets/"]'));
  });
  assert.equal(fs.readdirSync(path.join(root, "assets")).length, 0);
  await run(() => document.querySelector("textarea.editor").focus());
  await key("z", ["control"]);
  assert.equal(fs.readdirSync(path.join(root, "assets")).length, 0);
  await run(() => document.querySelector(".folder-contents").focus());
  await key("z", ["control"]);
  await run(async () => await waitForCheck(() => document.querySelectorAll('[data-file-path^="assets/"]').length === 5));
  assert.equal(fs.readdirSync(path.join(root, "assets")).length, 5);
  console.log("Ctrl/Shift selection, cancellation, batch delete and navigation Ctrl+Z OK");
  await run(() => document.querySelector(".folder-contents").focus());
  await key("a", ["control"]);
  assert.equal(await run(() => document.querySelectorAll('.file-tree [aria-pressed=true]').length), 6);
  await run(async () => {
    await clickCheck(".file-tree button", "assets");
    document.querySelector(".folder-contents").focus();
  });
  await key("a", ["control"]);
  assert.equal(await run(() => document.querySelectorAll('.file-tree [aria-pressed=true]').length), 1);
  await run(() => {
    window.confirm = () => true;
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "w", ctrlKey: true }));
  });
  console.log("Select all excludes collapsed files OK");
}
