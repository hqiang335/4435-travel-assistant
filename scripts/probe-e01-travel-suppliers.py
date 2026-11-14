"""Read-only E01 supplier probes, isolated from the product runtime.

Default is configuration preflight. --live sends the selected bounded queries.
FlyAI requires an integrity-checked official @fly-ai/flyai-cli@1.0.16 bundle
provided with --flyai-cli; no bundled signing material is extracted or transplanted.
"""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import time
import urllib.parse

ROOT = Path(__file__).resolve().parents[1]
FULL_DAY = "只查询并给候选方案，不预订不下单。2026年11月21日在成都，09:00从天府广场出发，18:00前结束，必须去四川博物院，另外安排人民公园、杜甫草堂，午饭普通餐厅，人均参考预算200元。请给地点顺序、时间安排、每个地点可打开的来源链接，说明交通时间和价格是参考还是实查；没有的数据明确未知。"
HALF_DAY = "只查询并给候选方案，不预订不下单。2026年11月21日在成都，14:00从天府广场出发，18:00前结束，必须去四川博物院，只再选一个附近地点，不去杜甫草堂，人均参考预算100元。请给地点顺序、时间安排、每个地点可打开的来源链接，说明交通时间和价格是参考还是实查；没有的数据明确未知。"
CASES = {
    "poi": ["search-poi", "--city-name", "成都", "--keyword", "四川博物院"],
    "food": ["keyword-search", "--query", "成都蜀大侠火锅总府路全国总店，商业场街1号2层，查具体门店资料和入口"],
    "full_day": ["ai-search", "--query", FULL_DAY],
    "half_day": ["ai-search", "--query", HALF_DAY],
    "hotel": ["search-hotel", "--dest-name", "成都", "--poi-name", "天府广场", "--check-in-date", "2026-11-21", "--check-out-date", "2026-11-22", "--max-price", "500"],
    "train": ["search-train", "--origin", "成都", "--destination", "乐山", "--dep-date", "2026-11-21", "--seat-class-name", "二等座", "--sort-type", "3"],
    "empty": ["search-poi", "--city-name", "成都", "--keyword", "核验专用不存在景点六九三一四七"],
}


def environment():
    values = dict(os.environ)
    for line in (ROOT / ".env.local").read_text().splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            key, value = line.split("=", 1)
            values.setdefault(key.strip(), value.strip().strip("\"'"))
    return values


def scrub(text, values):
    for value in values.values():
        if isinstance(value, str) and len(value) >= 12:
            text = text.replace(value, "[REDACTED]").replace(urllib.parse.quote(value, safe=""), "[REDACTED]")
    return text


def shape(value, depth=0):
    if depth > 6:
        return type(value).__name__
    if isinstance(value, dict):
        return {key: shape(item, depth + 1) for key, item in value.items()}
    if isinstance(value, list):
        return {"type": "array", "count": len(value), "first_item_shape": shape(value[0], depth + 1) if value else None}
    return type(value).__name__


