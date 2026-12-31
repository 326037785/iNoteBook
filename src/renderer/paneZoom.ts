type Step = -1 | 0 | 1;

const panes = ".editor, .preview, .pdf-viewer";

function zoom(pane: Element, step: Step) {
  if (pane.matches(".pdf-viewer")) {
    pane.dispatchEvent(new CustomEvent("pdfzoom", { detail: step }));
    return;
  }

  const property = pane.matches(".editor") ? "--editor-size" : "--preview-size";
  const style = document.documentElement.style;
  if (!step) {
    style.removeProperty(property);
    return;
  }
  const size = parseFloat(getComputedStyle(pane).fontSize);
  style.setProperty(property, Math.max(8, Math.min(64, size + step)) + "px");
}

// A non-passive listener lets Ctrl+wheel resize text without scrolling the pane.
document.addEventListener("wheel", event => {
  if (!event.ctrlKey || !event.deltaY || !(event.target instanceof Element)) return;
  const pane = event.target.closest(panes);
  if (!pane) return;
  event.preventDefault();
  zoom(pane, event.deltaY < 0 ? 1 : -1);
}, { passive: false });

document.addEventListener("keydown", event => {
  if (!event.ctrlKey || event.key !== "0") return;
  const pane = document.querySelector(`:is(${panes}):hover`) ?? document.activeElement?.closest(panes);
  if (!pane) return;
  event.preventDefault();
  zoom(pane, 0);
});
