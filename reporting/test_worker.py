import unittest
from worker import open_queue,workflow,drain

class Offline(unittest.TestCase):
    def test_reconnect(self):
        db=open_queue(':memory:')
        run=dict(id=31,run_attempt=1,head_sha='a'*40,conclusion='failure',
                 updated_at='2026-12-23T00:00:00Z',name='unsafe text')
        workflow(db,run)
        with self.assertRaises(ConnectionError):
            drain(db,lambda job: (_ for _ in ()).throw(ConnectionError()))
        workflow(db,run)
        sent=[]
        drain(db,sent.append)
        drain(db,sent.append)
        self.assertEqual(len(sent),1)
        self.assertNotIn('unsafe text',str(sent))
        with self.assertRaises(ValueError):workflow(db,{**run,'head_sha':'=untrusted'})
        db.close()
