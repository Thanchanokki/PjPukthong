#!/usr/bin/env python3
"""
ประเมินผลระบบอ่านใบเสร็จ 3 ชั้น
  S1 = OCR (CER)              -> ใช้วิเคราะห์ต้นเหตุ ไม่รวมในคะแนน
  S2 = แยกฟิลด์ (Exact Match + F1 รายการสินค้า, ถ่วงน้ำหนักฟิลด์)
  S3 = จัดหมวด (ถ่วงด้วยราคา, คิดเฉพาะรายการที่ S2 จับคู่ได้)
  Score = W_S2 * S2 + W_S3 * S3

วิธีใช้:
  python3 evaluate.py sample_data.json
  python3 evaluate.py results.json --csv per_receipt.csv
  python3 evaluate.py results.json --s3-mode all      # นับรายการที่อ่านตกเป็นจัดหมวดผิดด้วย

รูปแบบไฟล์ input ดู sample_data.json
"""
import argparse
import csv
import difflib
import json
import math
import re
import statistics
import sys
import unicodedata
from typing import Dict, List, Optional, Tuple

# ---------------------------------------------------------------- ค่าตั้งต้น
W_S2 = 0.625
W_S3 = 0.375

# น้ำหนักฟิลด์ใน S2 (แก้ให้ตรงกับที่ใช้จริง)
FIELD_WEIGHTS = {
    "total": 1.0,
    "date": 1.0,
    "store_name": 1.0,
    "store_type": 1.0,
    "vat": 1.0,
    "bill_discount": 1.0,
    "items": 1.0,  # คะแนน = F1 ของรายการสินค้า
}
NUMERIC_FIELDS = {"total", "vat", "bill_discount"}
MONEY_TOL = 0.01           # ต่างกันไม่เกิน 1 สตางค์ถือว่าตรง
NAME_SIM_THRESHOLD = 0.8   # ความคล้ายชื่อสินค้าขั้นต่ำที่ถือว่าเป็นรายการเดียวกัน

SENSITIVITY_WEIGHTS = [(0.625, 0.375), (0.5, 0.5), (0.75, 0.25)]

# t critical สองหาง 95% (df -> t); df > 120 ใช้ 1.96
T_TABLE = {
    1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365,
    8: 2.306, 9: 2.262, 10: 2.228, 11: 2.201, 12: 2.179, 13: 2.160, 14: 2.145,
    15: 2.131, 16: 2.120, 17: 2.110, 18: 2.101, 19: 2.093, 20: 2.086,
    21: 2.080, 22: 2.074, 23: 2.069, 24: 2.064, 25: 2.060, 26: 2.056,
    27: 2.052, 28: 2.048, 29: 2.045, 30: 2.042, 40: 2.021, 50: 2.009,
    60: 2.000, 80: 1.990, 100: 1.984, 120: 1.980,
}


# ---------------------------------------------------------------- normalize
def norm_text(s) -> str:
    if s is None:
        return ""
    s = unicodedata.normalize("NFC", str(s)).lower()
    return re.sub(r"\s+", " ", s).strip()


def norm_number(v) -> Optional[float]:
    if v is None or v == "":
        return None
    try:
        return float(str(v).replace(",", ""))
    except ValueError:
        return None


def field_match(field: str, gt, pred) -> int:
    # ส่วนลดท้ายบิลที่เว้นว่าง = ไม่มีส่วนลด ถือเป็น 0 ทั้งฝั่งเฉลยและฝั่งระบบ
    if field == "bill_discount":
        gt = 0 if norm_number(gt) is None else gt
        pred = 0 if norm_number(pred) is None else pred
    if field in NUMERIC_FIELDS:
        g, p = norm_number(gt), norm_number(pred)
        if g is None or p is None:
            return int(g is None and p is None)
        return int(abs(g - p) <= MONEY_TOL)
    return int(norm_text(gt) == norm_text(pred))


# ---------------------------------------------------------------- items
def match_items(gt_items: List[dict], pred_items: List[dict]) -> List[Tuple[int, int]]:
    """จับคู่รายการแบบ greedy: ราคาต้องตรง และชื่อคล้ายกัน >= threshold
    หรือชื่อหนึ่งเป็นส่วนหนึ่งของอีกชื่อ (เช่น "เจเล่บิวตี้" กับ "เจเล่บิวตี้ 0% น้ำตา")"""
    candidates = []
    for i, g in enumerate(gt_items):
        for j, p in enumerate(pred_items):
            gp, pp = norm_number(g.get("price")), norm_number(p.get("price"))
            if gp is None or pp is None or abs(gp - pp) > MONEY_TOL:
                continue
            gn, pn = norm_text(g.get("name")), norm_text(p.get("name"))
            sim = difflib.SequenceMatcher(None, gn, pn).ratio()
            if gn and pn and (gn in pn or pn in gn):
                sim = max(sim, 1.0)
            if sim >= NAME_SIM_THRESHOLD:
                candidates.append((sim, i, j))
    candidates.sort(reverse=True)
    used_g, used_p, pairs = set(), set(), []
    for _, i, j in candidates:
        if i not in used_g and j not in used_p:
            used_g.add(i)
            used_p.add(j)
            pairs.append((i, j))
    return pairs


