"""Run python3 export.py after investigation and inference commits on the host.
Use an existing read-only PostgreSQL connection via libpq defaults.
Serialize with host.py --generated --dry-run or an approved --generated --apply.
Only consume generated after successful export. Templates remain authoritative.
Optional host crontab entry (adjust paths and use the same lock for consumers)
*/5 * * * * cd /home/kandula/workspaces/OpsPilot-AI/reporting && flock -n . python3 export.py
"""
import csv
import json
import re
import subprocess
from host import ROOT, plan

SQL = """
BEGIN READ ONLY;
SELECT json_build_array(j.incident,j.revision,j.markdown,r.role,r.state,
 r.detail->'attempt',f.result->>'model',f.result->'usage'->'prompt_tokens',
 f.result->'usage'->'completion_tokens',
 to_char(f.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'))
FROM public.documentation_jobs j
JOIN public.role_history r ON r.event=j.revision
LEFT JOIN public.inference_results f ON f.event=j.revision
ORDER BY j.revision,r.role COLLATE "C";
COMMIT;
"""
PROBES = 'observability kubernetes aws deployment security finops'.split()
ROLES = PROBES + 'commander remediation verification documentation'.split()


def export(rows, root=ROOT):
    jobs = list(plan(root / 'queue'))
    sheets = {title[:2]: data for title, kind, data in jobs if kind == 'spreadsheet'}
    docs = {}
    for i, rev, md, role, state, attempt, model, inp, out, utc in sorted(rows):
        if any(type(n) != int or n <= 0 for n in (i, rev)):
            raise ValueError('Invalid identity')
        match = re.fullmatch(
            rf'# Incident {i}\nAlert (firing|resolved)\nSeverity (SEV[123]|unknown)\n'
            r'Remediation (pending|blocked)\nVerification pending\n', md)
        if not match:
            raise ValueError('Unexpected document')
        title = f'02 Incident {i} Revision {rev}'
        if title not in docs:
            docs[title] = md
            sheets['02'].append([i, rev, '', ' '.join(match.groups()[:2]), '', '', '', '', rev])
            if utc is not None:
                if not re.fullmatch(r'[0-9]{4}(-[0-9]{2}){2}T[0-9]{2}(:[0-9]{2}){2}Z', utc):
                    raise ValueError('Invalid timestamp')
                name = model if model == 'gpt-4.1-mini-2025-04-14' else 'unknown'
                counts = [n if type(n) == int and 0 <= n < 2**53 else '' for n in (inp, out)]
                sheets['04'].append([i, rev, rev, 'rca', name, *counts, utc])
        if role in ROLES:
            tries = attempt if role in PROBES and type(attempt) == int and 1 <= attempt <= 3 else ''
            success = int(state == 'ok') if tries and state in ('ok','missing','invalid','unavailable') else ''
            sheets['06'].append([i, rev, role, '', '', '', '', tries, success, '', ''])
            if state in ('ok','missing','invalid','unavailable','skipped','completed','blocked','pending','queued'):
                docs[title] += f'{role}: {state}\n'

    target = root / 'generated'
    target.mkdir(exist_ok=True)
    if docs.keys() & {title for title, _, _ in jobs}:
        raise ValueError('Template collision')
    jobs.extend((title, 'document', data) for title, data in docs.items())
    for title, kind, data in jobs:
        stem = title.replace('CI/CD', 'CI-CD')
        if kind == 'document':
            (target / (stem + '.md')).write_text(data, encoding='utf8')
        else:
            with (target / (stem + '.csv')).open('w', newline='', encoding='utf8') as stream:
                csv.writer(stream).writerows(data)
    if len(list(plan(target))) != len(jobs):
        raise ValueError('Unexpected stale files in generated queue')


if __name__ == '__main__':
    result = subprocess.run(['psql','-XwqAt','-v','ON_ERROR_STOP=1','-c',SQL],
                            check=True, capture_output=True, encoding='utf8')
    export(map(json.loads, result.stdout.splitlines()))
