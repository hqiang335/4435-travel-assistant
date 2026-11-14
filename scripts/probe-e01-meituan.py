"""Bounded, read-only E01 probe; no third-party CLI installation or credential output.

Default: local preflight only. --live performs exactly two queries (may consume quota).
--inspect additionally prints redacted response text for manual inspection; never saves it.
Request contract: official-site-linked @meituan-travel/travel-cli 1.0.16.
"""
import argparse
import datetime
import json
import os
from pathlib import Path
import subprocess
import urllib.parse

ROOT = Path(__file__).resolve().parents[1]
ENDPOINT = "https://mcp-open-cater.meituan.com/v1/api/voyage/openapi/query"


def credentials():
    values = dict(os.environ)
    local = ROOT / ".env.local"
    if local.exists():
        for line in local.read_text().splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                key, value = line.split("=", 1)
                values.setdefault(key.strip(), value.strip().strip("\"'"))
    return values.get("MEITUAN_DEVELOPER_TOKEN") or values.get("MEITUAN_HT_TOKEN")


def redact(value, token):
    text = str(value)
    for secret in [token, urllib.parse.quote(token, safe="")]:
        text = text.replace(secret, "[REDACTED]")
    return text


def shape(value, depth=0):
    if depth >= 5:
        return type(value).__name__
    if isinstance(value, dict):
        return {key: shape(item, depth + 1) for key, item in value.items()}
    if isinstance(value, list):
        return {"type": "array", "count": len(value), "first_item_shape": shape(value[0], depth + 1) if value else None}
    return type(value).__name__


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--inspect", action="store_true")
    parser.add_argument("--followup", action="store_true", help="Two provenance queries using the published newer CLI's default channel")
    args = parser.parse_args()
    token = credentials()
    if not token or not token.strip() or "\r" in token or "\n" in token:
        print(json.dumps({"status": "not_configured", "required": "MEITUAN_DEVELOPER_TOKEN in .env.local", "requests_sent": 0}))
        return
    if not args.live:
        print(json.dumps({"status": "configured_not_called", "requests_sent": 0}))
        return
    results = []
    queries = [
        ("museum", "只查询，不预订或下单。成都四川博物院（青华路5号），请提供简介、参观须知、评分及量表、两条可核验的真实游客评论（作者、日期、原文、原文链接），以及该景点的美团具体地点页。没有的字段请明确缺失，不要编写示例评论。"),
        ("restaurant", "只查询，不预订或下单。成都蜀大侠火锅总府路全国总店（商业场街1号2层），请核对门店，提供营业信息、评分及量表、两条可核验的真实食客评论（作者、日期、原文、原文链接），以及该门店的美团或点评具体地点页。没有的字段请明确缺失，不要编写示例评论。"),
    ]
    if args.followup:
        queries = [
            ("museum", "只查询，不预订不下单。请查询成都四川博物院青华路5号。只返回可验证的数据源：美团景点ID、该景点可打开的原始详情URL、最多两条原始游客评论及各自reviewId、作者、发布日期、评分量表、可打开的评论原文URL。不要概括评论或生成评论；任何无法返回的字段写未提供。"),
            ("restaurant", "只查询，不预订不下单。请查询成都蜀大侠火锅总府路全国总店（商业场街1号2层，美团poiId 93123362；大众点评shopId 67408602，请勿混用）。只返回平台实际提供的最多两条食客评论及reviewId、作者、发布日期、评分、可打开的评论原文URL和门店网页URL。不要概括评论或编写评论，拿不到原始评论请明确未提供。"),
        ]
    for place, query in queries:
        print(json.dumps({"place": place, "status": "request_started"}), flush=True)
        data = {"city": "成都", "query": query}
        if args.followup:
            data.update({"originQuery": query, "channel": "default"})
        payload = json.dumps(data, ensure_ascii=False)
        # curl config is supplied through stdin: tokens never enter argv, files, or logs.
        config = "\n".join([
            "url = " + json.dumps(ENDPOINT),
            "header = " + json.dumps("Authorization: " + token),
            'header = "Content-Type: application/json"',
            "data = " + json.dumps(payload, ensure_ascii=False),
        ])
        run = subprocess.run(["/usr/bin/curl", "--config", "-", "-sS", "--max-time", "125", "--write-out", "\n%{http_code}"],
                             input=config, capture_output=True, text=True)
        row = {"place": place, "endpoint": ENDPOINT, "observed_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
               "curl_exit": run.returncode, "raw_content_saved": False, "public_display_permission": "not_verified"}
        body, _, status = run.stdout.rpartition("\n")
        row["http_status"] = int(status) if status.isdigit() else None
        try:
            result = json.loads(body)
            row["response_shape"] = shape(result)
            row["business_code"] = result.get("code") if isinstance(result, dict) else None
            row["response_characters"] = len(body)
            row["outcome"] = "response_requires_review_provenance_check" if row["http_status"] == 200 else "http_error"
        except ValueError:
            row["outcome"] = "transport_or_non_json_response"
        # Success or generated travel prose alone is never labelled verified UGC.
        print(json.dumps(row, ensure_ascii=False), flush=True)
        if args.inspect:
            print(redact(body, token)[:16000], flush=True)
        results.append(row)
        output = ROOT / ("docs/verification/e01/meituan-provenance-results.json" if args.followup else "docs/verification/e01/meituan-results.json")
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(redact(json.dumps({"results": results}, ensure_ascii=False, indent=2), token) + "\n")


if __name__ == "__main__":
    main()