def items_f1(n_gt: int, n_pred: int, n_match: int) -> float:
    if n_gt == 0 and n_pred == 0:
        return 1.0
    if n_match == 0:
        return 0.0
    precision = n_match / n_pred
    recall = n_match / n_gt
    return 2 * precision * recall / (precision + recall)


# ---------------------------------------------------------------- S1 (CER)
def levenshtein(a: str, b: str) -> int:
    if len(a) < len(b):
        a, b = b, a
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def cer(gt_text: str, pred_text: str) -> float:
    g = norm_text(gt_text)
    if not g:
        return 0.0 if not norm_text(pred_text) else 1.0
    return levenshtein(g, norm_text(pred_text)) / len(g)


# ---------------------------------------------------------------- ต่อใบ
def evaluate_receipt(rec: dict, s3_mode: str) -> dict:
    gt, pred = rec["gt"], rec["pred"]
    gt_items, pred_items = gt.get("items", []), pred.get("items", [])

    # S2
    field_scores = {}
    for f in FIELD_WEIGHTS:
        if f == "items":
            continue
        field_scores[f] = field_match(f, gt.get(f), pred.get(f))
    pairs = match_items(gt_items, pred_items)
    field_scores["items"] = items_f1(len(gt_items), len(pred_items), len(pairs))
    total_w = sum(FIELD_WEIGHTS.values())
    s2 = sum(FIELD_WEIGHTS[f] * field_scores[f] for f in FIELD_WEIGHTS) / total_w

    # S3 (ถ่วงด้วยราคา)
    correct_price = 0.0
    if s3_mode == "matched":
        denom = sum(norm_number(gt_items[i]["price"]) or 0 for i, _ in pairs)
    else:  # all: ฐานคือราคาของรายการจริงทั้งหมด
        denom = sum(norm_number(g["price"]) or 0 for g in gt_items)
    for i, j in pairs:
        if norm_text(gt_items[i].get("category")) == norm_text(pred_items[j].get("category")):
            correct_price += norm_number(gt_items[i]["price"]) or 0
    s3 = correct_price / denom if denom > 0 else None

    # Score: ถ้า S3 หาไม่ได้ (ไม่มีรายการที่จับคู่ได้) ใช้ S2 อย่างเดียว
    def combine(w2, w3):
        return s2 if s3 is None else w2 * s2 + w3 * s3

    s1 = None
    if "ocr_gt_text" in rec and "ocr_pred_text" in rec:
        s1 = 1 - min(cer(rec["ocr_gt_text"], rec["ocr_pred_text"]), 1.0)

    harmonic = None
    if s3 is not None:
        harmonic = 0.0 if s2 + s3 == 0 else 2 * s2 * s3 / (s2 + s3)

    return {
        "id": rec.get("id", "?"),
        "S1": s1,
        "S2": s2,
        "S3": s3,
        "score": combine(W_S2, W_S3),
        "harmonic": harmonic,
        "sensitivity": {w: combine(*w) for w in SENSITIVITY_WEIGHTS},
        # เทียบ float ด้วย == 1.0 พลาดได้จากการปัดเศษ จึงใช้ >= 0.9999
        "exact": int(s2 >= 0.9999 and (s3 is None or s3 >= 0.9999)),
        "fields": field_scores,
        "n_gt_items": len(gt_items),
        "n_pred_items": len(pred_items),
        "n_matched": len(pairs),
    }


# ---------------------------------------------------------------- สรุป
def t_crit(df: int) -> float:
    if df > 120:
        return 1.96
    keys = sorted(T_TABLE)
    for k in keys:
        if k >= df:
            return T_TABLE[k]  # ใช้ df ที่ใหญ่ถัดไป (ค่า t เล็กลงเล็กน้อย)
    return 1.96


