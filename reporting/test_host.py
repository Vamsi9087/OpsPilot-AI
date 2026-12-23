import sqlite3
import unittest
from host import plan, sync


class Offline(unittest.TestCase):
    def test_replay(self):
        files, writes = {}, []
        db = sqlite3.connect(":memory:")
        role = "owner"

        def fake(service, action, **args):
            if action == "search_files":
                return {"files": [v for k, v in files.items() if f"title = '{k}'" in args["query"]]}
            if action == "get_file_permissions":
                return {"permissions": [{"role": role}]}
            if action == "read_doc":
                return {"content": {"revisionId": "r", "body": {"content": [{"endIndex": 2}]}}}
            writes.append(action)
            if action == "create_file":
                files[args["title"]] = dict(id=str(len(files)), mimeType=args["contentMimeType"])
                return files[args["title"]]
            self.assertIn(action, ["update_values", "update_doc"])

        jobs = list(plan())
        self.assertEqual(len(jobs), 18)
        sync(db, fake, jobs)
        sync(db, fake, jobs)
        self.assertEqual([writes.count(k) for k in ("create_file", "update_doc", "update_values")],
                         [19, 12, 6])
        title, kind, data = jobs[0]
        sync(db, fake, [(title, kind, data + " changed")])
        self.assertEqual(len(writes), 38)
        role = "reader"
        with self.assertRaises(ValueError):
            sync(db, fake, jobs)
