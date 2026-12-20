"""Reduce a saved Terminal-Bench 4.1 board to a candidate for human review.

Run on public exports only. Write the output to a temporary file. A change to
the board, trial table, or chart contract requires a new review, never a join
by leaderboard position. See README for the export format.
"""
import argparse
from collections import Counter
from hashlib import sha256
import json
from math import comb
from pathlib import Path
import re


def require(ok, label):
    if not ok:
        raise ValueError(label)


def load(path):
    return json.loads(path.read_text())


def digest(items):
    return sha256("\n".join(sorted(items)).encode()).hexdigest()


def tasks(grid):
    names = {round(float(y) - 2.5): href.split("/")[-1]
             for _, _, y, href in grid["rows"] if href and "/tasks/" in href}
    require(len(names) == len(set(names.values())) == 66, "task set")
    marks = {i: (names[int(y)], color) for _, y, i, color in grid["marks"]}
    require(len(marks) == len(grid["marks"]), "duplicate trial marks")
    return sorted(names.values()), marks


def counts(rows, names, marks, model, metrics):
    ids = {r["id"] for r in rows}
    require(len(rows) == len(ids) == metrics["n_trials"] == 330, model + " trial IDs")
    require(all(re.fullmatch("[a-f0-9-]{36}", i) for i in ids), model + " invalid trial ID")
    require(len(ids.intersection(marks)) in (0, 330), model + " partial grid")
    seen, passed, errors = Counter(), Counter(), Counter()
    for r in rows:
        name = r["trial"].rsplit("__", 1)[0]
        require(r["model"] in (model, model.split("/")[-1]), model + " trial model")
        require(r["reward"] in ("1.00", "0.00", "–"), model + " unexpected reward")
        success = r["reward"] == "1.00"
        if r["id"] in marks:
            task, color = marks[r["id"]]
            require(name == task or name == "regrade", model + " task mismatch")
            require(color in ("fill-foreground", "fill-foreground/12", "fill-[#e5484d]", "fill-[#f2872e]"),
                    model + " unknown trial state")
            require(success == (color == "fill-foreground"), model + " verdict mismatch")
            name = task
            errors[name] += int(color in ("fill-[#e5484d]", "fill-[#f2872e]"))
        seen[name] += 1
        passed[name] += int(success)
    require(sorted(seen) == names and set(seen.values()) == {5}, model + " task alignment")
    verified = sum(passed.values()) == metrics["successes"]
    # The Hub table can retain passes excluded by the maintainers. Never
    # change a task result to force a match or guess which passes were removed.
    if not verified:
        require((model, sum(passed.values()), metrics["successes"]) == ("anthropic/claude-opus-5", 174, 172),
                model + " unexpected pass count")
    for k in range(2, 6) if verified else ():
        rate = sum(1 - comb(5 - passed[n], k) / comb(5, k) for n in names) / 66
        require(abs(rate - metrics[f"pass_at_{k}"]) <= 0.000051, model + " pass@k")
    prices = [r["cost"] for r in rows if r["cost"] != "–"]
    require(all(re.fullmatch(r"\$[\d,]+\.\d{2}", v) for v in prices), model + " unknown price")
    total = round(sum(float(v[1:].replace(",", "")) for v in prices), 2)
    # Retain both readings. The publishing step withholds incompatible costs.
    return {
        "trialDigest": digest(ids),
        "pricedTrials": len(prices),
        "visibleCostUsd": total,
        "passes": [passed[n] for n in names] if verified else None,
        "tableSuccesses": sum(passed.values()),
        "errors": [errors[n] for n in names] if verified and ids.intersection(marks) else None,
    }


