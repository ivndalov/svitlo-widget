const URL = "https://raw.githubusercontent.com/ivndalov/svitlo-widget/main/data/schedule.json";
const CACHE_NAME = "svitlo_13_1_cache.json";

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

function getStatus(outages, now) {
  const sorted = outages
    .map(o => ({ start: new Date(o.start), end: new Date(o.end) }))
    .sort((a, b) => a.start - b.start);

  for (const slot of sorted) {
    if (now >= slot.start && now < slot.end) {
      return { isOn: false, nextChange: slot.end, label: "ВІДКЛЮЧЕННЯ", nextLabel: "Увімкнення о" };
    }
    if (slot.start > now) {
      return { isOn: true, nextChange: slot.start, label: "СВІТЛО Є", nextLabel: "Вимкнення о" };
    }
  }
  return { isOn: true, nextChange: null, label: "СВІТЛО Є", nextLabel: "Планових відключень немає" };
}

function fmtTime(date) {
  return date.toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });
}

const { data, offline } = await loadData();
const now = new Date();
const status = getStatus(data.outages || [], now);

const w = new ListWidget();
w.backgroundColor = new Color("#111317");
w.setPadding(14, 16, 14, 16);

const header = w.addStack();
header.layoutHorizontally();
const title = header.addText(`Черга ${data.group || "13.1"}`);
title.font = Font.mediumSystemFont(12);
title.textColor = new Color("#9CA3AF");
header.addSpacer();
if (offline) {
  const off = header.addText("офлайн");
  off.font = Font.systemFont(11);
  off.textColor = new Color("#F59E0B");
}

w.addSpacer(8);

const stateText = w.addText(status.label);
stateText.font = Font.boldSystemFont(20);
stateText.textColor = status.isOn ? new Color("#22C55E") : new Color("#EF4444");

w.addSpacer(6);

if (status.nextChange) {
  const row = w.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();

  const nextInfo = row.addText(`${status.nextLabel} ${fmtTime(status.nextChange)}  •  `);
  nextInfo.font = Font.systemFont(13);
  nextInfo.textColor = new Color("#E5E7EB");

  const timer = row.addDate(status.nextChange);
  timer.applyTimerStyle();
  timer.font = Font.semiboldMonospacedSystemFont(13);
  timer.textColor = status.isOn ? new Color("#FBBF24") : new Color("#60A5FA");
} else {
  const info = w.addText(status.nextLabel);
  info.font = Font.systemFont(13);
  info.textColor = new Color("#E5E7EB");
}

w.addSpacer();

const footer = w.addText(`Оновлено: ${data.updated_at}`);
footer.font = Font.systemFont(10);
footer.textColor = new Color("#6B7280");

if (config.runsInWidget) {
  Script.setWidget(w);
} else {
  await w.presentMedium();
}
Script.complete();
