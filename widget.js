const REPO = "ivndalov/svitlo-widget";
const DATA_PATH = "data/schedule.json";
const DATA_API_URL = `https://api.github.com/repos/${REPO}/contents/${DATA_PATH}`;
const DATA_RAW_URL = `https://raw.githubusercontent.com/${REPO}/main/${DATA_PATH}`;
const CACHE_NAME = "svitlo_13_1_cache.json";

const C = {
  bgTop: new Color("#171616"),
  bgBot: new Color("#121111"),

  // Шкала для головного екрана
  on: new Color("#EFE8E6"),
  offBg: new Color("#211F1F"),
  offStripe: new Color("#332F2F"),
  tickLine: new Color("#6E6868"),

  // Тексти
  text: new Color("#F5EFED"),
  sub: new Color("#D4C9C7"),
  muted: new Color("#9A9292"),
  dim: new Color("#6E6868"),
  marker: new Color("#FFFFFF"),
  markerHalo: new Color("#121111"),

  // Шкала для екрана блокування
  lockOn: new Color("#FFFFFF", 0.95),
  lockOff: new Color("#FFFFFF", 0.22),
  lockTick: new Color("#FFFFFF", 0.5),
  lockText: new Color("#FFFFFF", 0.85),
  lockMarker: new Color("#FFFFFF", 1),
  lockHalo: new Color("#000000", 0.9),
};

const fm = FileManager.local();
const cachePath = fm.joinPath(fm.documentsDirectory(), CACHE_NAME);

async function fetchSchedule(url, useApi) {
  const req = new Request(`${url}${useApi ? "" : `?t=${Date.now()}`}`);
  req.timeoutInterval = useApi ? 5 : 10;
  req.headers = {
    "User-Agent": "svitlo-widget/2.1",
    "Cache-Control": "no-cache",
  };
  if (useApi) req.headers["Accept"] = "application/vnd.github.v3.raw";

  const body = await req.loadString();
  const status = req.response ? req.response.statusCode : 0;
  if (status !== 200 || !body) throw new Error(`HTTP ${status}`);

  let data = JSON.parse(body);
  if (useApi && data && data.content && data.encoding === "base64") {
    const decoded = Data.fromBase64String(data.content.replace(/\s+/g, "")).toRawString();
    data = JSON.parse(decoded);
  }
  if (data && Array.isArray(data.outages)) {
    return data;
  }
  throw new Error("Invalid schedule JSON");
}

