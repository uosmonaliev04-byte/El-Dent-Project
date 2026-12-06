'use strict';

/* Общие данные (CONFIG, CATEGORIES, I18N) лежат в data.js и подключаются раньше этого файла. */

/* =====================================================================
   ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
   ===================================================================== */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const LOADED_AT = Date.now();

let lang = "ru";
const fill = (text, vars = {}) =>
  String(text).replace(/\{(\w+)\}/g, (m, name) => (name in vars ? vars[name] : m));
const t = (key, vars) => fill(I18N[lang][key], vars);

// Хранилище может быть недоступно (приватный режим, запрет в настройках)
function storageGet(kind, key) {
  try { return window[kind].getItem(key); } catch (e) { return null; }
}
function storageSet(kind, key, value) {
  try { window[kind].setItem(key, value); } catch (e) { /* работаем без сохранения */ }
}

// Создание элемента: текст только через textContent, никакого innerHTML
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const formatNumber = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00A0");
const priceText = (n) => t("priceFrom", { n: formatNumber(n) });
const findService = (id) => {
  for (const cat of CATEGORIES) {
    const item = cat.items.find((i) => i.id === id);
    if (item) return item;
  }
  return null;
};

// Санитизация пользовательского ввода перед сборкой сообщения
function sanitize(value, maxLength) {
  const clean = String(value)
    .replace(/<[^>]*>/g, " ")                  // HTML-теги
    .replace(/[<>]/g, " ")                     // оставшиеся угловые скобки
    .replace(/\p{Cs}/gu, "")                   // «половинки» эмодзи, ломающие encodeURIComponent
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B\u200E\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/g, " ") // управляющие
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(clean).slice(0, maxLength).join("").trim(); // режем по символам, а не по байтам
}

/* =====================================================================
   МАСКА ТЕЛЕФОНА  +996 XXX XXX XXX
   ===================================================================== */
// Возвращает только 9 «местных» цифр из любого варианта ввода
function localDigits(value) {
  const raw = String(value).trim();
  let digits = raw.startsWith("+996") ? raw.slice(4).replace(/\D/g, "") : raw.replace(/\D/g, "");
  if (digits.length > 9 && digits.startsWith("996")) digits = digits.slice(3); // ввели код страны повторно
  if (digits.startsWith("0")) digits = digits.slice(1);                        // 0555… → 555…
  return digits.slice(0, 9);
}

function formatPhone(digits) {
  let out = "+996 " + digits.slice(0, 3);
  if (digits.length > 3) out += " " + digits.slice(3, 6);
  if (digits.length > 6) out += " " + digits.slice(6, 9);
  return out;
}

const PHONE_RE = /^\+996\d{9}$/;
const normalizePhone = (value) => String(value).replace(/[\s\-()]/g, "");

// Сколько «местных» цифр стоит левее позиции caret (в сыром тексте, ещё до применения маски)
function digitsBeforeCaret(raw, caret) {
  const head = raw.slice(0, caret);
  if (raw.startsWith("+996") && caret <= 4) return 0;   // курсор внутри кода страны
  return localDigits(head).length;
}

// Позиция курсора в готовой маске после n местных цифр
const caretAfterDigits = (n) => 5 + n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0);

function initPhoneMask(input) {
  let before = input.value;          // значение до последнего пользовательского изменения

  // Записывает маску и ставит курсор после n-й цифры (n === null — курсор не трогаем)
  function applyMask(raw, n) {
    input.value = formatPhone(localDigits(raw));
    if (n === null || document.activeElement !== input) return;
    const pos = Math.min(caretAfterDigits(n), input.value.length);
    input.setSelectionRange(pos, pos);
  }

  input.addEventListener("focus", () => { if (!input.value) input.value = "+996 "; });
  input.addEventListener("blur", () => { if (!localDigits(input.value)) input.value = ""; });
  input.addEventListener("beforeinput", () => { before = input.value; });

  input.addEventListener("input", (event) => {
    const raw = input.value;
    const caret = input.selectionStart ?? raw.length;
    let n = digitsBeforeCaret(raw, caret);
    let source = raw;

    // Backspace/Delete рядом с пробелом: стёрся только разделитель — убираем соседнюю цифру
    const kind = event.inputType;
    if ((kind === "deleteContentBackward" || kind === "deleteContentForward") && localDigits(raw) === localDigits(before)) {
      const digits = localDigits(before);
      const index = kind === "deleteContentBackward" ? n - 1 : n;
      if (index >= 0 && index < digits.length) {
        source = digits.slice(0, index) + digits.slice(index + 1);
        n = index;
      }
    }
    applyMask(source, caret >= raw.length && source === raw ? null : n);
    before = input.value;
  });

  // Вставка: целый номер заменяет поле, фрагмент вставляется на место курсора
  input.addEventListener("paste", (event) => {
    const text = event.clipboardData ? event.clipboardData.getData("text") : "";
    if (!text) return;
    event.preventDefault();
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    if (text.replace(/\D/g, "").length >= 9) {
      const digits = localDigits(text);
      applyMask(text, digits.length);
    } else {
      const head = input.value.slice(0, start) + text;
      applyMask(head + input.value.slice(end), digitsBeforeCaret(head, head.length));
    }
    before = input.value;
    // Сообщаем форме об изменении, чтобы сняла ошибку
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste" }));
  });

  // Автозаполнение браузера может прислать только change
  input.addEventListener("change", () => {
    if (localDigits(input.value)) applyMask(input.value, null);
    before = input.value;
  });
}

