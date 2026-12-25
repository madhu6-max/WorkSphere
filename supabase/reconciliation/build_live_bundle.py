"""Build the one-time upgrade tested in the Pass 11 reconciliation harness.

Use only with an existing reviewed 001-016 schema, after live preflight.
This isn't a fresh-install migration and must not be replayed after success.
"""
from pathlib import Path
import re
root=Path(__file__).resolve().parent
parts=sorted(root.glob('0[1-5]_reconcile_*.sql'))
for i in range(23,30):
    parts += list((root.parent/'migrations').glob(f'{i:03d}_*.sql'))
parts.append(root/'06_post_reconciliation_hardening.sql')
assert len(parts)==13, parts
script=["-- One-time WorkSphere reconciled upgrade: baseline 001–016, forward 017–029.\n-- 022 is a retired no-op.  Do not replay after success.\nBEGIN;\nSET LOCAL lock_timeout = '5s';\nSET LOCAL statement_timeout = '90s';\n"]
for p in parts:
    s=p.read_text()
    # All composed source files use exactly one top-level transaction.
    assert len(re.findall(r'^BEGIN;\s*$',s,re.M|re.I))==1, p
    assert len(re.findall(r'^COMMIT;\s*$',s,re.M|re.I))==1, p
    s=re.sub(r'^(BEGIN|COMMIT);[ \t]*$', '',s,flags=re.M|re.I)
    script += ['\n-- Begin '+p.name+'\n',s,'\n-- End '+p.name+'\n']
script.append('\nCOMMIT;\n')
(root/'07_live_forward_017_029.sql').write_text(''.join(script))