async function loadData() {
  const sources = [
    [DATA_API_URL, true],
    [DATA_RAW_URL, false],
  ];

  for (const [url, isApi] of sources) {
    try {
      const data = await fetchSchedule(url, isApi);
      fm.writeString(cachePath, JSON.stringify(data));
      return { data, offline: false };
    } catch (e) {
      // Переходимо до резервного джерела
    }
  }

  if (fm.fileExists(cachePath)) {
    return { data: JSON.parse(fm.readString(cachePath)), offline: true };
  }
  throw new Error("Не вдалося завантажити графік");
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

function getTransitionMarks(offSegs, now) {
  const { start: dayStart, end: dayEnd } = getDayBounds(now);
  const map = new Map();

  for (const seg of offSegs) {
    if (seg.start > dayStart && seg.start < dayEnd) {
      map.set(seg.start.getTime(), seg.start);
    }
    if (seg.end > dayStart && seg.end < dayEnd) {
      map.set(seg.end.getTime(), seg.end);
    }
  }

  const dates = Array.from(map.values()).sort((a, b) => a - b);
  if (dates.length === 0) {
    return [
      { date: dayStart, label: "00:00" },
      { date: dayEnd, label: "24:00" },
    ];
  }
  return dates.map(d => ({ date: d, label: fmtHM(d) }));
}

function layoutLabels(points, W, minGap, margin) {
  if (points.length === 0) return [];
  const items = points.map(p => ({
    ...p,
    lx: Math.min(W - margin, Math.max(margin, p.x)),
  }));

  for (let iter = 0; iter < 14; iter++) {
    for (let i = 1; i < items.length; i++) {
      const diff = items[i].lx - items[i - 1].lx;
      if (diff < minGap) {
        const shift = (minGap - diff) / 2;
        items[i - 1].lx -= shift;
        items[i].lx += shift;
      }
    }
    if (items[0].lx < margin) items[0].lx = margin;
    if (items[items.length - 1].lx > W - margin) items[items.length - 1].lx = W - margin;

    for (let i = 1; i < items.length; i++) {
      if (items[i].lx - items[i - 1].lx < minGap) {
        items[i].lx = items[i - 1].lx + minGap;
      }
    }
    if (items[items.length - 1].lx > W - margin) {
      items[items.length - 1].lx = W - margin;
      for (let i = items.length - 2; i >= 0; i--) {
        if (items[i + 1].lx - items[i].lx < minGap) {
          items[i].lx = items[i + 1].lx - minGap;
        }
      }
    }
  }
  return items;
}

function getStatus(merged, now) {
  for (let i = 0; i < merged.length; i++) {
    const slot = merged[i];
    if (now >= slot.start && now < slot.end) {
      const nextOff = merged[i + 1];
      let detail = "Далі без відключень";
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

// Чітка Retina-шкала без відстаючого статичного часу над маркером
function drawTimeline(onSegments, offSegments, now, opts = {}) {
  const isLock = !!opts.isLock;
  const W = isLock ? 160 : 300;
  const H = isLock ? 28 : 40;
  const padX = 1;
  const barY = isLock ? 5 : 7;
  const barH = isLock ? 8 : 13;
  const radius = isLock ? 2.5 : 4;
  const barW = W - padX * 2;

  const onColor = isLock ? C.lockOn : C.on;
  const offColor = isLock ? C.lockOff : C.offBg;
  const stripeColor = isLock ? null : C.offStripe;
  const markerColor = isLock ? C.lockMarker : C.marker;
  const haloColor = isLock ? C.lockHalo : C.markerHalo;
  const tickColor = isLock ? C.lockTick : C.tickLine;
  const labelColor = isLock ? C.lockText : C.sub;

  const { start: dayStart, end: dayEnd } = getDayBounds(now);
  const totalMs = dayEnd.getTime() - dayStart.getTime();

  const ctx = new DrawContext();
  ctx.size = new Size(W, H);
  ctx.opaque = false;
  ctx.respectScreenScale = true;

  // 1. Основа шкали (відключення)
  const bgPath = new Path();
  bgPath.addRoundedRect(new Rect(padX, barY, barW, barH), radius, radius);
  ctx.setFillColor(offColor);
  ctx.addPath(bgPath);
  ctx.fillPath();

  if (stripeColor) {
    ctx.setFillColor(stripeColor);
    for (let x = padX + 4; x < padX + barW - 3; x += 5) {
      ctx.fillRect(new Rect(x, barY + 2, 1, barH - 4));
    }
  }

  // 2. Світлі блоки (світло є)
  ctx.setFillColor(onColor);
  for (const seg of onSegments) {
    const x1 = padX + ((seg.start - dayStart) / totalMs) * barW;
    const x2 = padX + ((seg.end - dayStart) / totalMs) * barW;
    const segW = Math.max(2, x2 - x1);
    const segR = Math.min(2.5, segW / 2);
    const p = new Path();
    p.addRoundedRect(new Rect(x1, barY, segW, barH), segR, segR);
    ctx.addPath(p);
    ctx.fillPath();
  }

  // 3. Чіткий маркер поточного положення (без статичного тексту часу)
  const nowRatio = Math.min(1, Math.max(0, (now - dayStart) / totalMs));
  const nowX = Math.min(W - 4, Math.max(4, padX + nowRatio * barW));

  ctx.setFillColor(haloColor);
  const haloLine = new Path();
  haloLine.addRoundedRect(new Rect(nowX - 2, barY - 2.5, 4, barH + 5), 2, 2);
  ctx.addPath(haloLine);
  ctx.fillPath();

  const dotSize = isLock ? 4 : 5;
  const haloDot = new Path();
  haloDot.addEllipse(new Rect(nowX - (dotSize + 2) / 2, barY - (dotSize + 2) / 2 - 1.5, dotSize + 2, dotSize + 2));
  ctx.addPath(haloDot);
  ctx.fillPath();

  ctx.setFillColor(markerColor);
  const line = new Path();
  line.addRoundedRect(new Rect(nowX - 1, barY - 1.5, 2, barH + 3), 1, 1);
  ctx.addPath(line);
  ctx.fillPath();

  const dot = new Path();
  dot.addEllipse(new Rect(nowX - dotSize / 2, barY - dotSize / 2 - 1.5, dotSize, dotSize));
  ctx.addPath(dot);
  ctx.fillPath();

  // 4. Реальні години перемикань під шкалою
  let marks = getTransitionMarks(offSegments, now);
  if (isLock && marks.length > 4) {
    marks = marks
      .slice()
      .sort((a, b) => Math.abs(a.date - now) - Math.abs(b.date - now))
      .slice(0, 4)
      .sort((a, b) => a.date - b.date);
  }

  const rawPoints = marks.map(m => ({
    x: padX + ((m.date - dayStart) / totalMs) * barW,
    label: m.label,
  }));

  const minGap = isLock ? 29 : 34;
  const margin = isLock ? 14 : 16;
  const placed = layoutLabels(rawPoints, W, minGap, margin);

  const fontSize = isLock ? 7.5 : 9.5;
  const boxW = isLock ? 28 : 34;
  const tickTop = barY + barH + 1.5;
  const tickBot = barY + barH + (isLock ? 4 : 5.5);
  const textY = tickBot + 1;

  ctx.setStrokeColor(tickColor);
  ctx.setLineWidth(isLock ? 0.8 : 1);
  ctx.setFont(Font.mediumMonospacedSystemFont(fontSize));
  ctx.setTextColor(labelColor);
  ctx.setTextAlignedCenter();

  for (const item of placed) {
    const tp = new Path();
    tp.move(new Point(item.x, tickTop));
    tp.addLine(new Point(item.lx, tickBot));
    ctx.addPath(tp);
    ctx.strokePath();

    ctx.drawTextInRect(item.label, new Rect(item.lx - boxW / 2, textY, boxW, fontSize + 4));
  }

  return ctx.getImage();
}

function setSmartRefresh(widget, status, now) {
  const fiveMinLater = now.getTime() + 5 * 60 * 1000;
  let target = fiveMinLater;
  if (status.nextChange) {
    const rightAfterSwitch = status.nextChange.getTime() + 2000;
    if (rightAfterSwitch > now.getTime() && rightAfterSwitch < fiveMinLater) {
      target = rightAfterSwitch;
    }
  }
  widget.refreshAfterDate = new Date(target);
}

// === ЕКРАН БЛОКУВАННЯ (accessoryRectangular) ===
function buildLockWidget(onSegs, offSegs, status, now, offline) {
  const w = new ListWidget();
  w.setPadding(1, 2, 1, 2);
  setSmartRefresh(w, status, now);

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

  w.addSpacer(1);

  const mid = w.addStack();
  mid.layoutHorizontally();
  mid.centerAlignContent();

  const nxt = mid.addText(status.lockNext);
  nxt.font = Font.mediumSystemFont(11.5);
  nxt.textOpacity = 0.9;
  nxt.lineLimit = 1;
  nxt.minimumScaleFactor = 0.75;

  mid.addSpacer();

  if (status.nextChange) {
    const timer = mid.addDate(status.nextChange);
    timer.applyTimerStyle();
    timer.font = Font.boldMonospacedSystemFont(11.5);
    timer.rightAlignText();
    timer.lineLimit = 1;
    timer.minimumScaleFactor = 0.8;
  }

  w.addSpacer(2);

  const barImg = w.addImage(drawTimeline(onSegs, offSegs, now, { isLock: true }));
  barImg.resizable = true;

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
  setSmartRefresh(w, status, now);

  // 1. ВЕРХ: статус + черга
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

  // 2. ГОЛОВНЕ: подія зліва, живий таймер строго справа
  const mid = w.addStack();
  mid.layoutHorizontally();
  mid.centerAlignContent();

  const nextLbl = mid.addText(status.nextText);
  nextLbl.font = Font.boldSystemFont(16.5);
  nextLbl.textColor = C.text;
  nextLbl.lineLimit = 1;
  nextLbl.minimumScaleFactor = 0.78;

  mid.addSpacer();

  if (status.nextChange) {
    const timer = mid.addDate(status.nextChange);
    timer.applyTimerStyle();
    timer.font = Font.boldMonospacedSystemFont(16);
    timer.textColor = C.sub;
    timer.rightAlignText();
  }

  w.addSpacer(2);

  // 3. КОНТЕКСТ: тривалість зліва, "залишилось" строго під таймером справа
  const subRow = w.addStack();
  subRow.layoutHorizontally();
  subRow.centerAlignContent();

  const detailTxt = subRow.addText(status.detail);
  detailTxt.font = Font.systemFont(11);
  detailTxt.textColor = C.muted;
  detailTxt.lineLimit = 1;
  detailTxt.minimumScaleFactor = 0.75;

  subRow.addSpacer();

  if (status.nextChange) {
    const remTxt = subRow.addText("залишилось");
    remTxt.font = Font.systemFont(10);
    remTxt.textColor = C.dim;
    remTxt.lineLimit = 1;
    remTxt.rightAlignText();
  }

  w.addSpacer(8);

  // 4. ЧІТКА RETINA-ШКАЛА з реальними межами перемикань
  const barImg = w.addImage(drawTimeline(onSegs, offSegs, now, { isLock: false }));
  barImg.resizable = true;

  w.addSpacer(6);

  // 5. НИЗ: підсумок годин без світла + час оновлення
  const bottom = w.addStack();
  bottom.layoutHorizontally();
  bottom.centerAlignContent();

  const summary =
    offSegs.length === 0
      ? "Зі світлом: 24 год"
      : `Без світла: ${fmtDur(offMs)} (${offSegs.length} відкл.)`;

  const sumTxt = bottom.addText(summary);
  sumTxt.font = Font.systemFont(10);
  sumTxt.textColor = C.muted;
  sumTxt.lineLimit = 1;
  sumTxt.minimumScaleFactor = 0.75;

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
  ? buildLockWidget(onSegs, offSegs, status, now, offline)
  : buildMediumWidget(data, offSegs, onSegs, status, now, offline);

if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentMedium();
}
Script.complete();