/* =====================================================================
   ПРАЙС: вкладки и строки
   ===================================================================== */
let activeCategory = CATEGORIES[0].id;

function renderPrices() {
  const tabs = $("#tabs");
  const panels = $("#panels");
  tabs.replaceChildren();
  panels.replaceChildren();

  CATEGORIES.forEach((cat) => {
    const selected = cat.id === activeCategory;

    const tab = el("button", "tab", cat.name[lang]);
    tab.type = "button";
    tab.id = "tab-" + cat.id;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(selected));
    tab.setAttribute("aria-controls", "panel-" + cat.id);
    tab.tabIndex = selected ? 0 : -1;
    tab.addEventListener("click", () => selectCategory(cat.id));
    tabs.append(tab);

    const panel = el("div", "panel");
    panel.id = "panel-" + cat.id;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", tab.id);
    panel.hidden = !selected;
    panel.append(el("p", "panel__note", cat.note[lang]));

    const list = el("ul", "prices");
    cat.items.forEach((item) => {
      const row = el("li", "price-row");
      const info = el("div");
      info.append(el("h3", "", item.name[lang]), el("p", "", item.desc[lang]));

      const buy = el("div", "price-row__buy");
      const button = el("button", "btn btn--ghost btn--small", t("choose"));
      button.type = "button";
      button.setAttribute("aria-label", t("choose") + ": " + item.name[lang]);
      button.addEventListener("click", () => chooseService(item.id));
      buy.append(el("span", "price", priceText(item.price)), button);

      row.append(info, buy);
      list.append(row);
    });
    panel.append(list);
    panels.append(panel);
  });
}

function selectCategory(id) {
  activeCategory = id;
  CATEGORIES.forEach((cat) => {
    const selected = cat.id === id;
    const tab = $("#tab-" + cat.id);
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    $("#panel-" + cat.id).hidden = !selected;
  });
}

// Управление вкладками с клавиатуры
function initTabsKeyboard() {
  $("#tabs").addEventListener("keydown", (event) => {
    const index = CATEGORIES.findIndex((c) => c.id === activeCategory);
    const last = CATEGORIES.length - 1;
    let next = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = index === last ? 0 : index + 1;
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = index === 0 ? last : index - 1;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = last;
    if (next === null) return;
    event.preventDefault();
    selectCategory(CATEGORIES[next].id);
    $("#tab-" + CATEGORIES[next].id).focus();
  });
}

/* =====================================================================
   СВОИ ВЫПАДАЮЩИЕ СПИСКИ (combobox + listbox)
   Фокус остаётся на кнопке, активный пункт передаётся через aria-activedescendant
   ===================================================================== */
let openPopup = null;   // открытая сейчас панель (список или календарь)

const backdrop = el("div", "backdrop");
document.body.append(backdrop);
const isSheet = () => window.matchMedia("(max-width: 599px)").matches;

// Ставим панель под полем или над ним — где больше места
function placePopup(control, pop) {
  pop.classList.remove("is-up");
  if (isSheet()) return;
  const box = control.getBoundingClientRect();
  const field = control.parentElement.getBoundingClientRect();
  const below = window.innerHeight - box.bottom - 16;
  const above = box.top - $(".header").offsetHeight - 16;
  const wanted = pop.classList.contains("pop--cal") ? pop.scrollHeight : 340;
  const up = below < wanted && above > below;
  pop.classList.toggle("is-up", up);
  pop.style.setProperty("--pop-top", box.bottom - field.top + 6 + "px");
  pop.style.setProperty("--pop-bottom", field.bottom - box.top + 6 + "px");
  pop.style.setProperty("--pop-max", Math.max(220, Math.min(380, up ? above : below)) + "px");
}

function showPopup(owner) {
  if (openPopup && openPopup !== owner) openPopup.close();
  openPopup = owner;
  placePopup(owner.control, owner.pop);
  owner.pop.classList.add("is-open");
  owner.control.setAttribute("aria-expanded", "true");
  backdrop.classList.add("is-open");
  if (isSheet()) document.body.classList.add("no-scroll");
}

