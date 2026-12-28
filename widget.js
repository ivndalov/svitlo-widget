const URL = "https://raw.githubusercontent.com/ivndalov/svitlo-widget/main/data/schedule.json";
const CACHE_NAME = "svitlo_13_1_cache.json";

const C = {
  bgTop: new Color("#171616"),
  bgBot: new Color("#121111"),

  // Шкала для головного екрана
  on: new Color("#EFE8E6"),
  offBg: new Color("#211F1F"),
  offStripe: new Color("#332F2F"),

  // Тексти
  text: new Color("#F5EFED"),
  sub: new Color("#D4C9C7"),
  muted: new Color("#9A9292"),
  dim: new Color("#6E6868"),
  marker: new Color("#FFFFFF"),
  markerHalo: new Color("#121111"),

  // Шкала для екрана блокування (нативний контраст як у віджета батареї)
  lockOn: new Color("#FFFFFF", 0.95),
  lockOff: new Color("#FFFFFF", 0.22),
  lockMarker: new Color("#FFFFFF", 1),
  lockHalo: new Color("#000000", 0.9),
};

const fm = FileManager.local();
const cachePath = fm.joinPath(fm.documentsDirectory(), CACHE_NAME);

async function loadData() {
  try {
    const req = new Request(URL);
    req.timeoutInterval = 10;
    const data = await req.loadJSON();
    fm.writeString(cachePath, JSON.stringify(data));
    return { data, offline: false };
  } catch (e) {
    if (fm.fileExists(cachePath)) {
      return { data: JSON.parse(fm.readString(cachePath)), offline: true };
    }
    throw e;
  }
}

function fmtHM(d) {
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function fmtUpdated(raw) {
  if (!raw) return "—";
  const d = new Date(raw);
  if (!isNaN(d.getTime())) return fmtHM(d);
  const m = String(raw).match(/(\d{1,2}:\d{2})/);
  return m ? m[1] : String(raw).slice(0, 16);
}

function fmtDur(ms) {
  const totalMin = Math.round(ms / 60000);
  if (totalMin < 60) return `${totalMin} хв`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (m === 0) return `${h} год`;
  if (m === 30) return `${h},5 год`;
  return `${h}г ${m}хв`;
}

function getDayBounds(now) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return { start, end };
}

// Об'єднуємо стикові інтервали (наприклад, через північ 23:00–00:00 і 00:00–02:00)
function mergeOutages(rawOutages) {
  const sorted = (rawOutages || [])
    .map(o => ({ start: new Date(o.start), end: new Date(o.end) }))
    .filter(o => !isNaN(o.start) && !isNaN(o.end) && o.end > o.start)
    .sort((a, b) => a.start - b.start);

  const merged = [];
  for (const slot of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && slot.start.getTime() <= prev.end.getTime()) {
      if (slot.end > prev.end) prev.end = slot.end;
    } else {
      merged.push({ start: slot.start, end: slot.end });
    }
  }
  return merged;
}

function getTodayOffSegments(merged, now) {
  const { start: dayStart, end: dayEnd } = getDayBounds(now);
  const segs = [];
  for (const o of merged) {
    const s = new Date(Math.max(o.start.getTime(), dayStart.getTime()));
    const e = new Date(Math.min(o.end.getTime(), dayEnd.getTime()));
    if (e > s) segs.push({ start: s, end: e });
  }
  return segs;
}

// Обчислюємо інтервали, коли світло Є (щоб не накладати темне поверх світлого)
function getTodayOnSegments(offSegs, now) {
  const { start: dayStart, end: dayEnd } = getDayBounds(now);
  const onSegs = [];
  let cursor = dayStart;

  for (const off of offSegs) {
    if (off.start > cursor) {
      onSegs.push({ start: cursor, end: off.start });
    }
    if (off.end > cursor) cursor = off.end;
  }
  if (cursor < dayEnd) {
    onSegs.push({ start: cursor, end: dayEnd });
  }
  return onSegs;
}

