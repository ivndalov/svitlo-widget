const URL = "https://raw.githubusercontent.com/ivndalov/svitlo-widget/main/data/schedule.json";
const CACHE_NAME = "svitlo_13_1_cache.json";

const C = {
  bgTop: new Color("#171616"),
  bgBot: new Color("#121111"),

  // Шкала: світлий блок = світло є, темний = немає
  on: new Color("#EAE2E0"),
  off: new Color("#272525"),
  tick: new Color("#121111", 0.65),

  // Тексти
  text: new Color("#F5EFED"),
  sub: new Color("#D4C9C7"),
  muted: new Color("#918A8A"),
  dim: new Color("#6B6666"),
  marker: new Color("#FFFFFF"),
  markerHalo: new Color("#121111"),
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

function getDayBounds(now) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return { start, end };
}

function getTodaySegments(outages, now) {
  const { start: dayStart, end: dayEnd } = getDayBounds(now);
  const segs = [];

  for (const o of outages) {
    const s = new Date(o.start);
    const e = new Date(o.end);
    if (isNaN(s) || isNaN(e)) continue;
    const clampedStart = new Date(Math.max(s.getTime(), dayStart.getTime()));
    const clampedEnd = new Date(Math.min(e.getTime(), dayEnd.getTime()));
    if (clampedEnd > clampedStart) {
      segs.push({ start: clampedStart, end: clampedEnd });
    }
  }
  return segs.sort((a, b) => a.start - b.start);
}

function getStatus(outages, now) {
  const sorted = outages
    .map(o => ({ start: new Date(o.start), end: new Date(o.end) }))
    .filter(o => !isNaN(o.start) && !isNaN(o.end))
    .sort((a, b) => a.start - b.start);

  for (const slot of sorted) {
    if (now >= slot.start && now < slot.end) {
      return {
        isOn: false,
        nextChange: slot.end,
        badge: "НЕМАЄ СВІТЛА",
        nextText: `Увімкнення о ${fmtHM(slot.end)}`,
      };
    }
    if (slot.start > now) {
      return {
        isOn: true,
        nextChange: slot.start,
        badge: "СВІТЛО Є",
        nextText: `Вимкнення о ${fmtHM(slot.start)}`,
      };
    }
  }
  return {
    isOn: true,
    nextChange: null,
    badge: "СВІТЛО Є",
    nextText: "Відключень не заплановано",
  };
}

