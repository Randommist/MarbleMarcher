import { t } from "./language";
import type { Progress } from "./records";
export function frameTime(frames: number) {
  return [Math.floor(frames / 3600), Math.floor(frames / 60) % 60, frames % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;

export function levelMenu(progress: Progress, select: (index: number) => void) {
  const dialog = $<HTMLDialogElement>("levels"),
    list = $("level-list"),
    resume = $("resume");
  const size = 12,
    pages = Math.ceil(progress.names.length / size);
  let active = 0,
    page = 0;

  function choose(index: number) {
    dialog.close("selected");
    select(index);
  }
  function render() {
    list.replaceChildren();

    $("campaign-progress").textContent = [
      t("Пройдено"),
      progress.completed,
      t("из"),
      progress.names.length,
    ].join(" ");
    resume.textContent =
      progress.completed === progress.names.length
        ? t("С начала")
        : t("Играть") + " · " + (progress.resume + 1);
    $("page-number").textContent = page + 1 + " / " + pages;
    $<HTMLButtonElement>("previous-page").disabled = page === 0;
    $<HTMLButtonElement>("next-page").disabled = page === pages - 1;
    progress.names.forEach((name, index) => {
      if (Math.floor(index / size) !== page) return;
      const item = document.createElement("button"),
        locked = index > progress.lastOpen;
      item.disabled = locked;
      if (index === active) item.setAttribute("aria-current", "true");
      const num = document.createElement("b");
      num.textContent = String(index + 1).padStart(2, "0");
      const label = document.createElement("span");
      label.textContent = name;
      const time = document.createElement("small");
      const best = progress.best[index];
      time.textContent =
        best !== null ? frameTime(best) : locked ? t("Закрыт") : t("Открыт");
      if (locked) {
        const svg = document.createElementNS(
          "http://www.w3.org/2000/svg",
          "svg",
        );
        const use = document.createElementNS(svg.namespaceURI, "use");
        use.setAttribute("href", "#lock");
        svg.append(use);
        time.prepend(svg);
      }
      label.append(time);
      item.append(num, label);
      item.onclick = () => choose(index);
      list.append(item);
    });
  }
  function turn(dir: number) {
    page = Math.min(pages - 1, Math.max(0, page + dir));
    render();
    if (!list.querySelector("button:enabled")) $("resume").focus();
    else list.querySelector<HTMLButtonElement>("button:enabled")!.focus();
  }
  $("previous-page").onclick = () => turn(-1);
  $("next-page").onclick = () => turn(1);
  dialog.onkeydown = (e) => {
    if (e.code === "ArrowLeft" || e.code === "ArrowRight") {
      e.preventDefault();
      turn(e.code === "ArrowLeft" ? -1 : 1);
    }
  };

  resume.onclick = () => choose(progress.resume);
  return (index: number) => {
    active = index;
    page = Math.floor(index / size);

    render();
    dialog.returnValue = "";
    dialog.showModal();
    list.querySelector<HTMLButtonElement>("[aria-current]:enabled")?.focus();
  };
}