function hidePopup(owner) {
  owner.pop.classList.remove("is-open");
  owner.control.setAttribute("aria-expanded", "false");
  if (openPopup !== owner) return;
  openPopup = null;
  backdrop.classList.remove("is-open");
  document.body.classList.remove("no-scroll");
}

document.addEventListener("pointerdown", (e) => {
  if (openPopup && !openPopup.control.parentElement.contains(e.target) && e.target !== backdrop) openPopup.close();
});
// Escape закрывает панель, даже если фокус оказался вне неё
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.defaultPrevented || !openPopup) return;
  const { control } = openPopup;
  openPopup.close();
  control.focus({ preventScroll: true });
});
backdrop.addEventListener("click", () => { if (openPopup) openPopup.close(); });
window.addEventListener("resize", () => { if (openPopup && !isSheet()) placePopup(openPopup.control, openPopup.pop); });

// groups(): [{ label, options: [{ value, text }] }]
function createDropdown({ name, groups, placeholderKey, columns = 1, onChange }) {
  const control = $("#f-" + name);
  const pop = $("#pop-" + name);
  const list = $("#list-" + name);
  const output = $("#v-" + name);
  let value = "";
  let active = -1;
  let options = [];
  const api = { control, pop };

  const isOpen = () => control.getAttribute("aria-expanded") === "true";

  function showValue() {
    const found = options.find((o) => o.dataset.value === value);
    output.textContent = found ? found.textContent : t(placeholderKey);
    output.classList.toggle("is-empty", !found);
    options.forEach((o) => o.setAttribute("aria-selected", String(o === found)));
  }

  function setActive(index) {
    if (!options.length) return;
    active = Math.max(0, Math.min(options.length - 1, index));
    options.forEach((o, i) => o.classList.toggle("is-active", i === active));
    const node = options[active];
    control.setAttribute("aria-activedescendant", node.id);
    // Прокручиваем только сам список, а не страницу
    const box = list.getBoundingClientRect();
    const item = node.getBoundingClientRect();
    if (item.top < box.top) list.scrollTop -= box.top - item.top + (active === 0 ? 80 : 6);
    else if (item.bottom > box.bottom) list.scrollTop += item.bottom - box.bottom + 6;
  }

  function choose(next) {
    value = next;
    showValue();
    api.close();
    if (onChange) onChange(value);
  }

  api.render = () => {
    list.replaceChildren();
    options = [];
    groups().forEach((group, g) => {
      let parent = list;
      if (group.label) {
        parent = el("div", "group");
        parent.setAttribute("role", "group");
        const title = el("div", "group__title", group.label);
        title.id = name + "-g" + g;
        title.setAttribute("role", "presentation");   // заголовок категории не выбирается
        parent.setAttribute("aria-labelledby", title.id);
        parent.append(title);
        list.append(parent);
      }
      group.options.forEach((data) => {
        const option = el("div", "option", data.text);
        const index = options.length;
        option.id = name + "-o-" + data.value.replace(":", "");
        option.dataset.value = data.value;
        option.setAttribute("role", "option");
        option.addEventListener("click", () => { choose(data.value); control.focus({ preventScroll: true }); });
        option.addEventListener("pointermove", () => { if (active !== index) setActive(index); });
        options.push(option);
        parent.append(option);
      });
    });
    if (!options.some((o) => o.dataset.value === value)) value = "";
    showValue();
    if (isOpen()) setActive(Math.max(0, options.findIndex((o) => o.dataset.value === value)));
  };

  api.open = () => {
    api.render();
    showPopup(api);
    list.scrollTop = 0;
    setActive(Math.max(0, options.findIndex((o) => o.dataset.value === value)));
  };
  api.close = () => {
    hidePopup(api);
    control.removeAttribute("aria-activedescendant");
  };
  api.get = () => value;
  api.set = (next) => { value = next; api.render(); };

  control.addEventListener("click", () => {
    control.focus({ preventScroll: true });   // Safari не ставит фокус на кнопку сам
    if (isOpen()) api.close(); else api.open();
  });
  control.addEventListener("keydown", (e) => {
    if (!isOpen()) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); api.open(); }
      return;
    }
    const moves = { ArrowDown: active + columns, ArrowUp: active - columns, Home: 0, End: options.length - 1 };
    if (columns > 1) { moves.ArrowRight = active + 1; moves.ArrowLeft = active - 1; }
    if (e.key in moves) { e.preventDefault(); setActive(moves[e.key]); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(options[active].dataset.value); }
    else if (e.key === "Escape") { e.preventDefault(); api.close(); }
    else if (e.key === "Tab") choose(options[active].dataset.value);
  });
  // Чтобы клик по списку не уводил фокус с кнопки
  pop.addEventListener("mousedown", (e) => e.preventDefault());
  $("[data-close]", pop).addEventListener("click", () => { api.close(); control.focus({ preventScroll: true }); });
  return api;
}

