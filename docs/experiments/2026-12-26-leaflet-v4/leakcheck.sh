#!/bin/zsh
# leakcheck.sh <file or folder>...: says whether a secret from ~/.npmrc is in there. Never prints one.
python3 - "$@" <<'P'
import os,sys,base64
vals=set()
for l in open(os.path.expanduser('~/.npmrc')):
    if '_auth' in l and '=' in l:
        v=l.split('=',1)[1].strip().strip('"'); vals.add(v)
        try:
            d=base64.b64decode(v+'==').decode(); vals.add(d); vals.add(d.split(':',1)[1])
        except Exception: pass
vals={v.encode() for v in vals if len(v)>5}
hits=[];n=0
for root in sys.argv[1:]:
    for p in ([root] if os.path.isfile(root) else (os.path.join(d,f) for d,ds,fs in os.walk(root) if 'node_modules' not in d for f in fs)):
        try: b=open(p,'rb').read()
        except OSError: continue
        n+=1
        if any(v in b for v in vals): hits.append(p)
print(f'{n} files searched;', 'FOUND IN:\n'+'\n'.join(hits) if hits else 'no secret found')
P
