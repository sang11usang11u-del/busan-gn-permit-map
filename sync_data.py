#!/usr/bin/env python3
"""부산·경남 신규 업장 지도 데이터 → 카카오 지도 웹페이지 동기화

매일 06:05 인허가·프랜차이즈 업데이트가 끝난 뒤 아래 한 줄만 실행하면 됩니다.

    python3 work/kakao-permit-map/sync_data.py

- 원본: work/busan-gn-permit-map/data.js  (window.MAP_DATA={...};)
- 대상: work/kakao-permit-map/data.js    (같은 형식으로 복사)
- index.html 의 data.js?v=... 캐시 버전을 기준일(base)에 맞춰 함께 갱신

옵션:
    --check      복사하지 않고 최신 여부만 확인 (최신 0 / 오래됨 1)
    --src PATH   원본 data.js 경로 직접 지정
    --quiet      성공 메시지 최소화
    --no-index   index.html 캐시 버전은 건드리지 않음
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT_SRC = HERE.parent / "busan-gn-permit-map" / "data.js"
DST = HERE / "data.js"
INDEX = HERE / "index.html"

DATA_RE = re.compile(r"window\.MAP_DATA\s*=\s*(\{.*\})\s*;?\s*$", re.S)
QUERY_RE = re.compile(r"data\.js\?v=[A-Za-z0-9_.-]*")


def parse_data_js(text: str) -> dict:
    """`window.MAP_DATA={...};` 형태의 텍스트에서 JSON 객체를 꺼낸다."""
    m = DATA_RE.match(text.strip())
    if not m:
        raise ValueError("data.js 에서 window.MAP_DATA={...}; 형식을 찾지 못했습니다.")
    obj = json.loads(m.group(1))
    if not isinstance(obj, dict):
        raise ValueError("MAP_DATA 가 객체가 아닙니다.")
    if "permits" not in obj or "fran" not in obj:
        raise ValueError("MAP_DATA 에 permits / fran 키가 없습니다.")
    return obj


def build_data_js(obj: dict) -> str:
    body = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    return "window.MAP_DATA=" + body + ";\n"


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:12]


def cache_version(obj: dict) -> str:
    base = str(obj.get("base") or "").strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", base):
        return base.replace("-", "")
    return datetime.date.today().strftime("%Y%m%d")


def update_index_version(version: str) -> tuple[bool, str]:
    """index.html 의 data.js?v=... 값을 기준일 버전으로 바꾼다."""
    if not INDEX.exists():
        return False, "index.html 없음"
    html = INDEX.read_text(encoding="utf-8")
    new_html, n = QUERY_RE.subn(f"data.js?v={version}", html, count=1)
    if n == 0:
        return False, "index.html 에 data.js?v=... 태그가 없음"
    if new_html != html:
        INDEX.write_text(new_html, encoding="utf-8")
        return True, f"data.js?v={version} 로 갱신"
    return True, f"data.js?v={version} (이미 최신)"


def main() -> int:
    ap = argparse.ArgumentParser(description="인허가 지도 데이터를 카카오 지도 웹페이지로 동기화")
    ap.add_argument("--src", default=str(DEFAULT_SRC), help="원본 data.js 경로")
    ap.add_argument("--dst", default=str(DST), help="대상 data.js 경로")
    ap.add_argument("--check", action="store_true", help="복사하지 않고 최신 여부만 확인")
    ap.add_argument("--quiet", action="store_true", help="성공 메시지 최소화")
    ap.add_argument("--no-index", action="store_true", help="index.html 캐시 버전은 건드리지 않음")
    args = ap.parse_args()

    src = Path(args.src).resolve()
    dst = Path(args.dst).resolve()

    if not src.exists():
        print(f"[오류] 원본이 없습니다: {src}", file=sys.stderr)
        return 2
    try:
        obj = parse_data_js(src.read_text(encoding="utf-8"))
    except Exception as e:  # noqa: BLE001
        print(f"[오류] 원본 data.js 해석 실패: {e}", file=sys.stderr)
        return 2

    built = build_data_js(obj)
    permits = obj.get("permits") or []
    fran = obj.get("fran") or []
    base = obj.get("base") or "(없음)"
    version = cache_version(obj)

    current = dst.read_text(encoding="utf-8") if dst.exists() else ""
    up_to_date = current == built

    if args.check:
        state = "최신" if up_to_date else "오래됨(동기화 필요)"
        print(f"[check] {state} · permits={len(permits)} fran={len(fran)} base={base}")
        print(f"        원본 {sha(src.read_text(encoding='utf-8'))} / 대상 {sha(current) if current else '(없음)'}")
        return 0 if up_to_date else 1

    if not up_to_date:
        dst.write_text(built, encoding="utf-8")

    idx_ok, idx_msg = (True, "건너뜀(--no-index)")
    if not args.no_index:
        idx_ok, idx_msg = update_index_version(version)

    if not args.quiet:
        print(f"[동기화 {'완료' if not up_to_date else '최신'}] permits={len(permits)} fran={len(fran)} base={base}")
        print(f"  원본: {src}")
        print(f"  대상: {dst} (sha256 {sha(built)})")
        print(f"  index.html: {idx_msg}")
        if not idx_ok:
            print(f"  [주의] {idx_msg}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
