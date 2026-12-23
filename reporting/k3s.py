import fcntl
import os
import runpy
import sqlite3
from pathlib import Path


def guard(marker, lock):
    if marker != 'host-stopped-state-transferred':
        raise PermissionError('Cutover required')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)


if __name__ == '__main__':
    import host
    os.umask(0o077)
    host.ROOT = Path('/state')
    with (host.ROOT / '.schedule.lock').open('a') as lock:
        guard(os.getenv('CUTOVER'), lock)
        for name, query in [
            ('release', "select id from files where title='OpsPilot AI - Vamsi Kandula' and id is not null"),
            ('worker', 'select count(sent) from queue'),
        ]:
            db = sqlite3.connect(f'file:/state/.{name}.db?mode=rw', uri=True)
            if not db.execute(query).fetchone():
                raise RuntimeError('Missing registry')
            db.close()
        runpy.run_module('worker', run_name='__main__')
