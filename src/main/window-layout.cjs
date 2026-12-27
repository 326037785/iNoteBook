const fs = require("node:fs");
const path = require("node:path");
const { app, screen } = require("electron");

function settingsFile() {
  return path.join(app.getPath("userData"), "window-layout.json");
}

function readLayout() {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFile(), "utf8"));
    if (saved && ["x", "y", "width", "height"].every(key => Number.isSafeInteger(saved[key]))) {
      return saved;
    }
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("[window] Cannot restore layout", error);
  }
  return null;
}

function windowLayout() {
  const saved = readLayout();
  const display = screen.getAllDisplays().find(item => item.id === saved?.displayId) ?? screen.getPrimaryDisplay();
  const area = display.workArea;
  const minWidth = Math.min(640, area.width);
  const minHeight = Math.min(480, area.height);
  const width = Math.min(area.width, Math.max(minWidth, saved?.width ?? Math.min(1440, Math.round(area.width * 0.94))));
  const height = Math.min(area.height, Math.max(minHeight, saved?.height ?? Math.min(900, Math.round(area.height * 0.94))));
  const position = (start, room, value) => saved?.displayId === display.id
    ? Math.max(start, Math.min(start + room, value))
    : start + Math.floor(room / 2);
  return {
    bounds: {
      width, height, minWidth, minHeight,
      x: position(area.x, area.width - width, saved?.x),
      y: position(area.y, area.height - height, saved?.y)
    },
    maximized: saved?.maximized === true
  };
}

function rememberLayout(win) {
  win.once("close", () => {
    const bounds = win.getNormalBounds();
    const displayId = screen.getDisplayMatching(bounds).id;
    try {
      fs.writeFileSync(settingsFile(), JSON.stringify({ ...bounds, displayId, maximized: win.isMaximized() }));
    } catch (error) {
      console.warn("[window] Cannot save layout", error);
    }
  });
}

module.exports = { windowLayout, rememberLayout };
