const URL = "https://raw.githubusercontent.com/ivndalov/svitlo-widget/main/data/schedule.json";
const CACHE_NAME = "svitlo_13_1_cache.json";

// Палітра під темний монохромний стиль екрана
const C = {
  bgTop: new Color("#161515"),
  bgBot: new Color("#111010"),
  pillBg: new Color("#262323"),
  border: new Color("#FFFFFF", 0.06),

  // Шкала: світла смуга = є світло, темна = немає
  on: new Color("#DDD4D1"),
  off: new Color("#2B2828"),
  tick: new Color("#121111", 0.55),

  // Тексти
  text: new Color("#EFE8E6"),
  sub: new Color("#C8BDBD"),
  muted: new Color("#8E8787"),
  dim: new Color("#666161"),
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

function drawTimeline(segments, now) {
  const W = 328;
  const H = 48;
  // Запас по боках, щоб крапка індикатора та підписи 00:00 не виходили за межі
  const padX = 6;
  const barY = 12;
  const barH = 14;
  const barW = W - padX * 2;

  const { start: dayStart, end: dayEnd } = getDayBounds(now);
  const totalMs = dayEnd.getTime() - dayStart.getTime();

  const ctx = new DrawContext();
  ctx.size = new Size(W, H);
  ctx.opaque = false;
  ctx.respectScreenScale = true;

  // Базова шкала (світло є — світлий монохром)
  const bgPath = new Path();
  bgPath.addRoundedRect(new Rect(padX, barY, barW, barH), 5, 5);
  ctx.setFillColor(C.on);
  ctx.addPath(bgPath);
  ctx.fillPath();

  // Сегменти відключень (темні блоки)
  ctx.setFillColor(C.off);
  for (const seg of segments) {
    const x1 = padX + ((seg.start - dayStart) / totalMs) * barW;
    const x2 = padX + ((seg.end - dayStart) / totalMs) * barW;
    const segW = Math.max(2, x2 - x1);
    const p = new Path();
    p.addRoundedRect(new Rect(x1, barY, segW, barH), 2, 2);
    ctx.addPath(p);
    ctx.fillPath();
  }

  // Тонкі розділювачі кожні 3 години
  ctx.setFillColor(C.tick);
  for (let h = 3; h < 24; h += 3) {
    const tx = padX + (h / 24) * barW;
    ctx.fillRect(new Rect(tx - 0.5, barY, 1, barH));
  }

  // Індикатор поточного часу (зафіксований усередині меж bar)
  const nowRatio = Math.min(1, Math.max(0, (now - dayStart) / totalMs));
  const rawNowX = padX + nowRatio * barW;
  const nowX = Math.min(W - padX - 4, Math.max(padX + 4, rawNowX));

  // Легка темна обводка, щоб біла мітка читалася на будь-якому фоні
  ctx.setFillColor(C.markerHalo);
  const haloLine = new Path();
  haloLine.addRoundedRect(new Rect(nowX - 2.2, barY - 4, 4.4, barH + 8), 2, 2);
  ctx.addPath(haloLine);
  ctx.fillPath();

  const haloDot = new Path();
  haloDot.addEllipse(new Rect(nowX - 4.5, barY - 7.5, 9, 9));
  ctx.addPath(haloDot);
  ctx.fillPath();

  ctx.setFillColor(C.marker);
  const line = new Path();
  line.addRoundedRect(new Rect(nowX - 1.2, barY - 3, 2.4, barH + 6), 1.2, 1.2);
  ctx.addPath(line);
  ctx.fillPath();

  const dot = new Path();
  dot.addEllipse(new Rect(nowX - 3.2, barY - 6.2, 6.4, 6.4));
  ctx.addPath(dot);
  ctx.fillPath();

  // Підписи часу 00:00 → 00:00
  const labels = [
    { t: "00:00", r: 0, align: "left" },
    { t: "06:00", r: 0.25, align: "center" },
    { t: "12:00", r: 0.5, align: "center" },
    { t: "18:00", r: 0.75, align: "center" },
    { t: "00:00", r: 1, align: "right" },
  ];

  ctx.setFont(Font.mediumMonospacedSystemFont(9.5));
  ctx.setTextColor(C.muted);

  for (const l of labels) {
    const lw = 38;
    let lx = padX + l.r * barW - lw / 2;
    if (l.align === "left") {
      lx = padX;
      ctx.setTextAlignedLeft();
    } else if (l.align === "right") {
      lx = W - padX - lw;
      ctx.setTextAlignedRight();
    } else {
      ctx.setTextAlignedCenter();
    }
    ctx.drawTextInRect(l.t, new Rect(lx, barY + barH + 8, lw, 14));
  }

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
w.setPadding(14, 16, 13, 16);

// === 1. ВЕРХНІЙ РЯДОК: статус-бейдж + черга ===
const top = w.addStack();
top.layoutHorizontally();
top.centerAlignContent();

const pill = top.addStack();
pill.layoutHorizontally();
pill.centerAlignContent();
pill.backgroundColor = C.pillBg;
pill.cornerRadius = 8;
pill.setPadding(3, 8, 3, 8);

const dotTxt = pill.addText(status.isOn ? "● " : "○ ");
dotTxt.font = Font.systemFont(9.5);
dotTxt.textColor = status.isOn ? C.text : C.muted;

const badgeTxt = pill.addText(status.badge);
badgeTxt.font = Font.boldSystemFont(10.5);
badgeTxt.textColor = status.isOn ? C.text : C.sub;

top.addSpacer();

const groupTxt = top.addText(`Черга ${data.group || "13.1"}${offline ? " • офлайн" : ""}`);
groupTxt.font = Font.mediumSystemFont(11);
groupTxt.textColor = C.muted;

w.addSpacer(9);

// === 2. ОСНОВНИЙ БЛОК: наступна подія + живий таймер ===
const mid = w.addStack();
mid.layoutHorizontally();
mid.centerAlignContent();

const nextLbl = mid.addText(status.nextText);
nextLbl.font = Font.semiboldSystemFont(16);
nextLbl.textColor = C.text;
nextLbl.lineLimit = 1;
nextLbl.minimumScaleFactor = 0.8;

mid.addSpacer(8);

if (status.nextChange) {
  const timer = mid.addDate(status.nextChange);
  timer.applyTimerStyle();
  timer.font = Font.boldMonospacedSystemFont(15.5);
  timer.textColor = C.sub;
  timer.rightAlignText();
}

w.addSpacer(7);

// === 3. ШКАЛА 00:00 → 00:00 ===
const timelineImg = w.addImage(drawTimeline(todaySegs, now));
timelineImg.resizable = true;

w.addSpacer(5);

// === 4. НИЗ: інтервали або години + час оновлення ===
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

bottom.addSpacer(8);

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