def summarize(values: List[float]) -> dict:
    vals = [v for v in values if v is not None]
    n = len(vals)
    if n == 0:
        return {"n": 0}
    mean = statistics.mean(vals)
    if n < 2:
        return {"n": n, "mean": mean, "sd": None, "ci": None}
    sd = statistics.stdev(vals)
    half = t_crit(n - 1) * sd / math.sqrt(n)
    return {"n": n, "mean": mean, "sd": sd, "ci": (mean - half, mean + half)}


def pct(x) -> str:
    return "-" if x is None else f"{x * 100:.1f}"


def fmt_summary(name: str, s: dict) -> str:
    if s["n"] == 0:
        return f"  {name:<10} (ไม่มีข้อมูล)"
    line = f"  {name:<10} mean {pct(s['mean']):>6}"
    if s["sd"] is None:
        return line + "   (n = 1 หา SD/CI ไม่ได้)"
    lo, hi = s["ci"]
    return line + f"   SD {pct(s['sd']):>5}   95% CI [{pct(lo)}, {pct(hi)}]   n={s['n']}"


def main():
    ap = argparse.ArgumentParser(description="ประเมินคะแนนใบเสร็จ S1/S2/S3")
    ap.add_argument("input", help="ไฟล์ JSON (list ของใบเสร็จ)")
    ap.add_argument("--csv", help="บันทึกผลรายใบเป็น CSV")
    ap.add_argument("--s3-mode", choices=["matched", "all"], default="matched",
                    help="matched = คิด S3 เฉพาะรายการที่จับคู่ได้ (ไม่หักซ้ำกับ S2); "
                         "all = ฐานคือรายการจริงทั้งหมด")
    args = ap.parse_args()

    with open(args.input, encoding="utf-8") as f:
        data = json.load(f)

    results = [evaluate_receipt(r, args.s3_mode) for r in data]

    print(f"น้ำหนัก Score = {W_S2}·S2 + {W_S3}·S3   (S3 mode: {args.s3_mode})\n")
    print("ผลรายใบ")
    print(f"  {'id':<20} {'S1':>6} {'S2':>6} {'S3':>6} {'Score':>6} {'H':>6}  exact  items(gt/pred/match)")
    for r in results:
        print(f"  {r['id']:<20} {pct(r['S1']):>6} {pct(r['S2']):>6} {pct(r['S3']):>6} "
              f"{pct(r['score']):>6} {pct(r['harmonic']):>6}  {'✓' if r['exact'] else '✗':^5}  "
              f"{r['n_gt_items']}/{r['n_pred_items']}/{r['n_matched']}")
        wrong = [f for f, v in r["fields"].items() if v < 1]
        if wrong:
            print(f"  {'':<20} ฟิลด์ที่ผิด: {', '.join(wrong)}")
        if r["S3"] is None:
            print(f"  {'':<20} ⚠ ไม่มีรายการที่จับคู่ได้ Score ใช้ S2 อย่างเดียว")

    print("\nสรุปทั้งชุด")
    for key, name in [("S1", "S1 (OCR)"), ("S2", "S2"), ("S3", "S3"),
                      ("score", "Score"), ("harmonic", "Harmonic")]:
        print(fmt_summary(name, summarize([r[key] for r in results])))
    n_exact = sum(r["exact"] for r in results)
    print(f"  Exact Match: {n_exact}/{len(results)} ใบ ({n_exact / len(results) * 100:.1f}%)")

    print("\nความแม่นยำรายฟิลด์ (ค่าเฉลี่ย)")
    for f in FIELD_WEIGHTS:
        print(f"  {f:<14} {pct(statistics.mean(r['fields'][f] for r in results)):>6}")

    print("\nSensitivity Analysis (Score เฉลี่ย)")
    base = statistics.mean(r["score"] for r in results)
    for w in SENSITIVITY_WEIGHTS:
        m = statistics.mean(r["sensitivity"][w] for r in results)
        print(f"  {w[0]:.3f} : {w[1]:.3f}   {pct(m):>6}   (ต่างจากหลัก {(m - base) * 100:+.1f})")

    if args.csv:
        with open(args.csv, "w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f)
            w.writerow(["id", "S1", "S2", "S3", "score", "harmonic", "exact",
                        *FIELD_WEIGHTS.keys(), "n_gt_items", "n_pred_items", "n_matched"])
            for r in results:
                w.writerow([r["id"], r["S1"], r["S2"], r["S3"], r["score"], r["harmonic"],
                            r["exact"], *[r["fields"][k] for k in FIELD_WEIGHTS],
                            r["n_gt_items"], r["n_pred_items"], r["n_matched"]])
        print(f"\nบันทึก CSV: {args.csv}")


if __name__ == "__main__":
    sys.exit(main())