function getStatus(merged, now) {
  for (let i = 0; i < merged.length; i++) {
    const slot = merged[i];
    if (now >= slot.start && now < slot.end) {
      const nextOff = merged[i + 1];
      let detail = "Далі за графіком без відключень";
      if (nextOff) {
        const lightMs = nextOff.start.getTime() - slot.end.getTime();
        detail = `Далі зі світлом ${fmtDur(lightMs)} (до ${fmtHM(nextOff.start)})`;
      }
      return {
        isOn: false,
        nextChange: slot.end,
        statusLabel: "Немає світла",
        nextText: `Увімкнуть о ${fmtHM(slot.end)}`,
        lockNext: `Увімкн. ${fmtHM(slot.end)}`,
        detail,
      };
    }
    if (slot.start > now) {
      const offMs = slot.end.getTime() - slot.start.getTime();
      return {
        isOn: true,
        nextChange: slot.start,
        statusLabel: "Світло є",
        nextText: `Вимкнуть о ${fmtHM(slot.start)}`,
        lockNext: `Вимкн. ${fmtHM(slot.start)}`,
        detail: `Вимкнуть на ${fmtDur(offMs)} (до ${fmtHM(slot.end)})`,
      };
    }
  }
  return {
    isOn: true,
    nextChange: null,
    statusLabel: "Світло є",
    nextText: "Відключень немає",
    lockNext: "Без відключень",
    detail: "На сьогодні за графіком усе стабільно",
  };
}

function addSymbol(stack, name, size, color) {
  const sym = SFSymbol.named(name);
  if (!sym) return null;
  sym.applyFont(Font.semiboldSystemFont(size));
  const img = stack.addImage(sym.image);
  img.imageSize = new Size(size, size);
  if (color) img.tintColor = color;
  return img;
}

function drawTimelineBar(onSegments, now, opts = {}) {
  const W = opts.W || 640;
  const H = opts.H || 50;
  const padX = opts.padX || 4;
  const barY = opts.barY || 15;
  const barH = opts.barH || 24;
  const radius = opts.radius || 7;
  const onColor = opts.onColor || C.on;
  const offColor = opts.offColor || C.offBg;
  const stripeColor = opts.stripeColor || null;
  const markerColor = opts.markerColor || C.marker;
  const haloColor = opts.haloColor || C.markerHalo;
  const barW = W - padX * 2;

  const { start: dayStart, end: dayEnd } = getDayBounds(now);
  const totalMs = dayEnd.getTime() - dayStart.getTime();

  const ctx = new DrawContext();
  ctx.size = new Size(W, H);
  ctx.opaque = false;
  ctx.respectScreenScale = false;

  // 1. Основа шкали = відключення (темна / тьмяна)
  const bgPath = new Path();
  bgPath.addRoundedRect(new Rect(padX, barY, barW, barH), radius, radius);
  ctx.setFillColor(offColor);
  ctx.addPath(bgPath);
  ctx.fillPath();

  // Легка вертикальна штриховка на темних ділянках (лише для головного екрана)
  if (stripeColor) {
    ctx.setFillColor(stripeColor);
    for (let x = padX + 8; x < padX + barW - 6; x += 10) {
      ctx.fillRect(new Rect(x, barY + 4, 2, barH - 8));
    }
  }

  // 2. Світлі сегменти = коли світло Є (не перекриваються напівпрозорим!)
  ctx.setFillColor(onColor);
  for (const seg of onSegments) {
    const x1 = padX + ((seg.start - dayStart) / totalMs) * barW;
    const x2 = padX + ((seg.end - dayStart) / totalMs) * barW;
    const segW = Math.max(4, x2 - x1);
    const p = new Path();
    p.addRoundedRect(new Rect(x1, barY, segW, barH), 3, 3);
    ctx.addPath(p);
    ctx.fillPath();
  }

  // 3. Індикатор поточного часу
  const nowRatio = Math.min(1, Math.max(0, (now - dayStart) / totalMs));
  const nowX = Math.min(W - padX - 8, Math.max(padX + 8, padX + nowRatio * barW));

  ctx.setFillColor(haloColor);
  const haloLine = new Path();
  haloLine.addRoundedRect(new Rect(nowX - 4, barY - 5, 8, barH + 10), 4, 4);
  ctx.addPath(haloLine);
  ctx.fillPath();

  const haloDot = new Path();
  haloDot.addEllipse(new Rect(nowX - 8, barY - 12, 16, 16));
  ctx.addPath(haloDot);
  ctx.fillPath();

  ctx.setFillColor(markerColor);
  const line = new Path();
  line.addRoundedRect(new Rect(nowX - 2.2, barY - 3, 4.4, barH + 6), 2.2, 2.2);
  ctx.addPath(line);
  ctx.fillPath();

  const dot = new Path();
  dot.addEllipse(new Rect(nowX - 5.5, barY - 9.5, 11, 11));
  ctx.addPath(dot);
  ctx.fillPath();

  return ctx.getImage();
}

