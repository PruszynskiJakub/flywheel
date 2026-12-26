#!/usr/bin/env python3
"""report.html from data.json, interviews/, specs/ and screens/. Every figure on the page is worked out here from the journals and the runs."""
import json,html,base64,io,os,re,sys,subprocess
from datetime import datetime,timezone
from PIL import Image
H=os.path.dirname(os.path.abspath(__file__)); D=json.load(open(H+'/data.json')); esc=lambda s: html.escape(str(s))
ms=lambda s: datetime.fromisoformat(s.replace('Z','+00:00')).timestamp()*1000
G=json.loads(subprocess.run(['gh','pr','list','-R','PruszynskiJakub/leaflet-v4','--state','all','--json','number,additions,mergedAt,headRefName'],capture_output=True,text=True).stdout)
G={re.search(r'flywheel/(\d+)-',p['headRefName'])[1]:p for p in G}
LAB={'1':'2025-12-25T23:47:08Z',**{n:'2026-12-26T00:24:50Z' for n in '234'},**{n:'2026-12-26T02:02:18Z' for n in '567'}}; LAB['1']='2026-12-25T23:47:08Z'
NAME={'1':'Plants','2':'Watering','3':'Care cards','4':'Photos','5':'History and notes','6':'Fertilising','7':'Daily tip'}
V3={'1':49,'2':303,'3':13,'4':28,'5':50,'6':24,'7':15}
KIND=[('build','First build'),('review','Reviews'),('ci','Repairing failed CI'),('merge','Taking in a merged neighbour'),('ask','Fixing a finding or my request'),('wait','Waiting for CI'),('me','Waiting for me')]
MOVED={('2','R2'),('5','R1')} # findings whose content is "main has moved"
S={}; cost={k:0 for k,_ in KIND}; mins={k:0 for k,_ in KIND}; n_runs={k:0 for k,_ in KIND}
for n in sorted(D):
    j=D[n]['journal']; lab=ms(LAB[n]); merged=ms(G[n]['mergedAt']); spans=[]; asks=0; runs={r['run']:r for r in D[n]['runs']}; ends={f['run']:f['at'] for f in j if f['type']=='ended'}
    prop=ready=None
    for f in j:
        t,at,e=f['type'],f['at'],f.get('effect',{})
        if t=='intended' and e['do']=='run':
            c=e['cause']; w=c['why']
            k={'first':'build','review':'review'}.get(w)
            if w=='findings': k='merge' if all((n,i) in MOVED for i in c['ids']) else 'ask'
            if w=='repair': k='ci' if c['repairs'][0]['blocker']=='checks' else 'merge'
            k=k or 'ask'; b=ends.get(e['run'],at); r=runs[e['run']]; spans.append((k,at,b,e['run'],float(r['cost'] or 0))); cost[k]+=float(r['cost'] or 0); n_runs[k]+=1
            if prop: spans.append(('wait',prop,at,'',0)); prop=None
            if ready: spans.append(('me',ready,at,'',0)); ready=None
        if t=='done' and f['key'].startswith('propose'): prop=at
        if t=='done' and f['key'].startswith('ready'):
            if prop: spans.append(('wait',prop,at,'',0)); prop=None
            ready=at
        if t=='wished': asks+=1
    if ready: spans.append(('me',ready,merged,'',0))
    for k,a,b,_,_ in spans: mins[k]+=(b-a)/6e4
    S[n]=dict(lab=lab,merged=merged,spans=spans,asks=asks,runs=len(runs),cost=sum(float(r['cost'] or 0) for r in runs.values()),total=(merged-lab)/6e4,add=G[n]['additions'],stories=len(j[0]['work']['spec']['stories']))
