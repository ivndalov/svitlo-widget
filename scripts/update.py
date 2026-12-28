import json
import os
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone, timedelta

SOURCE_URL = "https://raw.githubusercontent.com/mrkaktuz/outages-data/data/dtek-kem.json"
GROUP_KEY = "13.1"
OUT_PATH = "data/schedule.json"
KYIV_TZ = timezone(timedelta(hours=2))
MAX_RETRIES = 3


def fetch_json(url: str) -> dict | None:
    req = urllib.request.Request(url, headers={"User-Agent": "svitlo-widget/1.0"})
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as e:
            print(f"Attempt {attempt}/{MAX_RETRIES} failed: {e}")
            if attempt < MAX_RETRIES:
                time.sleep(5 * attempt)
    return None


def main():
    data = fetch_json(SOURCE_URL)
    if data is None:
        print("Source temporarily unavailable; keeping previous schedule.json")
        return

    schedule = data.get("schedules", {}).get(GROUP_KEY, {})
    intervals = schedule.get("intervals", [])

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
        "updated_at": updated_at,
        "outages": outages,
    }

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)

    print(f"Found {len(outages)} outage intervals for group {GROUP_KEY}")


if __name__ == "__main__":
    main()
