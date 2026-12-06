"""
Rebuild data/questions.json and data/pyq.json from the question-bank spreadsheet.

Use this when you edit questions in bulk: edit the Sheet (or the .xlsx), download it
as .xlsx, then run from the repo root:

    pip install openpyxl
    python tools/xlsx_to_json.py "tools/GATE DA Question Bank.xlsx"

Rules for rows you add in the spreadsheet:
  * Section and Subtopic must match an existing subtopic name exactly
    (or start a new subtopic: give it an ID like "ML11-001" so the code ML11 is new).
  * Type is MCQ, MSQ or NAT. Marks is 1 or 2.
  * Answer: MCQ -> one letter (B). MSQ -> letters joined by ";" (A;C).
    NAT -> a number (12) or a range "0.62 to 0.64".
  * Leave ID blank to have one generated (next free number in that subtopic).

Questions added from the portal's teacher page live in Supabase, not in this file;
both are merged when the portal loads.
"""
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent.parent
SUB = str.maketrans("0123456789", "₀₁₂₃₄₅₆₇₈₉")
VALID_TYPES = {"MCQ", "MSQ", "NAT"}


def tidy(text):
    """Small typographic clean-up; leaves code blocks untouched."""
    if text is None:
        return ""
    text = str(text).replace("\r\n", "\n")
    if "\n    " in text:  # code inside: do not touch identifiers like x_1
        return text
    return re.sub(r"\b([A-Za-z])_(\d{1,2})\b", lambda m: m.group(1) + m.group(2).translate(SUB), text)


def norm_answer(qtype, ans):
    if isinstance(ans, float) and ans.is_integer():
        ans = int(ans)
    a = str(ans).strip()
    if qtype == "MCQ":
        a = a.upper()
        assert a in "ABCD" and len(a) == 1, f"MCQ answer must be A-D, got {a!r}"
    elif qtype == "MSQ":
        letters = sorted(set(re.findall(r"[A-Da-d]", a.upper())))
        assert letters, f"MSQ answer needs letters, got {a!r}"
        a = ";".join(letters)
    else:
        if " to " in a:
            lo, hi = [float(x) for x in a.split(" to ")]
            assert lo <= hi, f"NAT range reversed: {a}"
        else:
            float(a)
    return a


def main(path):
    wb = load_workbook(path, read_only=True, data_only=True)
    ws = wb["Question bank"]
    rows = list(ws.iter_rows(values_only=True))
    head = [str(h).strip() if h else "" for h in rows[0]]
    col = {h: i for i, h in enumerate(head)}
    need = ["ID", "Section", "Subtopic", "Type", "Marks", "Question", "Option A", "Option B",
            "Option C", "Option D", "Answer", "Solution", "Difficulty", "Concept"]
    missing = [n for n in need if n not in col]
    if missing:
        sys.exit(f"Missing columns: {missing}")

    name_to_code = {}
    for r in rows[1:]:
        if r[col["ID"]] and r[col["Subtopic"]]:
            name_to_code.setdefault((r[col["Section"]], r[col["Subtopic"]]), str(r[col["ID"]]).split("-")[0])
    used = defaultdict(int)
    for r in rows[1:]:
        if r[col["ID"]]:
            code, num = str(r[col["ID"]]).split("-")
            used[code] = max(used[code], int(num))

    out, seen, errors = [], set(), []
    for n, r in enumerate(rows[1:], start=2):
        if not r or not r[col["Question"]]:
            continue
        try:
            qid = str(r[col["ID"]] or "").strip()
            sec, subname = r[col["Section"]], r[col["Subtopic"]]
            if not qid:
                code = name_to_code.get((sec, subname))
                assert code, f"unknown subtopic {subname!r}; give the row an ID like XX12-001"
                used[code] += 1
                qid = f"{code}-{used[code]:03d}"
            assert qid not in seen, f"duplicate ID {qid}"
            seen.add(qid)
            qtype = str(r[col["Type"]]).strip().upper()
            assert qtype in VALID_TYPES, f"bad type {qtype}"
            marks = int(r[col["Marks"]])
            assert marks in (1, 2), "marks must be 1 or 2"
            opts = [tidy(r[col[f"Option {k}"]]) for k in "ABCD"]
            if qtype != "NAT":
                assert all(opts), "MCQ/MSQ need four options"
            out.append({
                "id": qid,
                "section": sec,
                "subtopic_code": qid.split("-")[0],
                "subtopic": subname,
                "concept": r[col["Concept"]] or "general",
                "type": qtype,
                "marks": marks,
                "difficulty": r[col["Difficulty"]] or ("Hard" if marks == 2 else "Medium"),
                "question": tidy(r[col["Question"]]),
                "options": opts if qtype != "NAT" else [],
                "answer": norm_answer(qtype, r[col["Answer"]]),
                "solution": tidy(r[col["Solution"]]),
            })
        except Exception as e:  # collect all problems, report together
            errors.append(f"row {n}: {e}")
    if errors:
        print("\n".join(errors[:50]))
        sys.exit(f"{len(errors)} row(s) need fixing; nothing was written.")

    (ROOT / "data" / "questions.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"questions.json: {len(out)} questions")

    if "Real GATE PYQs" in wb.sheetnames:
        p = list(wb["Real GATE PYQs"].iter_rows(values_only=True))
        ph = {h: i for i, h in enumerate(p[0])}
        code_of = {(s, t): c for (s, t), c in name_to_code.items()}
        pyq = []
        for r in p[1:]:
            if not r or not r[0]:
                continue
            pyq.append({
                "year": int(r[ph["Year"]]), "qno": int(r[ph["Q no."]]), "type": r[ph["Type"]],
                "marks": int(r[ph["Marks"]]), "section": r[ph["Section"]], "subtopic": r[ph["Subtopic"]],
                "subtopic_code": code_of.get((r[ph["Section"]], r[ph["Subtopic"]]), ""),
                "tests": r[ph["What it tests"]], "paper": r[ph["Question paper"]], "key": r[ph["Answer key"]],
            })
        (ROOT / "data" / "pyq.json").write_text(json.dumps(pyq, ensure_ascii=False, indent=0), encoding="utf-8")
        print(f"pyq.json: {len(pyq)} real GATE questions")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tools" / "GATE DA Question Bank.xlsx")