function formatHours(ms) {
  const h = ms / 3600000;
  const rounded = Math.round(h * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}` : `${rounded}`.replace(".", ",");
}

function drawTimelineBar(segments, now) {
  const W = 640;
  const H = 56;
  const padX = 2;
  const barY = 18;
  const barH = 26;
  const barW = W - padX * 2;
  const radius = 8;

  const { start: dayStart, end: dayEnd } = getDayBounds(now);
  const totalMs = dayEnd.getTime() - dayStart.getTime();

  const ctx = new DrawContext();
  ctx.size = new Size(W, H);
  ctx.opaque = false;
  ctx.respectScreenScale = false;

  // Базова смуга (світло є)
  const bgPath = new Path();
  bgPath.addRoundedRect(new Rect(padX, barY, barW, barH), radius, radius);
  ctx.setFillColor(C.on);
  ctx.addPath(bgPath);
  ctx.fillPath();

  // Сегменти відключень (темні)
  ctx.setFillColor(C.off);
  for (const seg of segments) {
    const x1 = padX + ((seg.start - dayStart) / totalMs) * barW;
    const x2 = padX + ((seg.end - dayStart) / totalMs) * barW;
    const segW = Math.max(4, x2 - x1);
    const p = new Path();
    p.addRoundedRect(new Rect(x1, barY, segW, barH), 2, 2);
    ctx.addPath(p);
    ctx.fillPath();
  }

  // Тонкі ділення кожні 3 години
  //ctx.setFillColor(C.tick);
  //for (let h = 3; h < 24; h += 3) {
  //  const tx = padX + (h / 24) * barW;
  //  ctx.fillRect(new Rect(tx - 1, barY, 2, barH));
  //}

  // Індикатор поточного часу
  const nowRatio = Math.min(1, Math.max(0, (now - dayStart) / totalMs));
  const nowX = Math.min(W - padX - 8, Math.max(padX + 8, padX + nowRatio * barW));

  ctx.setFillColor(C.markerHalo);
  const haloLine = new Path();
  haloLine.addRoundedRect(new Rect(nowX - 4, barY - 6, 8, barH + 12), 4, 4);
  ctx.addPath(haloLine);
  ctx.fillPath();

  const haloDot = new Path();
  haloDot.addEllipse(new Rect(nowX - 9, barY - 13, 18, 18));
  ctx.addPath(haloDot);
  ctx.fillPath();

  ctx.setFillColor(C.marker);
  const line = new Path();
  line.addRoundedRect(new Rect(nowX - 2.2, barY - 4, 4.4, barH + 8), 2.2, 2.2);
  ctx.addPath(line);
  ctx.fillPath();

  const dot = new Path();
  dot.addEllipse(new Rect(nowX - 6, barY - 10, 12, 12));
  ctx.addPath(dot);
  ctx.fillPath();

  return ctx.getImage();
}

const { data, offline } = await loadData();
const now = new Date();
const outages = data.outages || [];
const todaySegs = getTodaySegments(outages, now);
const status = getStatus(outages, now);

const offMs = todaySegs.reduce((sum, s) => sum + (s.end - s.start), 0);
const onMs = Math.max(0, 86400000 - offMs);

const w = new ListWidget();
const grad = new LinearGradient();
grad.colors = [C.bgTop, C.bgBot];
grad.locations = [0, 1];
w.backgroundGradient = grad;
w.setPadding(16, 16, 15, 16);

// === 1. ВЕРХНІЙ РЯДОК: чистий статус без фону (не ламається в Tinted iOS) ===
const top = w.addStack();
top.layoutHorizontally();
top.centerAlignContent();

const statusTxt = top.addText(`${status.isOn ? "●" : "○"} ${status.badge}`);
statusTxt.font = Font.semiboldSystemFont(10.5);
statusTxt.textColor = status.isOn ? C.text : C.muted;

top.addSpacer();

const groupTxt = top.addText(`Черга ${data.group || "13.1"}${offline ? " • офлайн" : ""}`);
groupTxt.font = Font.mediumSystemFont(10.5);
groupTxt.textColor = C.dim;

w.addSpacer(8);

// === 2. ОСНОВНИЙ РЯДОК: подія зліва, живий таймер справа ===
const mid = w.addStack();
mid.layoutHorizontally();
mid.centerAlignContent();

const nextLbl = mid.addText(status.nextText);
nextLbl.font = Font.semiboldSystemFont(17);
nextLbl.textColor = C.text;
nextLbl.lineLimit = 1;
nextLbl.minimumScaleFactor = 0.8;

mid.addSpacer();

if (status.nextChange) {
  const timer = mid.addDate(status.nextChange);
  timer.applyTimerStyle();
  timer.font = Font.boldMonospacedSystemFont(16);
  timer.textColor = C.sub;
  timer.rightAlignText();
}

w.addSpacer(8);

// === 3. ШКАЛА + ЧІТКІ НАТИВНІ ПІДПИСИ 00:00 → 00:00 ===
const barImg = w.addImage(drawTimelineBar(todaySegs, now));
barImg.resizable = true;

w.addSpacer(4);

const labelsRow = w.addStack();
labelsRow.layoutHorizontally();
const marks = ["00:00", "06:00", "12:00", "18:00", "00:00"];
for (let i = 0; i < marks.length; i++) {
  const t = labelsRow.addText(marks[i]);
  t.font = Font.mediumMonospacedSystemFont(9.5);
  t.textColor = C.muted;
  if (i < marks.length - 1) labelsRow.addSpacer();
}

w.addSpacer(9);

// === 4. НИЗ: інтервали зліва, оновлення справа ===
const bottom = w.addStack();
bottom.layoutHorizontally();
bottom.centerAlignContent();

let summary;
if (todaySegs.length === 0) {
  summary = "Зі світлом: 24 год";
} else if (todaySegs.length <= 2) {
  const slotsStr = todaySegs.map(s => `${fmtHM(s.start)}–${fmtHM(s.end)}`).join(", ");
  summary = `Без світла: ${slotsStr}`;
} else {
  summary = `Є ${formatHours(onMs)} год • Немає ${formatHours(offMs)} год`;
}

const sumTxt = bottom.addText(summary);
sumTxt.font = Font.systemFont(10.5);
sumTxt.textColor = C.muted;
sumTxt.lineLimit = 1;
sumTxt.minimumScaleFactor = 0.75;

bottom.addSpacer();

const updTxt = bottom.addText(`Оновл. ${fmtUpdated(data.updated_at)}`);
updTxt.font = Font.regularMonospacedSystemFont(9.5);
updTxt.textColor = C.dim;
updTxt.lineLimit = 1;

if (config.runsInWidget) {
  Script.setWidget(w);
} else {
  await w.presentMedium();
}
Script.complete();
