import json
import os
import urllib.request
from datetime import datetime, timezone, timedelta

SOURCE_URL = "https://raw.githubusercontent.com/mrkaktuz/outages-data/data/dtek-kem.json"
GROUP_KEY = "13.1"
OUT_PATH = "data/schedule.json"
KYIV_TZ = timezone(timedelta(hours=2))


def main():
    req = urllib.request.Request(SOURCE_URL, headers={"User-Agent": "svitlo-widget/1.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    schedule = data.get("schedules", {}).get(GROUP_KEY, {})
    intervals = schedule.get("intervals", [])

    # Залишаємо підтверджені відключення ("off")
    outages = [
        {"start": item["start"], "end": item["end"]}
        for item in intervals
        if item.get("kind") == "off" and item.get("start") and item.get("end")
    ]
    outages.sort(key=lambda x: x["start"])

    updated_at = (
        data.get("status", {}).get("sourceUpdatedAt")
        or data.get("updatedAt")
        or datetime.now(KYIV_TZ).isoformat()
    )

    result = {
        "group": GROUP_KEY,
        "address": "вул. Юрія Глушка, 10",
        "updated_at": updated_at,
        "outages": outages,
    }

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)

    print(f"Found {len(outages)} outage intervals for group {GROUP_KEY}")


if __name__ == "__main__":
    main()