// === ЕКРАН БЛОКУВАННЯ (accessoryRectangular) ===
function buildLockWidget(onSegs, status, now, offline) {
  const w = new ListWidget();
  w.setPadding(1, 2, 1, 2);

  // 1. Іконка + чіткий статус
  const top = w.addStack();
  top.layoutHorizontally();
  top.centerAlignContent();

  addSymbol(top, status.isOn ? "bolt.fill" : "bolt.slash.fill", 12);
  top.addSpacer(4);

  const st = top.addText(status.statusLabel);
  st.font = Font.boldSystemFont(13);
  st.lineLimit = 1;

  top.addSpacer();

  if (offline) {
    addSymbol(top, "wifi.slash", 10);
  }

  w.addSpacer(2);

  // 2. Час наступної події + живий таймер
  const mid = w.addStack();
  mid.layoutHorizontally();
  mid.centerAlignContent();

  const nxt = mid.addText(status.lockNext);
  nxt.font = Font.mediumSystemFont(11.5);
  nxt.textOpacity = 0.9;
  nxt.lineLimit = 1;
  nxt.minimumScaleFactor = 0.8;

  mid.addSpacer();

  if (status.nextChange) {
    const timer = mid.addDate(status.nextChange);
    timer.applyTimerStyle();
    timer.font = Font.boldMonospacedSystemFont(11.5);
    timer.rightAlignText();
    timer.lineLimit = 1;
  }

  w.addSpacer(4);

  // 3. Робоча шкала 00–24 (яскраве = світло є, тьмяне = немає)
  const barImg = w.addImage(
    drawTimelineBar(onSegs, now, {
      W: 360,
      H: 28,
      padX: 2,
      barY: 9,
      barH: 13,
      radius: 4,
      onColor: C.lockOn,
      offColor: C.lockOff,
      markerColor: C.lockMarker,
      haloColor: C.lockHalo,
    })
  );
  barImg.resizable = true;

  w.addSpacer(1);

  // 4. Мітки часу
  const labels = w.addStack();
  labels.layoutHorizontally();
  const marks = ["00", "06", "12", "18", "24"];
  for (let i = 0; i < marks.length; i++) {
    const t = labels.addText(marks[i]);
    t.font = Font.mediumMonospacedSystemFont(8);
    t.textOpacity = 0.7;
    if (i < marks.length - 1) labels.addSpacer();
  }

  return w;
}

