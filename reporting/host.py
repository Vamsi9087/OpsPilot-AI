"""Host only. Default offline. Use --apply only after approval.
Keep the local receipts. Treat queue snapshots as authoritative.
"""
import csv, hashlib, json, sqlite3, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MIME = "application/vnd.google-apps."


def cli(service, action, **options):
    cmd = ["gwscli", service, action]
    for key, value in options.items():
        if key == "values" and len(value) == 1:
            value = json.dumps([json.loads(value[0])])
        for item in value if isinstance(value, list) else [value]:
            cmd.append(f"--{key}={item}")
    proc = subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True,
                          text=True, timeout=60)
    if proc.returncode:
        raise RuntimeError(f"Stopped at {action}. Check host authorization and approvals.")
    result = json.loads(proc.stdout or "{}")
    if result.get("isError"):
        raise RuntimeError(f"Google rejected {action}")
    return result


def plan(queue=ROOT / "queue"):
    for path in sorted(queue.iterdir()):
        title = path.stem.replace("CI-CD", "CI/CD")
        if path.is_symlink() or "'" in title or not title[:2].isdigit():
            raise ValueError(title)
        with path.open(encoding="utf8", newline="") as source:
            if path.suffix == ".md":
                yield title, "document", source.read().strip()
                continue
            rows = list(csv.reader(source, strict=True))
        if path.suffix != ".csv" or not rows or not rows[0]:
            raise ValueError(title)
        for row in rows:
            if len(row) != len(rows[0]) or any(
                cell.lstrip().startswith(("=", "+", "-", "@")) for cell in row
            ):
                raise ValueError(title)
        yield title, "spreadsheet", rows


def sync(db, call, jobs):
    db.execute("CREATE TABLE IF NOT EXISTS receipt(title PRIMARY KEY,id,digest,h,w)")

    def ensure(title, kind, parent):
        prior = db.execute("SELECT id,digest,coalesce(h,0),coalesce(w,0) FROM receipt WHERE title=?", (title,)).fetchone()
        query = f"parentId = '{parent}' and title = '{title}' and trashed = false"
        result = call("drive", "search_files", query=query)
        hits = result.get("files", [])
        if result.get("nextPageToken") or len(hits) > 1:
            raise ValueError("Ambiguous target " + title)
        if prior:
            if not hits or not prior[0] or hits[0]["id"] != prior[0]:
                raise ValueError("Reconcile uncertain target " + title)
            file = hits[0]
        else:
            if hits:
                raise ValueError("Unmanaged target " + title)
            db.execute("INSERT INTO receipt(title) VALUES(?)", (title,))
            db.commit()
            opts = {"inheritedPermissionsDisabled": "true"} if kind == "folder" else {}
            file = call("drive", "create_file", title=title, parentId=parent,
                        contentMimeType=MIME + kind, **opts)
            prior = file["id"], None, 0, 0
            db.execute("UPDATE receipt SET id=? WHERE title=?", (prior[0], title))
            db.commit()
        if file["mimeType"] != MIME + kind or file.get("sharedDriveId"):
            raise ValueError(title)
        acl = call("drive", "get_file_permissions", fileId=prior[0])["permissions"]
        if len(acl) != 1 or acl[0]["role"].lower() != "owner":
            raise ValueError("Owner-only access required")
        return prior

    parent = ensure("OpsPilot AI", "folder", "root")[0]
    for title, kind, data in jobs:
        fid, old, height, width = ensure(title, kind, parent)
        digest = hashlib.sha256(json.dumps(data).encode()).hexdigest()
        if old == digest:
            continue
        if kind == "spreadsheet":
            h, w = len(data), len(data[0])
            rows = [r + [""] * (max(w, width) - w) for r in data]
            rows.extend([[""] * max(w, width)] * max(0, height - h))
            call("sheets", "update_values", spreadsheetId=fid, range="A1",
                 values=list(map(json.dumps, rows)))
        else:
            h = w = 0
            doc = call("docs", "read_doc", documentId=fid)["content"]
            page = doc["tabs"][0]["documentTab"] if doc.get("tabs") else doc
            end = page["body"]["content"][-1]["endIndex"] - 1
            edits = []
            if end > 1:
                span = {"startIndex": 1, "endIndex": end}
                edits.append({"deleteContentRange": {"range": span}})
            edits.append({"insertText": {"location": {"index": 1}, "text": data}})
            call("docs", "update_doc", documentId=fid, requests=list(map(json.dumps, edits)),
                 writeControl=json.dumps({"requiredRevisionId": doc["revisionId"]}))
        db.execute("UPDATE receipt SET digest=?,h=?,w=? WHERE title=?", (digest, h, w, title))
        db.commit()


if __name__ == "__main__":
    queue = ROOT / "generated" if "--generated" in sys.argv else ROOT / "queue"
    if "--generated" in sys.argv:
        sys.argv.remove("--generated")
    jobs = list(plan(queue))
    if sys.argv[1:] == ["--apply"]:
        sync(sqlite3.connect(ROOT / ".receipts.db"), cli, jobs)
    elif sys.argv[1:] in ([], ["--dry-run"]):
        for title, kind, _ in jobs:
            print(kind, title)
    else:
        raise SystemExit("Choose --dry-run or --apply")
