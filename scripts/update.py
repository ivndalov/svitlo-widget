import json
import os
import urllib.request
from datetime import datetime, timezone, timedelta

SOURCE_URL = "https://raw.githubusercontent.com/mrkaktuz/outages-data/data/dtek-kem.json"
GROUP_KEY = "GPV13.1"
OUT_PATH = "data/schedule.json"
KYIV_TZ = timezone(timedelta(hours=2))  # взимку UTC+2

# Статуси ДТЕК: "no" / "first" / "second" означають відсутність світла
def parse_day_slots(day_data: dict, date_ts: int) -> list[dict]:
    base_date = datetime.fromtimestamp(date_ts, tz=KYIV_TZ).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    intervals = []
    current_start = None

    for hour in range(1, 25):
        state = str(day_data.get(str(hour), "yes"))
        # перша половина години (00–30) і друга (30–60)
        h_idx = hour - 1
        half_states = [
            state in ("no", "first", "mfirst"),
            state in ("no", "second", "msecond"),
        ]
        for half_idx, is_off in enumerate(half_states):
            t = base_date + timedelta(hours=h_idx, minutes=30 * half_idx)
            if is_off and current_start is None:
                current_start = t
            elif not is_off and current_start is not None:
                intervals.append({
                    "start": current_start.isoformat(),
                    "end": t.isoformat(),
                })
                current_start = None

    if current_start is not None:
        intervals.append({
            "start": current_start.isoformat(),
            "end": (base_date + timedelta(hours=24)).isoformat(),
        })
    return intervals


def main():
    req = urllib.request.Request(SOURCE_URL, headers={"User-Agent": "svitlo-widget/1.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        raw = json.loads(resp.read().decode("utf-8"))

    fact_data = raw.get("fact", {}).get("data", {})
    outages = []
    for ts_str, groups in sorted(fact_data.items(), key=lambda x: int(x[0])):
        group_day = groups.get(GROUP_KEY)
        if isinstance(group_day, dict):
            outages.extend(parse_day_slots(group_day, int(ts_str)))

    result = {
        "group": "13.1",
        "address": "вул. Юрія Глушка, 10",
        "updated_at": raw.get("fact", {}).get("update") or datetime.now(KYIV_TZ).isoformat(),
        "outages": outages,
    }

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()