def review(root, releases, date):
    sha = (root / "tb-current").read_text().strip()
    require(re.fullmatch("[0-9a-f]{40}", sha), "source pin")
    names, marks = tasks(load(root / "boardmarks.json"))
    board = load(root / "tb41.json")
    require(len({x["id"] for x in board}) == len(board), "duplicate entry")
    entries, matches = [], {}
    for row in board:
        m, meta = row["metrics"], row["metadata"]
        require(row["status"] == "display" and m["n_trials"] == row["n_trials"] == 330, row["id"])
        entries.append({
            "id": row["id"], "model": meta["model_display"]["label"],
            "lab": meta["model_org"]["label"], "agent": meta["agent_display"]["label"],
            "effort": meta["reasoning_effort"], "router": bool(meta.get("is_router")),
            "date": meta["date"], "published": row["created_at"][:10],
            "successes": m["successes"], "accuracy": m["accuracy"], "ci95": m["accuracy_ci95_half_width"],
            "totalUsd": m["total_cost_usd"] or None,
            "passAt": [m[f"pass_at_{k}"] for k in range(2, 6)],
        })
    files = {p.name: load(p) for p in (root / "tb").glob("*.json")}
    used = set()
    for release in releases:
        run, slug = release["terminalBench"], release["slug"]
        if not run:
            continue
        file = run["sourceUrl"].split("/")[-1]
        src = files[file]
        model = src["source_filter"]["model_name"]
        sm = src["metrics"]
        require(len(set(src["trials"])) == len(src["trials"]) == 330, slug + " incomplete submission")
        # A board regrade has new trial IDs. Match the unique setup and the
        # unchanged workload measurements, never a name or a rounded score alone.
        candidates = [i for i, x in enumerate(entries) if
                      x["model"].removeprefix("Claude ") == release["name"].removeprefix("Claude ")
                      and x["lab"] == src["metadata"]["model_org"]["label"]
                      and x["agent"].lower() == run["agent"].lower() and x["effort"] == run["effort"]
                      and all(board[i]["metrics"][k] == sm[k] for k in
                              ("output_tokens", "total_tokens", "avg_trial_duration_sec", "n_trials"))]
        require(len(candidates) == 1, slug + " ambiguous board match")
        i = candidates[0]
        entry, m = entries[i], board[i]["metrics"]
        original = file
        if "regrade" in file:
            prior = [key for key, v in files.items() if "regrade" not in key and
                     v["source_filter"] == src["source_filter"] and
                     v["metrics"]["output_tokens"] == sm["output_tokens"]]
            require(len(prior) == 1, slug + " ambiguous original")
            original = prior[0]
        source = files[original]
        rows = load(root / "trial" / ("tab-" + slug + ".json"))
        ids = {r["id"] for r in rows}
        require(not ids.intersection(used), slug + " duplicate trials")
        used.update(ids)
        if src.get("leaderboard") == "4-1-0":
            require(ids == set(src["trials"]), slug + " submission IDs")
        require(not sm["total_cost_usd"] or sm["total_cost_usd"] == m["total_cost_usd"], slug + " changed bill")
        require(source["metrics"]["avg_trial_duration_sec"] == m["avg_trial_duration_sec"], slug + " duration")
        matches[slug] = {
            "id": entry["id"], "modelId": model, "name": release["name"], "file": file,
            "sha256": sha256((root / "tb" / file).read_bytes()).hexdigest(),
            "agentVersion": src["source_filter"]["agent_version"],
            "originalFile": original,
            "originalGrade": "4.1" if source.get("leaderboard") == "4-1-0" else "4.0",
            "originalSuccesses": source["metrics"]["successes"],
            "originalCostUsd": source["metrics"]["total_cost_usd"] or None,
            "submissionDisqualified": len(src["disqualified_trials"]),
            "totalTokens": sm["total_tokens"], "outputTokens": sm["output_tokens"],
            "seconds": source["metrics"]["avg_trial_duration_sec"],
            **counts(rows, names, marks, model, m),
        }
    return {"version": "4.1", "date": date, "sha": sha, "tasksDigest": digest(names),
            "entries": entries, "matches": matches}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("directory", type=Path)
    p.add_argument("catalog", type=Path)
    p.add_argument("date")
    args = p.parse_args()
    doc = review(args.directory, load(args.catalog)["releases"], args.date)
    text = json.dumps(doc, indent=2, ensure_ascii=False)
    # Keep numeric arrays together to make future reviews manageable.
    print(re.sub(r"\[\s*[\d.,\s]+\]", lambda m: json.dumps(json.loads(m[0])), text))