/* =====================================================================
   ДАТЫ И ВРЕМЯ (всё считается по Бишкеку, даты — строки ГГГГ-ММ-ДД)
   ===================================================================== */
const pad = (n) => String(n).padStart(2, "0");
const toISO = (date) => date.toISOString().slice(0, 10);
const fromISO = (iso) => new Date(iso + "T00:00:00Z");
const addDays = (iso, n) => toISO(new Date(fromISO(iso).getTime() + n * 86400000));
const todayISO = () => toISO(new Date(Date.now() + CONFIG.schedule.utcOffsetMin * 60000));
const lastISO = () => addDays(todayISO(), CONFIG.booking.horizonDays);

// Свободность не проверяется: это только часы работы клиники
function slotsFor(iso) {
  const { open, close } = CONFIG.schedule;
  const slots = [];
  for (let m = open; m < close; m += CONFIG.booking.slotMinutes) {
    if (iso === todayISO() && m <= bishkekNow().minutes) continue;
    slots.push(pad(Math.floor(m / 60)) + ":" + pad(m % 60));
  }
  return slots;
}

const isDateAllowed = (iso) =>
  /^\d{4}-\d{2}-\d{2}$/.test(iso) && iso >= todayISO() && iso <= lastISO() &&
  CONFIG.schedule.workDays.includes(fromISO(iso).getUTCDay()) && slotsFor(iso).length > 0;

function formatDate(iso) {
  const d = fromISO(iso);
  return t("dateFormat", {
    d: d.getUTCDate(), m: I18N[lang].monthsInDate[d.getUTCMonth()],
    y: d.getUTCFullYear(), w: I18N[lang].weekdays[d.getUTCDay()]
  });
}

/* ---------- Календарь ---------- */
function createCalendar({ onChange }) {
  const control = $("#f-date");
  const pop = $("#pop-date");
  const grid = $("#calGrid");
  let value = "";
  let focused = "";    // день под клавиатурным курсором; из него берётся показанный месяц
  const api = { control, pop };
  const isOpen = () => control.getAttribute("aria-expanded") === "true";

  function showValue() {
    const output = $("#v-date");
    output.textContent = value ? formatDate(value) : t("fDatePh");
    output.classList.toggle("is-empty", !value);
  }

  function draw() {
    const base = fromISO(focused);
    const year = base.getUTCFullYear();
    const month = base.getUTCMonth();
    $("#calTitle").textContent = I18N[lang].months[month] + " " + year;
    $("#calWeek").replaceChildren(...I18N[lang].days.map((d) => el("span", "", d)));
    grid.replaceChildren();
    const lead = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;  // неделя с понедельника
    for (let i = 0; i < lead; i++) grid.append(el("span"));
    const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    for (let d = 1; d <= count; d++) {
      const iso = year + "-" + pad(month + 1) + "-" + pad(d);
      const day = el("button", "day", String(d));
      day.type = "button";
      day.dataset.date = iso;
      day.tabIndex = iso === focused ? 0 : -1;
      day.setAttribute("aria-label", formatDate(iso));
      day.setAttribute("aria-pressed", String(iso === value));
      if (iso === todayISO()) { day.classList.add("is-today"); day.setAttribute("aria-current", "date"); }
      if (!isDateAllowed(iso)) day.setAttribute("aria-disabled", "true");
      grid.append(day);
    }
    $("#calPrev").disabled = focused.slice(0, 7) <= todayISO().slice(0, 7);
    $("#calNext").disabled = focused.slice(0, 7) >= lastISO().slice(0, 7);
  }

  const clamp = (iso) => (iso < todayISO() ? todayISO() : iso > lastISO() ? lastISO() : iso);
  const focusDay = () => { const node = $('[data-date="' + focused + '"]', grid); if (node) node.focus({ preventScroll: true }); };
  function move(iso) { focused = clamp(iso); draw(); focusDay(); }
  function shiftMonth(step) {
    const d = fromISO(focused);
    focused = clamp(toISO(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + step, 1))));
    draw();
    if (!pop.contains(document.activeElement) || document.activeElement.disabled) focusDay();
  }

  api.open = () => {
    focused = value || todayISO();
    for (let i = 0; i < 7 && !value && !isDateAllowed(focused); i++) focused = clamp(addDays(focused, 1));
    draw();
    showPopup(api);
    focusDay();
  };
  api.close = () => hidePopup(api);
  api.get = () => value;
  api.render = () => {
    if (value && !isDateAllowed(value)) value = "";
    showValue();
    if (isOpen()) draw();
  };
  const closeAndReturn = () => { api.close(); control.focus({ preventScroll: true }); };

  control.addEventListener("click", () => (isOpen() ? api.close() : api.open()));
  grid.addEventListener("click", (e) => {
    const day = e.target.closest(".day");
    if (!day || day.getAttribute("aria-disabled") === "true") return;
    value = day.dataset.date;
    showValue();
    closeAndReturn();
    onChange(value);
  });
  $("#calPrev").addEventListener("click", () => shiftMonth(-1));
  $("#calNext").addEventListener("click", () => shiftMonth(1));
  $("[data-close]", pop).addEventListener("click", closeAndReturn);
  pop.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); closeAndReturn(); return; }
    if (e.key === "Tab") {   // фокус не уходит из открытого календаря
      const items = $$("button:not(:disabled)", pop).filter((b) => b.tabIndex >= 0 && b.offsetParent);
      const index = items.indexOf(document.activeElement);
      e.preventDefault();
      items[(index + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus();
      return;
    }
    if (!e.target.classList.contains("day")) return;
    const weekday = (fromISO(focused).getUTCDay() + 6) % 7;
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday };
    if (e.key in steps) { e.preventDefault(); move(addDays(focused, steps[e.key])); }
    else if (e.key === "PageUp" || e.key === "PageDown") { e.preventDefault(); shiftMonth(e.key === "PageUp" ? -1 : 1); focusDay(); }
  });
  return api;
}