def items(value):
    if isinstance(value, dict):
        if isinstance(value.get("itemList"), list):
            return value["itemList"]
        for child in value.values():
            found = items(child)
            if found is not None:
                return found
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--provider", choices=["flyai", "meituan"], required=True)
    parser.add_argument("--cases", default=None)
    parser.add_argument("--flyai-cli")
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--inspect", action="store_true")
    args = parser.parse_args()
    env = environment()
    key_name = "FLYAI_API_KEY" if args.provider == "flyai" else "MEITUAN_DEVELOPER_TOKEN"
    if not env.get(key_name):
        print(json.dumps({"provider": args.provider, "state": "not_configured", "requests_sent": 0}))
        return
    if not args.live:
        print(json.dumps({"provider": args.provider, "state": "configured_not_called", "requests_sent": 0}))
        return
    if args.provider == "flyai" and (not args.flyai_cli or not Path(args.flyai_cli).is_file()):
        raise SystemExit("Supply the previously integrity-checked official CLI bundle with --flyai-cli")
    if args.provider == "flyai" and hashlib.sha1(Path(args.flyai_cli).read_bytes()).hexdigest() != "65fdf6c4e1121d84ebbe8598d7eb8064081f8a57":
        raise SystemExit("CLI bundle bytes differ from the exact 1.0.16 file used for this audit; inspect the package before running")
    selected = args.cases.split(",") if args.cases else (list(CASES) if args.provider == "flyai" else ["full_day", "half_day"])
    if any(case not in CASES for case in selected) or (args.provider == "meituan" and any(case not in ["full_day", "half_day"] for case in selected)):
        raise SystemExit("Unknown or unsupported case")
    output = ROOT / "docs/verification/e01" / (args.provider + "-comparison-results.json")
    results = [row for row in json.loads(output.read_text()).get("results", []) if row["case"] not in selected] if output.exists() else []
    for case in selected:
        row = {"provider": args.provider, "case": case, "observed_at": datetime.datetime.now(datetime.timezone.utc).isoformat(), "raw_response_saved": False}
        print(json.dumps({"provider": args.provider, "case": case, "state": "started"}), flush=True)
        start = time.monotonic()
        try:
            if args.provider == "flyai":
                child_env = {key: os.environ[key] for key in ["PATH", "LANG", "TMPDIR"] if key in os.environ}
                child_env.update({"TZ": "Asia/Shanghai", "FLYAI_API_KEY": env[key_name]})
                run = subprocess.run(["/usr/local/bin/node", args.flyai_cli, *CASES[case]], env=child_env, cwd=str(Path(args.flyai_cli).parent), capture_output=True, text=True, timeout=130)
                body = run.stdout
            else:
                query = FULL_DAY if case == "full_day" else HALF_DAY
                payload = json.dumps({"city": "成都", "query": query, "originQuery": query, "channel": "default"}, ensure_ascii=False)
                config = "\n".join(["url = " + json.dumps("https://mcp-open-cater.meituan.com/v1/api/voyage/openapi/query"), "header = " + json.dumps("Authorization: " + env[key_name]), 'header = "Content-Type: application/json"', "data = " + json.dumps(payload, ensure_ascii=False)])
                run = subprocess.run(["/usr/bin/curl", "--config", "-", "-sS", "--max-time", "125", "-w", "\n%{http_code}"], input=config, capture_output=True, text=True)
                body, _, status = run.stdout.rpartition("\n")
                row["http_status"] = int(status) if status.isdigit() else None
            row.update({"seconds": round(time.monotonic() - start, 3), "process_exit": run.returncode})
            try:
                response = json.loads(body)
                row["response_shape"] = shape(response)
                if isinstance(response, dict):
                    row["business_status"] = response.get("status", response.get("code"))
                    row["message"] = response.get("message", response.get("msg"))
                    row["data_type"] = type(response.get("data")).__name__
                    row["system_message_present"] = bool(response.get("systemMessage"))
                found = items(response)
                if found is not None:
                    row["item_count"] = len(found)
                    samples = [item.get("info", item) for item in found[:3] if isinstance(item, dict)]
                    row["sample_identity_fields"] = [{key: item[key] for key in ["id", "name", "title", "pk", "shId", "freePoiStatus", "price", "score"] if key in item} for item in samples if isinstance(item, dict)]
                row["outcome"] = "response_received_requires_semantic_check"
                row["response_characters"] = len(body)
                urls = re.findall(r'https?://[^\s<>"\\]+', body)
                row["url_hosts"] = sorted({urllib.parse.urlsplit(url).hostname for url in urls if urllib.parse.urlsplit(url).hostname})
            except (ValueError, TypeError):
                row["outcome"] = "non_json_or_empty_response"
            row["diagnostic_excerpt"] = scrub(run.stderr, env)[:700]
            if args.inspect:
                print(scrub(body, env)[:24000], flush=True)
        except subprocess.TimeoutExpired:
            row.update({"seconds": round(time.monotonic() - start, 3), "outcome": "timeout"})
        print(scrub(json.dumps(row, ensure_ascii=False), env), flush=True)
        results.append(row)
        output.write_text(scrub(json.dumps({"scope": "E01 read-only observed supplier results, not product integration", "results": results}, ensure_ascii=False, indent=2), env) + "\n")


if __name__ == "__main__":
    main()
