#!/usr/bin/env python3
"""Reads what Flywheel recorded for the leaflet-v4 experiment and writes data.json: one entry per run, with its
tokens, tools, skills, refusals, friction, proof and findings, and the journal of every story.
Usage: collect.py [flywheel home]"""
import json, os, sys, glob, collections, re
HOME = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else '~/.flywheel-leaflet-v4')
def load(p, d=None):
    try: return json.load(open(p))
    except Exception: return d
def lines(p):
    out = []
    if os.path.exists(p):
        for l in open(p, errors='replace'):
            try: out.append(json.loads(l))
            except Exception: pass
    return out
def run(d):
    ctx, end, log = load(d+'/run.json', {}), load(d+'/end.json'), lines(d+'/agent.log')
    tools, skills, bash, subagents, usage, errors, says = collections.Counter(), [], collections.Counter(), 0, {}, [], []
    result, init, names = {}, {}, {}
    for e in log:
        t = e.get('type')
        if t == 'system' and e.get('subtype') == 'init' and not init: init = e
        if t == 'assistant':
            m = e['message']; usage[m['id']] = m['usage']
            for c in m['content']:
                if c['type'] == 'text': says.append(c['text'])
                if c['type'] == 'tool_use':
                    tools[c['name']] += 1; names[c['id']] = (c['name'], c['input'])
                    if c['name'] == 'Skill': skills.append(c['input'].get('skill'))
                    if c['name'] in ('Task', 'Agent'): subagents += 1
                    if c['name'] == 'Bash':
                        m2 = re.search(r'agent (evidence|finish|ask|friction|review|help)\b', c['input'].get('command', ''))
                        if m2: bash['flywheel agent '+m2[1]] += 1
        if t == 'user' and isinstance(e['message'].get('content'), list):
            for c in e['message']['content']:
                if c.get('type') == 'tool_result' and c.get('is_error'):
                    x = c.get('content'); x = x if isinstance(x, str) else ' '.join(y.get('text', '') for y in x or [])
                    n = names.get(c['tool_use_id'], ('?', {}))
                    errors.append({'tool': n[0], 'input': json.dumps(n[1])[:400], 'error': x[:900]})
        if t == 'result': result = e
    mu = list((result.get('modelUsage') or {}).values()); full = lambda k: sum(u.get(k, 0) for u in mu)
    s = lambda k: sum((u.get(k) or 0) for u in usage.values())
    return {'run': os.path.basename(d), 'role': ctx.get('role'), 'startedAt': ctx.get('startedAt'), 'end': end,
        'endedAt': os.path.getmtime(d+'/end.json')*1000 if end else None, 'model': init.get('model'),
        'skillsOffered': init.get('skills'), 'skills': skills, 'subagents': subagents, 'tools': dict(tools.most_common()), 'commands': dict(bash),
        'turns': result.get('num_turns'), 'cost': result.get('total_cost_usd'), 'models': result.get('modelUsage'),
        'apiMs': result.get('duration_api_ms'), 'denied': [d['tool_input'].get('command', json.dumps(d['tool_input']))[:500] for d in result.get('permission_denials') or []],
        'tokens': {'in': full('inputTokens'), 'out': full('outputTokens'), 'thinking': full('thinkingTokens'), 'cacheRead': full('cacheReadInputTokens'), 'cacheWrite': full('cacheCreationInputTokens')} if mu else {'in': s('input_tokens'), 'out': s('output_tokens'), 'cacheRead': s('cache_read_input_tokens'), 'cacheWrite': s('cache_creation_input_tokens')},
        'errors': errors, 'friction': lines(d+'/friction.jsonl'), 'evidence': lines(d+'/evidence.jsonl'), 'review': load(d+'/review.json'), 'last': says[-1] if says else None}
stories = {}
for j in sorted(glob.glob(HOME+'/journal/**/*.jsonl', recursive=True)):
    n = re.search(r'%23(\d+)\.jsonl$', j)[1]
    dirs = sorted(glob.glob(f'{HOME}/runs/*/*-{n}/*/'), key=lambda p: int(re.search(r'/(\d+)-\w+/$', p)[1]))
    stories[n] = {'journal': lines(j), 'runs': [run(d.rstrip('/')) for d in dirs]}
json.dump(stories, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data.json'), 'w'), indent=1, ensure_ascii=False)
for n, s in stories.items():
    print(f"#{n}: {len(s['journal'])} facts")
    for r in s['runs']:
        mins = ((r['endedAt'] or __import__('time').time()*1000) - r['startedAt'])/60000
        t = r['tokens']; print(f"  {r['run']} {r['model']} {mins:.0f}m turns={r['turns']} ${r['cost']} out={t['out']} cacheRead={t['cacheRead']} skills={r['skills']} errors={len(r['errors'])} friction={len(r['friction'])} proof={len(r['evidence'])} denied={len(r['denied'])} tools={r['tools']}")