/* ---------- Поля записи ---------- */
const serviceSelect = createDropdown({
  name: "service",
  placeholderKey: "fServicePh",
  groups: () => CATEGORIES.map((cat) => ({
    label: cat.name[lang],
    options: cat.items.map((item) => ({ value: item.id, text: item.name[lang] }))
  })),
  onChange: () => onPicked("service")
});
const calendar = createCalendar({
  onChange: () => { timeSelect.render(); onPicked("date"); }
});
const timeSelect = createDropdown({
  name: "time",
  placeholderKey: "fTimePh",
  columns: 3,
  groups: () => [{ options: slotsFor(calendar.get()).map((slot) => ({ value: slot, text: slot })) }],
  onChange: () => onPicked("time")
});

function onPicked(field) {
  if (fieldErrors[field]) clearError(field);
  resetDirectLink();
}

// «Выбрать услугу» в прайсе → подставляем в форму и плавно прокручиваем
let pickedTimer = 0;
function chooseService(id) {
  serviceSelect.set(id);
  onPicked("service");
  const control = serviceSelect.control;
  control.classList.add("is-picked");
  clearTimeout(pickedTimer);
  pickedTimer = setTimeout(() => control.classList.remove("is-picked"), 2500);
  $("#booking").scrollIntoView({ block: "start" }); // плавность задана в CSS (scroll-behavior)
  control.focus({ preventScroll: true });
}

/* =====================================================================
   ГРАФИК РАБОТЫ (по времени Бишкека, UTC+6)
   ===================================================================== */
