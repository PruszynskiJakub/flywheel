#!/usr/bin/env python3
"""Writes what was said in each interview to interviews/: the interviewer's words and the answers given for the owner. No tool output."""
import json,glob,os,re,subprocess,sys
here=os.path.dirname(os.path.abspath(__file__)); seen=set()
names=dict(a.split('=') for a in sys.argv[1:])
for name,sid in names.items():
    f=glob.glob(os.path.expanduser(f'~/.claude/projects/*/{sid}.jsonl'))[0]; out=[]; use={'in':0,'out':0,'cache':0}; ids={}; first=last=None
    for l in open(f):
        r=json.loads(l); u=r.get('uuid'); m=r.get('message') or {}
        # A fork repeats the talk it came from: only what is new is written, and only its own tokens are counted.
        key=(r.get('type'),json.dumps(m.get('content'))[:3000]) if m else None
        if key in seen or key is None: continue
        c=m.get('content')
        if r['type']=='user' and not r.get('isMeta') and not r.get('isCompactSummary'):
            t=c if isinstance(c,str) else '\n'.join(x['text'] for x in c if x.get('type')=='text')
            t=re.sub(r'</?pasted_content[^>]*>','',t).strip()
            if not t or t.startswith('<command') or t.startswith('Base directory') or t.startswith('[Request'): continue
            out.append(('Owner (played by Claude)',t))
        elif r['type']=='assistant':
            ids[m['id']]=m['usage']
            t='\n\n'.join(x['text'] for x in c if x.get('type')=='text').strip()
            if t: out.append(('Interviewer',t))
        else: continue
        seen.add(key); first=first or r.get('timestamp'); last=r.get('timestamp')
    os.makedirs(here+'/interviews',exist_ok=True)
    with open(f'{here}/interviews/{name}.md','w') as w:
        w.write(f'# Interview {name}\n\nSession `{sid}`, {first} to {last}.\n')
        who=None
        for a,t in out:
            if a!=who: w.write(f'\n## {a}\n')
            w.write(f'\n{t}\n'); who=a
    print(name,len(out),'turns',first,last)