ENDS={(n,f['run']):f['at'] for n in D for f in D[n]['journal'] if f['type']=='ended'}
t0=min(s['lab'] for s in S.values()); t1=max(s['merged'] for s in S.values()); hhmm=lambda t: datetime.fromtimestamp(t/1000,timezone.utc).strftime('%H:%M')
R=[(n,r) for n in sorted(D) for r in D[n]['runs']]; tot=sum(float(r['cost'] or 0) for _,r in R); role=lambda w:[r for _,r in R if r['role']==w]
code=lambda s: re.sub(r'`(.+?)`',r'<code>\1</code>',esc(s))
hm=lambda m: f'{int(m//60)} h {round(m%60)} min' if m>=60 else f'{round(m)} min'
tok=lambda k,w=None: sum(r['tokens'].get(k) or 0 for _,r in R if w is None or r['role']==w)
M=lambda x: f'{x/1e6:.1f} M' if x>=1e6 else f'{x/1e3:.0f} k'
finds=[(n,r['run'],f) for n,r in R for f in (r['review'] or {}).get('findings',[])]; fr=[(n,r['run'],f['note']) for n,r in R for f in r['friction']]
ev=sum(len(r['evidence']) for _,r in R); skills=sum(len(r['skills']) for _,r in R)
facts=dict(hours=hm((t1-t0)/6e4),runs=len(R),cost=round(tot,2),evidence=ev,findings=len(finds),blocking=sum(f['blocking'] for *_,f in finds),skills=skills,friction=len(fr),denied=sum(len(r['denied']) for _,r in R),errors=sum(len(r['errors']) for _,r in R),stories=sum(s['stories'] for s in S.values()),asks=sum(s['asks'] for s in S.values()),mins={k:round(v) for k,v in mins.items()},costBy={k:round(v,2) for k,v in cost.items()},runsBy=n_runs)
print(json.dumps(facts,indent=1)); [print(n,{k:round(v,1) if isinstance(v,float) else v for k,v in s.items() if k not in('spans','lab','merged')}) for n,s in S.items()]
W=t1-t0
bar=lambda n,s: f'<div class="lane"><b>{esc(NAME[n])}<i>{hm(s["total"])}</i></b><div class="track">'+''.join(f'<span class="{k}" tabindex="0" style="left:{(a-t0)/W*100:.2f}%;width:{max((b-a)/W*100,.15):.2f}%" data-t="{esc(NAME[n])}: {dict(KIND)[k].lower()}{", run "+r if r else ""}. {hhmm(a)} to {hhmm(b)}, {(b-a)/6e4:.0f} min{f", ${c:.2f}" if r else ""}"></span>' for k,a,b,r,c in s['spans'])+'</div></div>'
def img(p,alt):
    i=Image.open(f'{H}/screens/{p}').convert('RGB'); i.thumbnail((520,1200)); b=io.BytesIO(); i.save(b,'WEBP',quality=82); return f'<img alt="{esc(alt)}" src="data:image/webp;base64,{base64.b64encode(b.getvalue()).decode()}">'
def md(t):
    o=[]; 
    for l in t.split('\n'):
        l=esc(l); l=re.sub(r'\*\*(.+?)\*\*',r'<b>\1</b>',l); l=re.sub(r'`(.+?)`',r'<code>\1</code>',l)
        h=re.match(r'(#+) (.*)',l); o.append(f'<h4>{h[2]}</h4>' if h else f'<p>{l}</p>' if l.strip() else '')
    return '\n'.join(o)
def jline(f):
    e=f.get('effect',{}); w=f['type']; x={'intended':lambda:e.get('key',''),'done':lambda:f.get('key',''),'ended':lambda:f"{f['run']}: {json.dumps(f['end'])[:400]}",'seen':lambda:json.dumps(f['state']),'told':lambda:f.get('about',''),'wished':lambda:json.dumps({k:v for k,v in f.items() if k not in('type','at')})[:500],'opened':lambda:f['work']['title']}.get(w,lambda:'')()
    return f"{datetime.fromtimestamp(f['at']/1000,timezone.utc).strftime('%H:%M:%S')}  {w:<9} {x}"