function bishkekNow() {
  const d = new Date(Date.now() + CONFIG.schedule.utcOffsetMin * 60000);
  return { day: d.getUTCDay(), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

function renderSchedule() {
  const { day, minutes } = bishkekNow();
  const { open, close, workDays } = CONFIG.schedule;
  const list = $("#weekDays");
  list.replaceChildren();

  [1, 2, 3, 4, 5, 6, 0].forEach((weekDay, i) => {
    const works = workDays.includes(weekDay);
    const li = el("li");
    if (!works) li.classList.add("is-off");
    if (weekDay === day) { li.classList.add("is-today"); li.setAttribute("aria-current", "date"); }
    li.append(el("b", "", I18N[lang].days[i]), el("span", "", works ? t("hoursShort") : t("dayOff")));
    list.append(li);
  });

  const worksToday = workDays.includes(day);
  const isOpen = worksToday && minutes >= open && minutes < close;
  let key = "openNow";
  if (!isOpen) {
    if (worksToday && minutes < open) key = "opensToday";
    else key = workDays.includes((day + 1) % 7) ? "opensTomorrow" : "opensMonday";
  }
  const status = $("#openStatus");
  status.textContent = t(key);
  status.classList.toggle("is-closed", !isOpen);
}

/* =====================================================================
   ФОРМА ЗАПИСИ
   ===================================================================== */
const RATE_KEY = "eldent_last_submit";
let lastSubmitMemory = 0;       // запасной вариант, если sessionStorage недоступен
let countdownTimer = 0;
const fieldErrors = {};         // поле → ключ текста ошибки (для перевода на лету)
let statusState = null;         // { key, vars, type }

const FIELD_MAP = {
  name: { input: "#fName", error: "#e-name", key: "errName" },
  phone: { input: "#fPhone", error: "#e-phone", key: "errPhone" },
  service: { input: "#f-service", error: "#e-service", key: "errService" },
  date: { input: "#f-date", error: "#e-date", key: "errDate" },
  time: { input: "#f-time", error: "#e-time", key: "errTime" },
  consent: { input: "#fConsent", error: "#e-consent", key: "errConsent" }
};

function setError(field) {
  fieldErrors[field] = FIELD_MAP[field].key;
  $(FIELD_MAP[field].error).textContent = t(FIELD_MAP[field].key);
  $(FIELD_MAP[field].input).setAttribute("aria-invalid", "true");
}

function clearError(field) {
  delete fieldErrors[field];
  $(FIELD_MAP[field].error).textContent = "";
  $(FIELD_MAP[field].input).removeAttribute("aria-invalid");
  if (!Object.keys(fieldErrors).length && statusState && statusState.key === "errForm") setStatus(null);
}

function setStatus(key, type, vars) {
  statusState = key ? { key, type, vars } : null;
  const node = $("#formStatus");
  node.textContent = key ? t(key, vars) : "";
  node.className = "form__status" + (type ? " is-" + type : "");
}

function secondsLeft() {
  const last = Number(storageGet("sessionStorage", RATE_KEY)) || lastSubmitMemory;
  const passed = Date.now() - last;
  if (!last || passed < 0 || passed >= CONFIG.rateLimitMs) return 0;
  return Math.ceil((CONFIG.rateLimitMs - passed) / 1000);
}

function startCountdown() {
  clearInterval(countdownTimer);
  const button = $("#submitBtn");
  const tick = () => {
    const left = secondsLeft();
    if (left > 0) {
      button.disabled = true;
      setStatus("wait", "ok", { n: left });
    } else {
      clearInterval(countdownTimer);
      button.disabled = false;
      setStatus(null);
    }
  };
  tick();
  countdownTimer = setInterval(tick, 1000);
}

const waLink = (text) =>
  "https://wa.me/" + CONFIG.clinicWhatsapp + (text ? "?text=" + encodeURIComponent(text) : "");

function resetDirectLink() { $("#waDirect").href = waLink(); }

function readForm() {
  const date = isDateAllowed(calendar.get()) ? calendar.get() : "";
  return {
    name: sanitize($("#fName").value, 60),
    phone: normalizePhone($("#fPhone").value),
    service: findService(serviceSelect.get()),   // принимаем только услуги из прайса
    date,
    time: slotsFor(date || calendar.get()).includes(timeSelect.get()) ? timeSelect.get() : "",
    comment: sanitize($("#fComment").value, CONFIG.commentMax),
    consent: $("#fConsent").checked
  };
}

function validate(data) {
  const invalid = [];
  const words = data.name.split(" ").filter((w) => /\p{L}/u.test(w));
  if (words.length < 2) invalid.push("name");
  if (!PHONE_RE.test(data.phone)) invalid.push("phone");
  if (!data.service) invalid.push("service");
  if (!data.date) invalid.push("date");
  if (!data.time) invalid.push("time");
  if (!data.consent) invalid.push("consent");
  Object.keys(FIELD_MAP).forEach((f) => (invalid.includes(f) ? setError(f) : clearError(f)));
  return invalid;
}

function buildMessage(data) {
  const lines = [
    t("waHello", { clinic: CONFIG.clinicName }),
    "",
    t("waInfo"),
    "",
    t("waName") + ": " + data.name,
    t("waPhone") + ": " + formatPhone(data.phone.slice(4)),
    t("waService") + ": " + data.service.name[lang],
    t("waDate") + ": " + formatDate(data.date),
    t("waTime") + ": " + data.time
  ];
  if (data.comment) lines.push("", t("waComment"), data.comment);
  // Отметка о согласии остаётся в переписке (сайт без сервера нигде больше его не фиксирует)
  lines.push("", t("waConsent", { date: CONFIG.policy.updated }));
  lines.push("", t("waBye"));
  return lines.join("\n");
}

function openInNewTab(url) {
  const link = el("a");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  document.body.append(link);
  link.click();
  link.remove();
}

function onSubmit(event) {
  event.preventDefault();

  // 1. Honeypot и 2. слишком быстрая отправка — молча блокируем
  if ($("#website_url").value !== "") return;
  if (Date.now() - LOADED_AT < CONFIG.minFillMs) return;

  // 3. Не чаще одного раза в 30 секунд
  if (secondsLeft() > 0) { startCountdown(); return; }

  // 4. Проверка полей
  const data = readForm();
  const invalid = validate(data);
  if (invalid.length) {
    setStatus("errForm", "error");
    $(FIELD_MAP[invalid[0]].input).focus();
    return;
  }

  const url = waLink(buildMessage(data));
  $("#waDirect").href = url;
  openInNewTab(url);

  lastSubmitMemory = Date.now();
  storageSet("sessionStorage", RATE_KEY, String(lastSubmitMemory));
  $("#submitBtn").disabled = true;
  setStatus("sent", "ok");
  // Сначала даём прочитать подсказку, потом показываем таймер
  clearInterval(countdownTimer);
  countdownTimer = setTimeout(startCountdown, 5000);
}

function updateCounter() {
  $("#commentCount").textContent = $("#fComment").value.length + " / " + CONFIG.commentMax;
}

function initForm() {
  const form = $("#bookingForm");
  initPhoneMask($("#fPhone"));
  form.addEventListener("submit", onSubmit);
  const onEdit = (event) => {
    const field = { patient_name: "name", phone: "phone", consent: "consent" }[event.target.name];
    if (field && fieldErrors[field]) clearError(field);
    resetDirectLink();
    updateCounter();
  };
  // input и change — ввод и автозаполнение; paste — начало правки вставкой
  ["input", "change", "paste"].forEach((type) => form.addEventListener(type, onEdit));
  // Сброс формы и возврат на страницу из кэша браузера тоже меняют содержимое
  form.addEventListener("reset", () => setTimeout(updateCounter, 0));
  window.addEventListener("pageshow", updateCounter);
  updateCounter();   // счётчик сразу соответствует тому, что уже лежит в поле
  if (secondsLeft() > 0) startCountdown();
}

/* =====================================================================
   КОПИРОВАНИЕ НОМЕРА КЛИНИКИ
   ===================================================================== */
let copyState = null;        // null | "ok" | "fail" — что сейчас написано на кнопке
let copyTimer = 0;

// Номер берём из CONFIG, чтобы не дублировать его в коде
const phoneToCopy = () => "+" + CONFIG.clinicWhatsapp;

// Запасной вариант, если Clipboard API недоступен (например, страница открыта не по https)
function copyWithTextarea(text) {
  const area = el("textarea");
  area.value = text;
  area.readOnly = true;
  area.setAttribute("aria-hidden", "true");
  area.tabIndex = -1;
  area.style.setProperty("position", "fixed");   // через CSSOM: CSP это не блокирует
  area.style.setProperty("top", "0");
  area.style.setProperty("opacity", "0");
  document.body.append(area);
  area.focus();
  area.select();
  area.setSelectionRange(0, text.length);
  let done = false;
  try { done = document.execCommand("copy"); } catch (e) { done = false; }
  area.remove();
  return done;
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* пробуем запасной путь */ }
  }
  return copyWithTextarea(text);
}