// === ГОЛОВНИЙ ЕКРАН (Medium) ===
function buildMediumWidget(data, offSegs, onSegs, status, now, offline) {
  const offMs = offSegs.reduce((sum, s) => sum + (s.end - s.start), 0);

  const w = new ListWidget();
  const grad = new LinearGradient();
  grad.colors = [C.bgTop, C.bgBot];
  grad.locations = [0, 1];
  w.backgroundGradient = grad;
  w.setPadding(13, 16, 12, 16);

  // 1. ВЕРХ: іконка + статус зліва, черга + офлайн-іконка справа
  const top = w.addStack();
  top.layoutHorizontally();
  top.centerAlignContent();

  addSymbol(top, status.isOn ? "bolt.fill" : "bolt.slash.fill", 12, status.isOn ? C.text : C.muted);
  top.addSpacer(5);

  const statusTxt = top.addText(status.statusLabel.toUpperCase());
  statusTxt.font = Font.boldSystemFont(10.5);
  statusTxt.textColor = status.isOn ? C.text : C.muted;

  top.addSpacer();

  const groupTxt = top.addText(`Черга ${data.group || "13.1"}`);
  groupTxt.font = Font.mediumSystemFont(10.5);
  groupTxt.textColor = C.dim;

  if (offline) {
    top.addSpacer(5);
    addSymbol(top, "wifi.slash", 10, C.muted);
  }

  w.addSpacer(6);

  // 2. ГОЛОВНЕ: подія зліва, "через [таймер]" справа
  const mid = w.addStack();
  mid.layoutHorizontally();
  mid.centerAlignContent();

  const nextLbl = mid.addText(status.nextText);
  nextLbl.font = Font.boldSystemFont(16.5);
  nextLbl.textColor = C.text;
  nextLbl.lineLimit = 1;
  nextLbl.minimumScaleFactor = 0.75;

  mid.addSpacer();

  if (status.nextChange) {
    const right = mid.addStack();
    right.layoutHorizontally();
    right.centerAlignContent();

    const inLbl = right.addText("через ");
    inLbl.font = Font.systemFont(11.5);
    inLbl.textColor = C.muted;

    const timer = right.addDate(status.nextChange);
    timer.applyTimerStyle();
    timer.font = Font.boldMonospacedSystemFont(15.5);
    timer.textColor = C.sub;
    timer.rightAlignText();
  }

  w.addSpacer(2);

  // 3. КОНТЕКСТ: скільки триватиме наступний етап
  const detailTxt = w.addText(status.detail);
  detailTxt.font = Font.systemFont(11.5);
  detailTxt.textColor = C.muted;
  detailTxt.lineLimit = 1;
  detailTxt.minimumScaleFactor = 0.8;

  w.addSpacer(6);

  // 4. ШКАЛА 00:00 → 00:00 (світлі = є, темні зі штриховкою = немає)
  const barImg = w.addImage(
    drawTimelineBar(onSegs, now, {
      stripeColor: C.offStripe,
    })
  );
  barImg.resizable = true;

  w.addSpacer(3);

  const labelsRow = w.addStack();
  labelsRow.layoutHorizontally();
  const marks = ["00:00", "06:00", "12:00", "18:00", "00:00"];
  for (let i = 0; i < marks.length; i++) {
    const t = labelsRow.addText(marks[i]);
    t.font = Font.mediumMonospacedSystemFont(9);
    t.textColor = C.muted;
    if (i < marks.length - 1) labelsRow.addSpacer();
  }

  w.addSpacer(7);

  // 5. НИЗ: інтервали без світла + час оновлення
  const bottom = w.addStack();
  bottom.layoutHorizontally();
  bottom.centerAlignContent();

  let summary;
  if (offSegs.length === 0) {
    summary = "Зі світлом: 24 год";
  } else if (offSegs.length <= 2) {
    const slotsStr = offSegs.map(s => `${fmtHM(s.start)}–${fmtHM(s.end)}`).join(", ");
    summary = `Без світла (${fmtDur(offMs)}): ${slotsStr}`;
  } else {
    summary = `Без світла: ${fmtDur(offMs)} (${offSegs.length} відкл.)`;
  }

  const sumTxt = bottom.addText(summary);
  sumTxt.font = Font.systemFont(10);
  sumTxt.textColor = C.muted;
  sumTxt.lineLimit = 1;
  sumTxt.minimumScaleFactor = 0.72;

  bottom.addSpacer();

  const updTxt = bottom.addText(`Оновл. ${fmtUpdated(data.updated_at)}`);
  updTxt.font = Font.regularMonospacedSystemFont(9);
  updTxt.textColor = C.dim;
  updTxt.lineLimit = 1;

  return w;
}

const { data, offline } = await loadData();
const now = new Date();
const merged = mergeOutages(data.outages);
const offSegs = getTodayOffSegments(merged, now);
const onSegs = getTodayOnSegments(offSegs, now);
const status = getStatus(merged, now);

const isLock = config.widgetFamily === "accessoryRectangular";
const widget = isLock
  ? buildLockWidget(onSegs, status, now, offline)
  : buildMediumWidget(data, offSegs, onSegs, status, now, offline);

if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentMedium();
}
Script.complete();