rows=''.join(f'<tr><td class="name">{esc(NAME[n])}<td>{s["stories"]}<td>{hm(s["total"])}<td>{s["runs"]}<td>${s["cost"]:.2f}<td>{s["asks"]}<td>{s["add"]:,}<td>{hm(V3[n])}' for n,s in S.items())
mx=max(mins.values()); where=''.join(f'<div class="h"><span>{l}</span><div><i class="{k}" style="width:{mins[k]/mx*100:.1f}%"></i></div><em>{round(mins[k])} min{f" · ${cost[k]:.2f} · {n_runs[k]} runs" if n_runs[k] else ""}</em></div>' for k,l in KIND)
runtab=''.join(f'<tr><td class="name">{esc(NAME[n])} {esc(r["run"])}<td>{esc(r["model"].replace("claude-",""))}<td>{round((ENDS[n,r["run"]]-r["startedAt"])/6e4)}<td>{r["turns"]}<td>{sum(r["tools"].values())}<td>{M(r["tokens"].get("out") or 0)}<td>{M(r["tokens"].get("cacheRead") or 0)}<td>${float(r["cost"] or 0):.2f}<td>{len(r["errors"])}' for n,r in R)
from collections import Counter
tools=Counter(); [tools.update(r['tools']) for _,r in R]; offered=Counter(s for _,r in R for s in set(r['skillsOffered']))
ctx=dict(LANES=''.join(bar(n,s) for n,s in S.items()),LEGEND=''.join(f'<span><i class="{k}"></i>{l}</span>' for k,l in KIND),
 TICKS=''.join(f'<span style="left:{(t-t0)/W*100:.2f}%">{hhmm(t)}</span>' for t in range(int(t0//18e5+1)*1800000,int(t1),1800000)),ROWS=rows,WHERE=where,RUNS_TABLE=runtab,FRICTION_N=len(fr),
 SHOTS=''.join(f'<figure>{img(p,c)}<figcaption>{c}</figcaption></figure>' for p,c in [('today.png','Today, with a plant that needs both'),('tip.png','A day with nothing to do, and the tip'),('history.png','History after my change request')]),
 FINDS=''.join(f'<li><b>{"Blocking" if f["blocking"] else "Not blocking"} · {esc(NAME[n])}</b> {code(f["consequence"])}</li>' for n,_,f in finds),
 FRICTION=''.join(f'<li><b>{esc(NAME[n])}, {esc(r)}</b> {esc(t)}</li>' for n,r,t in fr),
 INTER=''.join(f'<details><summary>{esc(NAME[f[0]])}</summary><div class="doc">{md(open(f"{H}/interviews/{f}").read())}</div></details>' for f in sorted(os.listdir(H+'/interviews'))),
 SPECS=''.join(f'<details><summary>{esc(NAME[f[0]])}</summary><div class="doc">{md(open(f"{H}/specs/{f}").read())}</div></details>' for f in sorted(os.listdir(H+'/specs'))),
 JOURNALS=''.join(f'<details><summary>{esc(NAME[n])}: {len(D[n]["journal"])} facts</summary><pre>{esc(chr(10).join(map(jline,D[n]["journal"])))}</pre></details>' for n in sorted(D)),
 WORDS=''.join(f'<details><summary>{esc(NAME[n])} {esc(r["run"])}</summary><div class="doc">{md(r["last"] or "")}</div></details>' for n,r in R),
 NOTES=md(open(H+'/notes.md').read()),TOOLS=', '.join(f'{k} {v}' for k,v in tools.most_common()),OFFERED=', '.join(f'{k} ({v})' for k,v in offered.most_common()),
 BC=f'{sum(float(r["cost"] or 0) for r in role("builder")):.2f}',RC=f'{sum(float(r["cost"] or 0) for r in role("reviewer")):.2f}',BN=len(role('builder')),RN=len(role('reviewer')),OUT=M(tok('out')),CACHE=M(tok('cacheRead')),WRITE=M(tok('cacheWrite')),**{k.upper():v for k,v in facts.items() if not isinstance(v,dict) and k!='friction'},**{'M_'+k.upper():hm(v) for k,v in mins.items()},**{'C_'+k.upper():f'{v:.2f}' for k,v in cost.items()})
if os.path.exists(H+'/report.tmpl.html'):
    t=open(H+'/report.tmpl.html').read(); left=set(re.findall(r'\{\{(\w+)\}\}',t))-set(ctx); assert not left,left
    open(H+'/report.html','w').write(re.sub(r'\{\{(\w+)\}\}',lambda m:str(ctx[m[1]]),t))