function renderCopyButton() {
  const button = $("#copyPhone");
  const label = { null: "copyPhone", ok: "copied", fail: "copyFailShort" }[copyState];
  button.textContent = t(label);
  button.setAttribute("aria-label", t("copyAria"));
  button.classList.toggle("is-done", copyState === "ok");
  $("#copyStatus").textContent = copyState === "ok" ? t("copiedSr") : copyState === "fail" ? t("copyFailSr") : "";
}

function initCopyButton() {
  const button = $("#copyPhone");
  button.addEventListener("click", async () => {
    const done = await copyText(phoneToCopy());
    copyState = done ? "ok" : "fail";
    renderCopyButton();
    button.focus({ preventScroll: true });       // запасной вариант мог забрать фокус
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { copyState = null; renderCopyButton(); }, 2000);
  });
}

/* =====================================================================
   МОБИЛЬНОЕ МЕНЮ
   ===================================================================== */
function initMenu() {
  const drawer = $("#drawer");
  const overlay = $("#overlay");
  const opener = $("#menuOpen");
  const background = [$(".header"), $("#main"), $(".footer")];

  function setMenu(open, restoreFocus = true) {
    drawer.classList.toggle("is-open", open);
    overlay.classList.toggle("is-open", open);
    document.body.classList.toggle("no-scroll", open);
    opener.setAttribute("aria-expanded", String(open));
    background.forEach((node) => { node.inert = open; }); // фокус не уходит за меню
    if (open) setTimeout(() => $("#menuClose").focus(), 50);
    else if (restoreFocus) opener.focus();
  }

  opener.addEventListener("click", () => setMenu(true));
  $("#menuClose").addEventListener("click", () => setMenu(false));
  overlay.addEventListener("click", () => setMenu(false));
  $$("a[href^='#']", drawer).forEach((a) => a.addEventListener("click", () => setMenu(false, false)));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && drawer.classList.contains("is-open")) setMenu(false);
  });
  // При расширении окна до десктопа закрываем меню
  window.matchMedia("(min-width: 1200px)").addEventListener("change", (e) => {
    if (e.matches && drawer.classList.contains("is-open")) setMenu(false, false);
  });
}

/* =====================================================================
   ПОЛИТИКА КОНФИДЕНЦИАЛЬНОСТИ
   ===================================================================== */
