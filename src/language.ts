const labels: Record<string, string> = {
  "Фрактальный архипелаг": "Fractal archipelago",
  "Главное меню": "Main menu",
  Играть: "Play",
  Уровни: "Levels",
  Управление: "Controls",
  Настройки: "Settings",
  Заставка: "Screensaver",
  "Порт — Randommist": "Port by Randommist",
  "Музыка — PettyTheft": "Music by PettyTheft",
  Назад: "Back",
  "Нажми W для старта": "Press W to start",
  "Коснись экрана для старта": "Tap to start",
  "Выбор уровня (L)": "Select level (L)",
  "Выбор уровня": "Select level",
  "Выключить звук": "Mute",
  "Пауза (пробел)": "Pause (Space)",
  "Начать заново (R)": "Restart (R)",
  "Рендеринг и тест": "Graphics and benchmark",
  "На весь экран (F)": "Fullscreen (F)",
  "01 · Небесные мосты": "01 · Sky Bridges",
  Звук: "Sound",
  "Полный экран": "Fullscreen",
  "Плавающий джойстик": "Floating joystick",
  "Качество графики": "Graphics quality",
  Низкое: "Low",
  Среднее: "Medium",
  Высокое: "High",
  Ультра: "Ultra",
  "Расширенные настройки": "Advanced settings",
  Рендерер: "Renderer",
  Сглаживание: "Anti-aliasing",
  "Выкл.": "Off",
  Детализация: "Detail",
  Низкая: "Low",
  Средняя: "Medium",
  Высокая: "High",
  "Качество теней": "Shadow quality",
  Автомасштаб: "Auto resolution",
  Масштаб: "Render scale",
  "Запустить тест": "Run benchmark",
  "Остановить тест": "Stop benchmark",
  Производительность: "Performance",
  мс: "ms",
  Закрыть: "Close",
  "Результаты теста": "Benchmark results",
  "Ср. FPS": "Avg FPS",
  "Ср. мс": "Avg ms",
  "P95 мс": "P95 ms",
  "GPU мс": "GPU ms",
  "Уровень пройден!": "Level complete!",
  "Ещё раз": "Try again",
  "Предыдущая страница": "Previous page",
  "Следующая страница": "Next page",
  Пауза: "Paused",
  Продолжить: "Resume",
  Заново: "Restart",
  "Докати шар до красного флага как можно быстрее.":
    "Roll to the red flag as fast as you can.",
  "Катить шар": "Move",
  "WASD или стрелки": "WASD or arrow keys",
  Камера: "Camera",
  "Движение мыши": "Drag or move the mouse",
  "Колесо мыши": "Mouse wheel",
  "R или правая кнопка": "R or right-click",
  "Esc или пробел": "Esc or Space",
  "Пропустить облёт": "Skip flyover",
  "Веди пальцем слева": "Drag on the left",
  "Веди пальцем справа": "Drag on the right",
  "Два пальца справа": "Pinch on the right",
  "Ускорить облёт": "Speed up flyover",
  "Удерживай справа": "Hold on the right",
  "Кнопка повтора": "Restart button",
  "Кнопка паузы": "Pause button",
  "Номер уровня": "Level number",
  "Звук выключен": "Muted",
  "Включить звук": "Unmute",
  "С начала": "Start over",
  Графика: "Graphics",
  "Джойстик слева": "Joystick on the left",
  "Продолжить (пробел)": "Resume (Space)",
  "Начать заново": "Restart",
  "Выйти из полноэкранного режима": "Exit fullscreen",
  "На весь экран": "Fullscreen",
  "Свои настройки": "Custom",
  "Без сглаживания": "No anti-aliasing",
  "Макс. масштаб": "Max scale",
  Закрыт: "Locked",
  Открыт: "Open",
  "Кампания пройдена!": "Campaign complete!",
  "Финальная трасса пройдена!": "Final level complete!",
  "Первые 15 уровней пройдены!": "15 levels complete!",
  "Planet Crusher пройден!": "Planet Crusher complete!",
  Итого: "Total",
  "Спасибо за игру! Оригинал — CodeParade. Порт — Randommist. Музыка — PettyTheft.":
    "Thanks for playing! Original by CodeParade. Port by Randommist. Music by PettyTheft.",
  "Впереди ещё девять испытаний. Можно сделать перерыв.":
    "Take a breather. Nine more challenges await.",
  "Начать с первого уровня": "Back to level one",
  Дальше: "Next",
  Забег: "Run",
  "Докати шар до красного флага": "Roll to the red flag",
  "Слева — шар, справа — камера": "Drag left to roll, right to look",
  "WASD — шар, мышь — камера": "WASD to roll, mouse to look",
  "Нужен HTTPS или localhost": "HTTPS or localhost required",
  "Обнови страницу, чтобы повторить попытку.": "Reload the page to try again.",
  "Устройство не поддерживает 3D-графику.":
    "3D graphics are unavailable on this device.",
  Пройдено: "Completed",
  из: "of",
};
export let english = false;
export function t(text: string) {
  return english ? (labels[text] ?? text) : text;
}
export function localize(root: HTMLElement, language: string) {
  english = !/^ru(?:-|_|$)/i.test(language);
  document.documentElement.lang = english ? "en" : "ru";
  const nodes = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (nodes.nextNode()) {
    const n = nodes.currentNode;
    const text = n.textContent ?? "";
    const key = text.trim();
    if (key) n.textContent = text.replace(key, t(key));
  }
  if (english) {
    for (const item of Array.from(root.querySelectorAll("#controls dt"))) {
      if (item.textContent === "Render scale") item.textContent = "Zoom";
      if (item.textContent === "Paused") item.textContent = "Pause";
    }
  }
  for (const el of Array.from(root.querySelectorAll("[title],[aria-label]"))) {
    for (const attr of ["title", "aria-label"]) {
      const value = el.getAttribute(attr);
      if (value) el.setAttribute(attr, t(value));
    }
  }
}
