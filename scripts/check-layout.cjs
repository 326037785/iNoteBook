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
    await verifyTabs(run);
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
      await click(".main-bar > button:last-child");
      const formats = [...document.querySelectorAll('[aria-label="Preview format"]')].filter(node => node.offsetWidth);
      if (formats.length !== 1 || !fits(el(".options-bar"))) throw Error("Overflow menu");
      await click(".main-bar > button:last-child");
      await click(".view-modes button:nth-child(2)");
      const panes = [el("textarea"), el(".preview")].map(node => node.getBoundingClientRect());
      if (panes.some(p => p.width < 240 || p.height < 130 || p.bottom > innerHeight)) throw Error("Clipped split view");
      await click(".view-modes button:last-child");
      return {
        drawer: !!el("dialog"), bar: el(".main-bar").offsetHeight, preview: el(".preview").offsetHeight,
        fits: fits(el(".main-bar")) && fits(document.body) && document.body.scrollHeight <= innerHeight
      };
    });
    console.log(width, height, report);
    assert.equal(report.drawer, width <= 960);
    assert(report.fits && report.bar <= 50 && report.preview > height - 90);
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

async function verifyTabs(run) {
  const folder = path.join(process.env.INOTEBOOK_CHECK_DIR, "documents");
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "main.md"), "Paragraph\n\n".repeat(140));
  fs.writeFileSync(path.join(folder, "reference.md"), "# Reference");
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
    await click(".main-bar button", "Save *");
    for (let n = 0; n < 50 && document.querySelector(".unsaved"); n++) await wait(50);
  });
  assert(fs.readFileSync(path.join(folder, "main.md"), "utf8").includes("Draft "));
  assert.equal(fs.readFileSync(path.join(folder, "reference.md"), "utf8"), "# Reference");
  console.log("Folder tabs and editing state OK");
}