function renderPolicy() {
  const op = CONFIG.operator;
  const vars = {
    operator: op.name[lang], inn: op.inn, email: op.email,
    address: CONFIG.address[lang], phone: CONFIG.clinicPhoneDisplay, brand: CONFIG.brandName,
    months: CONFIG.policy.retentionMonths, date: CONFIG.policy.updated
  };
  // Пока почта не указана, строки с ней пропускаются
  const usable = (text) => op.email !== "" || !text.includes("{email}");
  const body = $("#policyBody");
  body.replaceChildren(el("p", "muted", t("policyUpdated", vars)));
  if (CONFIG.policy.isDemo) body.append(el("p", "notice", t("policyDemo", vars)));
  I18N[lang].policySections.forEach(([title, ...blocks]) => {
    body.append(el("h3", "", title));
    blocks.forEach((block) => {
      if (Array.isArray(block)) {
        const list = el("ul");
        block.filter(usable).forEach((text) => list.append(el("li", "", fill(text, vars))));
        body.append(list);
      } else if (usable(block)) {
        body.append(el("p", "", fill(block, vars)));
      }
    });
  });
}

// <dialog> + showModal: фокус остаётся внутри окна, Esc закрывает его сам
function initPolicy() {
  const dialog = $("#policy");
  let opener = null;
  let pressedOnBackdrop = false;

  $$("[data-policy]").forEach((link) => link.addEventListener("click", (e) => {
    e.preventDefault();
    opener = link;
    dialog.showModal();
    document.body.classList.add("no-scroll");
    $("#policyBody").scrollTop = 0;
  }));
  $$("[data-policy-close]", dialog).forEach((b) => b.addEventListener("click", () => dialog.close()));
  // Клик по фону: и нажатие, и отпускание должны быть вне окна (не закрываем при выделении текста)
  dialog.addEventListener("pointerdown", (e) => { pressedOnBackdrop = e.target === dialog; });
  dialog.addEventListener("click", (e) => { if (pressedOnBackdrop && e.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => {
    document.body.classList.remove("no-scroll");
    if (opener) opener.focus({ preventScroll: true });
  });
}

/* =====================================================================
   ЯЗЫК
   ===================================================================== */
function applyLanguage(next) {
  lang = next === "ky" ? "ky" : "ru";
  storageSet("localStorage", "eldent_lang", lang);

  document.documentElement.lang = lang;
  document.title = t("title");
  $('meta[name="description"]').content = t("metaDesc");
  // Open Graph меняется вместе с <title> и description
  $('meta[property="og:title"]').content = t("title");
  $('meta[property="og:description"]').content = t("metaDesc");
  $('meta[property="og:locale"]').content = t("ogLocale");
  $('meta[property="og:locale:alternate"]').content = lang === "ru" ? "ky_KG" : "ru_RU";
  $('meta[property="og:site_name"]').content = CONFIG.clinicName;

  $$("[data-i18n]").forEach((node) => { node.textContent = t(node.dataset.i18n); });
  $$("[data-i18n-attr]").forEach((node) => {
    const [attr, key] = node.dataset.i18nAttr.split(":");
    node.setAttribute(attr, t(key));
  });
  $$("[data-address]").forEach((node) => { node.textContent = CONFIG.address[lang]; });
  $("#devText").textContent = t("devText", { brand: CONFIG.brandName });
  $$("[data-lang]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === lang)));

  $("#demoRecipient").textContent = t("demoRecipient", { brand: CONFIG.brandName });
  $('[data-i18n="requisites"]').textContent = t("requisites", { inn: CONFIG.operator.inn });
  renderPolicy();

  renderPrices();
  renderSchedule();
  serviceSelect.render();
  calendar.render();
  timeSelect.render();
  resetDirectLink();
  renderCopyButton();
  Object.keys(fieldErrors).forEach((f) => { $(FIELD_MAP[f].error).textContent = t(fieldErrors[f]); });
  if (statusState) setStatus(statusState.key, statusState.type, statusState.vars);
}

/* =====================================================================
   ССЫЛКИ ИЗ CONFIG
   ===================================================================== */
function applyConfig() {
  $$("[data-phone-text]").forEach((node) => { node.textContent = CONFIG.clinicPhoneDisplay; });
  $$("[data-gis-open]").forEach((a) => { a.href = CONFIG.twoGisUrl; });
  $$("[data-gis-route]").forEach((a) => { a.href = CONFIG.twoGisRouteUrl; });
  $("#devWa").href = "https://wa.me/" + CONFIG.authorWhatsapp;
  $("#devTg").href = "https://t.me/" + CONFIG.authorTelegram;
}

/* ========== Запуск ========== */
applyConfig();
initTabsKeyboard();
initMenu();
initPolicy();
initCopyButton();
$$("[data-lang]").forEach((b) => b.addEventListener("click", () => applyLanguage(b.dataset.lang)));
applyLanguage(storageGet("localStorage", "eldent_lang"));
initForm();
// Раз в минуту обновляем статус клиники и убираем прошедшие дату и время
setInterval(() => { renderSchedule(); calendar.render(); timeSelect.render(); }, 60000);
