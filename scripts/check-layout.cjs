// Run with Node after build:renderer. Each Electron run uses a disposable profile.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

if (!process.versions.electron) {
  const profile = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "inotebook-layout-"));
  const env = { ...process.env, INOTEBOOK_CHECK_DIR: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  try {
    for (const step of ["layout", "restore"]) {
      const result = spawnSync(require("electron"), [__filename, step], { env, stdio: "inherit", timeout: 45000 });
      if (result.error) throw result.error;
      assert.equal(result.status, 0, step);
    }
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
} else {
  const { app } = require("electron");
  app.setAppPath(path.resolve(__dirname, ".."));
  app.setPath("userData", process.env.INOTEBOOK_CHECK_DIR);
  app.once("browser-window-created", (_, win) => {
    win.hide();
    win.webContents.setBackgroundThrottling(false);
    win.webContents.once("did-finish-load", () => {
      verify(win, process.argv.includes("restore")).then(() => win.close()).catch(error => {
        console.error(error);
        app.exit(1);
      });
    });
  });
  require("../src/main/main.cjs");
}

async function verify(win, restore) {
  const wc = win.webContents;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const run = fn => wc.executeJavaScript("(" + fn.toString() + ")()", true);
  async function viewport(width, height) {
    wc.enableDeviceEmulation({ screenPosition: "desktop", viewSize: { width, height }, scale: 1 });
    await wait(150);
    assert.deepEqual(await run(() => [innerWidth, innerHeight]), [width, height]);
  }
  for (let n = 0; n < 50 && !await run(() => !!document.querySelector(".project-open")); n++) await wait(80);
  if (restore) await run(async () => {
    const api = window.iNoteBook;
    const [project] = await api.listProjects();
    for (const content of ["First test note", "Second test note"]) {
      await api.saveNote({ projectId: project.id, title: "New note", content });
    }
  });
  await run(() => document.querySelector(".project-open").click());
  await wait(100);
  if (restore) {
    const saved = JSON.parse(fs.readFileSync(path.join(process.env.INOTEBOOK_CHECK_DIR, "window-layout.json")));
    console.log("Window size", win.getSize());
    const [width, height] = win.getSize();
    assert(Math.abs(width - saved.width) <= 2 && Math.abs(height - saved.height) <= 2);
    await viewport(1280, 720);
    assert.equal(await run(() => document.querySelector("aside").offsetWidth), 360);
    console.log("Restored window and sidebar");
    await run(async () => {
      const wait = () => new Promise(resolve => setTimeout(resolve, 120));
      const rows = () => [...document.querySelectorAll(".note-list-item")].filter(row =>
        row.querySelector(".note-title-text").textContent === "New note");
      const api = window.iNoteBook;
      const [project] = await api.listProjects();
      const list = async () => (await api.listNotesByView("all", project.id)).filter(n => n.title === "New note");
      const [first, second] = await list();
      if (rows().length !== 2 || !rows().every(row => row.querySelector(".note-delete").offsetWidth > 0)) {
        throw Error("Missing visible note delete action");
      }
      rows()[0].querySelector(".note-title-button").click();
      await wait();
      const editor = document.querySelector("textarea.editor");
      editor.focus();
      document.execCommand("insertText", false, "Pending ");
      await wait();
      const draft = editor.value;
      const original = window.confirm;
      let prompts = 0;
      window.confirm = text => {
        if (!text.includes("New note") || !text.includes("Last updated")) throw Error("Missing note details");
        return ++prompts > 1;
      };
      try {
        rows()[1].querySelector(".note-delete").click();
        await wait();
        if (prompts !== 1 || (await list()).length !== 2) throw Error("Cancel failed");
        rows()[1].dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        await wait();
        document.querySelector(".file-menu [role=menuitem]").click();
        await wait();
        const input = document.querySelector(".rename-dialog input");
        if (!input || input.value !== "New note") throw Error("Rename action missing");
        document.execCommand("insertText", false, "New note renamed");
        await wait();
        document.querySelector(".rename-dialog button[type=submit]").click();
        await wait();
        if ((await api.getNote(second.id)).title !== "New note renamed" ||
            (await api.getNote(first.id)).title !== "New note" || editor.value !== draft) throw Error("Wrong note renamed");
        const renamed = [...document.querySelectorAll(".note-list-item")].find(row =>
          row.querySelector(".note-title-text").textContent === "New note renamed");
        renamed.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        await wait();
        document.querySelector(".file-menu .danger").click();
        await wait();
        if (rows().length !== 1 || !(await api.getNote(first.id)) || await api.getNote(second.id) ||
            !draft.includes("Pending") || editor.value !== draft) throw Error("Wrong note removed or active draft lost");
        rows()[0].querySelector(".note-delete").click();
        await wait();
        if (prompts !== 3 || rows().length || await api.getNote(first.id) || editor.value) throw Error("Active note deletion failed");
      } finally { window.confirm = original; }
    });
    console.log("SQLite note rename, deletion, cancellation and duplicate titles OK");
    await verifyTabs(run, await wc.printToPDF({ pageRanges: "1" }));
    return;
  }

  for (const [width, height] of [[1920,1080], [1536,864], [1366,768], [1280,720], [1024,640], [768,600], [626,418]]) {
    await viewport(width, height);
    const report = await run(async () => {
      const el = selector => document.querySelector(selector);
      const click = async selector => {
        el(selector).click();
        await new Promise(resolve => setTimeout(resolve, 50));
      };
      const fits = node => node.scrollWidth <= node.clientWidth + 1;
      if (el("dialog")) {
        await click('[aria-label="Open navigation"]');
        if (!el("dialog").open) throw Error("Drawer did not open");
        await click(".drawer-close");
        if (el("dialog").open) throw Error("Drawer did not close");
      }
      if (el('[aria-label="Preview format"]')) throw Error("Preview format should start collapsed");
      await click(".main-bar > button:last-child");
      const formats = [...document.querySelectorAll('[aria-label="Preview format"]')].filter(node => node.offsetWidth);
      if (formats.length !== 1 || !el(".options-bar").contains(formats[0]) || !fits(el(".options-bar"))) throw Error("Overflow menu");
      const formatWidth = formats[0].offsetWidth;
      formats[0].value = "gfm";
      formats[0].dispatchEvent(new Event("change", { bubbles: true }));
      await click(".main-bar > button:last-child");
      if (el('[aria-label="Preview format"]')) throw Error("Preview format still visible");
      await click(".main-bar > button:last-child");
      const format = el('.options-bar [aria-label="Preview format"]');
      if (format.value !== "gfm") throw Error("Preview format lost");
      format.value = "enhanced";
      format.dispatchEvent(new Event("change", { bubbles: true }));
      await click(".main-bar > button:last-child");
      await click(".view-modes button:nth-child(2)");
      const panes = [el("textarea"), el(".preview")].map(node => node.getBoundingClientRect());
      if (panes.some(p => p.width < 240 || p.height < 130 || p.bottom > innerHeight)) throw Error("Clipped split view");
      await click(".view-modes button:last-child");
      return {
        formatWidth, drawer: !!el("dialog"), bar: el(".main-bar").offsetHeight, preview: el(".preview").offsetHeight,
        fits: fits(el(".main-bar")) && fits(document.body) && document.body.scrollHeight <= innerHeight
      };
    });
    console.log(width, height, report);
    assert.equal(report.drawer, width <= 960);
    assert(report.fits && report.bar <= 40 && report.preview > height - 90);
  }
  await viewport(1024, 640);
  const start = await run(() => document.querySelector("aside").offsetWidth);
  const pointer = (type, x, pressed) => wc.sendInputEvent({
    type, x, y: 150, button: "left", clickCount: 1, modifiers: pressed ? ["leftButtonDown"] : []
  });
  pointer("mouseDown", start, true);
  await wait(80);
  pointer("mouseMove", start + 50, true);
  await wait(100);
  pointer("mouseUp", start + 50, false);
  pointer("mouseMove", start + 120, false);
  await wait(100);
  const released = await run(() => document.querySelector("aside").offsetWidth);
  console.log("Drag and release", start, released);
  assert(Math.abs(released - start - 50) <= 1);
  await run(async () => {
    const handle = document.querySelector(".sidebar-handle");
    for (let n = 0; n < 20; n++) {
      handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  });
  await wait(100);
  assert(await run(() => document.querySelector("aside").offsetWidth === 360 &&
    document.querySelector(".main-bar").scrollWidth <= document.querySelector(".main-bar").clientWidth));
  await run(async () => {
    document.querySelector(".view-modes button:nth-child(2)").click();
    await new Promise(resolve => setTimeout(resolve, 80));
    document.querySelector("textarea.editor").focus();
    const sample = [
      "[Models](#3d_models)", "", "Paragraph\n\n".repeat(30),
      '<a name="3d_models" />', "", "### Models",
      "<b>Dataset</b> [[Link]](https://example.org/)", "<br>Description",
      '<p align="center"><img width="50%" src="javascript:bad" onerror="bad()"></p>',
      "", "~~~html", '<a name="code" />', "~~~", "", "$x^2$",
      "", "<script>window.bad = true</script>", "", "More\n\n".repeat(30)
    ].join("\n");
    document.execCommand("insertText", false, sample);
    await new Promise(resolve => setTimeout(resolve, 120));
    const preview = document.querySelector(".preview");
    const anchor = preview.querySelector('a[name$="3d_models"]');
    if (!anchor || anchor.textContent || preview.querySelector("b")?.textContent !== "Dataset" ||
        !preview.querySelector("br") || !preview.querySelector('p[align="center"]') ||
        !preview.querySelector(".katex") || !preview.querySelector("pre code")?.textContent.includes('name="code"') ||
        preview.querySelector("script, [onerror], [src^='javascript:']") || window.bad) {
      throw Error("Mixed Markdown preview failed");
    }
    preview.scrollTop = 0;
    preview.querySelector('a[href="#3d_models"]').click();
    if (!preview.scrollTop) throw Error("Named anchor did not scroll the preview");
  });
  console.log("Mixed Markdown and HTML preview OK");
  wc.disableDeviceEmulation();
  win.setSize(850, 560);
}

async function verifyTabs(run, pdf) {
  let folder = path.join(process.env.INOTEBOOK_CHECK_DIR, "documents");
  fs.mkdirSync(folder);
  folder = fs.realpathSync.native(folder);
  fs.writeFileSync(path.join(folder, "preview.pdf"), pdf);
  fs.writeFileSync(path.join(folder, "main.md"), "Paragraph\n\n".repeat(140));
  fs.writeFileSync(path.join(folder, "reference.md"), "# Reference");
  fs.mkdirSync(path.join(folder, "nested"));
  fs.writeFileSync(path.join(folder, "nested", "study.md"), "# Study\n\n检索关键词\n" + "![x](../test.png)\n\nMore\n\n".repeat(80));
  fs.writeFileSync(path.join(folder, "test.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"));
  const deletion = path.join(folder, "remove-me.md");
  fs.writeFileSync(deletion, "Delete test");
  let prompts = 0;
  const { dialog, shell } = require("electron");
  dialog.showMessageBox = async (_, options) => {
    assert.equal(options.defaultId, 0);
    assert.equal(options.cancelId, 0);
    assert(options.detail.includes(deletion) && options.detail.includes("Unsaved changes"));
    return { response: prompts++ === 0 ? 0 : 1 };
  };
  shell.trashItem = async file => {
    assert.equal(file, deletion);
    fs.renameSync(file, path.join(process.env.INOTEBOOK_CHECK_DIR, "trashed.md"));
  };
  require("electron").dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  await run(async () => {
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    async function click(selector, label) {
      for (let n = 0; n < 50; n++) {
        const element = [...document.querySelectorAll(selector)].find(e => !e.disabled && (!label || e.textContent === label));
        if (element) { element.click(); await wait(50); return; }
        await wait(50);
      }
      throw Error("Missing " + (label || selector));
    }
    await click(".back-projects");
    await click("button", "Open Folder");
    await click(".file-tree button", "main.md");
    await click(".view-modes button", "Split");
    const editor = document.querySelector("textarea");
    editor.focus();
    document.execCommand("insertText", false, "Draft ");
    await wait(80);
    editor.setSelectionRange(400, 410);
    editor.scrollTop = 430;
    const top = editor.scrollTop;
    await click(".file-tree button", "reference.md");
    await click(".file-tree button", "reference.md");
    if (document.querySelectorAll(".file-tab").length !== 2) throw Error("Duplicate tabs");
    await click(".current-tab .tab-close");
    if (!editor.offsetHeight || editor.selectionStart !== 400 || editor.selectionEnd !== 410 ||
        !top || editor.scrollTop !== top || !editor.value.includes("Draft ") || !document.querySelector(".current-tab .unsaved")) {
      throw Error("Editing state lost after returning to tab");
    }
    document.querySelector(".current-tab").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    await click(".file-menu button", "Rename…");
    const filename = document.querySelector(".rename-dialog input");
    if (filename.selectionEnd !== 4) throw Error("File extension should not be selected");
    document.execCommand("insertText", false, "reference");
    await wait(80);
    await click(".rename-dialog button", "Rename");
    await wait(100);
    if (!document.querySelector(".rename-dialog [role=alert]")) throw Error("Missing name conflict warning");
    await click(".rename-dialog button", "Cancel");
    const selected = document.querySelector('.file-tree [aria-current="page"]');
    selected.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    await click(".file-menu button", "Rename…");
    document.execCommand("insertText", false, "main-renamed");
    await wait(80);
    await click(".rename-dialog button", "Rename");
    await wait(120);
    if (!document.querySelector(".current-tab").textContent.includes("main-renamed.md") ||
        !editor.value.includes("Draft ") || !document.querySelector(".current-tab .unsaved")) throw Error("Draft lost on rename");
    await click(".main-bar button", "Save *");
    for (let n = 0; n < 50 && document.querySelector(".unsaved"); n++) await wait(50);
    const key = (key, options = { ctrlKey: true }) => window.dispatchEvent(new KeyboardEvent("keydown", { key, ...options }));
    const type = async value => {
      await wait(80);
      const input = document.querySelector("dialog input");
      input.focus();
      document.execCommand("insertText", false, value);
      await wait(400);
    };
    key("f", { ctrlKey: true, shiftKey: true });
    await type("关键词");
    await click(".hits button");
    await wait(120);
    const current = () => document.querySelector(".document-pane:not([hidden],.reference)");
    const study = current().querySelector("textarea");
    if (study.value.slice(study.selectionStart, study.selectionEnd) !== "关键词") throw Error("Search failed to select result");
    await click(".view-modes button", "Preview");
    await wait(250);
    const loaded = current().querySelectorAll('img[src^="blob:"]').length;
    if (!loaded || loaded >= 80) throw Error("Image window " + loaded);
    const menu = async selector => {
      document.querySelector(selector).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
      await wait(60);
    };
    let copied;
    Object.defineProperty(navigator.clipboard, "writeText", { configurable: true, value: async s => { copied = s; } });
    await menu(".current-tab");
    await click(".file-menu button", "Copy absolute path");
    delete navigator.clipboard.writeText;
    if (!copied?.endsWith("\\documents\\nested\\study.md")) throw Error("Absolute path incorrect");
    await menu(".current-tab");
    await click(".file-menu button", "Move to the side");
    if (!document.querySelector(".reference") || !editor.offsetHeight || !study.closest(".reference")) throw Error("Compare failed");
    await click(".reference-bar button", "Swap");
    if (current().querySelector("textarea") !== study) throw Error("Swap failed");
    await click('[aria-label="Close reference"]');
    key("ArrowLeft", { altKey: true });
    await wait(80);
    if (current().querySelector("textarea") !== editor) throw Error("Back failed");
    key("p");
    await type("nested/study");
    await click(".hits button");
    if (current().querySelector("textarea") !== study) throw Error("Quick open failed");
    key("n");
    await wait(80);
    const draft = current().querySelector("textarea");
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array([1,2,3])], "capture.png", { type: "image/png" }));
    draft.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
    await wait(300);
    if (!draft.value.includes("](assets/")) throw Error("Image paste failed " + document.querySelector("footer").textContent);
    await click(".main-bar button", "More");
    const source = document.querySelector('[aria-label="Source URL"]');
    source.value = "https://example.org/study";
    await click("button", "Add source");
    if (!draft.value.includes("https://example.org/study")) throw Error("Source link failed");
    draft.focus();
    draft.setSelectionRange(0, 0);
    document.execCommand("insertText", false, "# Local draft\n\n");
    await wait(100);
    key("o");
    await wait(150);
    await click(".hits button");
    if (draft.value.slice(draft.selectionStart, draft.selectionEnd) !== "# Local draft") throw Error("Outline jump failed");
    key("f");
    await type("Local");
    await click(".hits button");
    if (draft.value.slice(draft.selectionStart, draft.selectionEnd) !== "Local") throw Error("Local find failed");
    await wait(15500);
    if (study.closest(".document-pane").querySelector(".preview") || !draft.value.includes("assets/")) throw Error("Background eviction failed");
    await click(".main-bar button", "Save *");
    await wait(150);
    key("n");
    await wait(100);
    current().querySelector("textarea").focus();
    document.execCommand("insertText", false, "<html><title>Lesson</title></html>");
    await click("button", "Use .html");
    await click(".main-bar button", "Save *");
    await wait(250);
    if (!current().querySelector("iframe")) throw Error("HTML save failed");
    await click(".file-tree button", "remove-me.md");
    await click(".view-modes button", "Edit");
    current().querySelector("textarea").focus();
    document.execCommand("insertText", false, "Pending");
    await wait(80);
    await menu(".current-tab");
    await click(".file-menu button", "Delete file…");
    await wait(120);
    if (!current().querySelector("textarea").value.includes("Pending")) throw Error("Cancel lost edits");
    await menu(".current-tab");
    await click(".file-menu button", "Move to the side");
    const target = [...document.querySelectorAll(".file-tree button")].find(b => b.textContent === "remove-me.md");
    target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    await wait(80);
    await click(".file-menu button", "Delete file…");
    await wait(250);
    if (document.querySelector(".reference") || target.isConnected || document.querySelector('[aria-label="Close remove-me.md"]')) {
      throw Error("Deleted tab or reference still visible");
    }
    await click(".file-tree button", "preview.pdf");
    for (let n = 0; n < 60 && !current().querySelector(".pdf-text span"); n++) await wait(80);
    const layer = current().querySelector(".pdf-text");
    const word = layer?.textContent.match(/[a-z]{3,}/i)?.[0];
    if (!word || !current().querySelector("canvas").width) throw Error("PDF text layer or page missing");
    key("f");
    if (!document.activeElement.matches(".pdf-find")) throw Error("PDF find shortcut failed");
    document.execCommand("insertText", false, word);
    await wait(150);
    if (!CSS.highlights.get("pdf-hit")?.size) throw Error("PDF page match missing");
    await click(".current-tab .tab-close");
    if (document.querySelector(".pdf-viewer")) throw Error("Closed PDF still mounted");
  });
  assert.equal(prompts, 2);
  assert.equal(fs.readFileSync(path.join(process.env.INOTEBOOK_CHECK_DIR, "trashed.md"), "utf8"), "Delete test");
  console.log("Delete cancellation, confirmation and reference cleanup OK");
  assert.equal(fs.readFileSync(path.join(folder, "nested", "Lesson.html"), "utf8"), "<html><title>Lesson</title></html>");
  console.log("Search, references, capture and background disposal OK");
  assert(!fs.existsSync(path.join(folder, "main.md")));
  assert(fs.readFileSync(path.join(folder, "main-renamed.md"), "utf8").includes("Draft "));
  assert.equal(fs.readFileSync(path.join(folder, "reference.md"), "utf8"), "# Reference");
  console.log("Folder tabs and editing state OK");
}
