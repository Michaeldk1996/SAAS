"""Read-only. Historical inputs extracted from publicly committed card projections."""
import collections,datetime,json,os,runpy,urllib.request,urllib.parse
from ten225_names import match_key
with open('published-switches.json') as f:
    switches=json.load(f)
def day(d,n):
    return (datetime.date.fromisoformat(d)+datetime.timedelta(days=n)).isoformat()
def seconds(s):
    return datetime.datetime.fromisoformat(s.replace('Z','+00:00')).timestamp()
bykey=collections.defaultdict(list)
lo,hi=day(min(switches)[:10],-1),day(max(switches)[:10],1)
base=os.environ['SUPABASE_URL'].rstrip('/')+'/rest/v1/live_flip_log_current?'
key=os.environ['SUPABASE_SECRET_KEY']
for offset in range(0,100000,1000):
    query=f'select=event_key,event_date,first_player,second_player,first_live_seen_at,play_seen_at,event_type_type&event_date=gte.{lo}&event_date=lte.{hi}&order=event_key.asc&limit=1000&offset={offset}'
    req=urllib.request.Request(base+query,headers={'apikey':key,'Authorization':'Bearer '+key},method='GET')
    with urllib.request.urlopen(req,timeout=90) as r:
        rows=json.load(r)
    for row in rows:
        k=match_key(row['event_date'],row['first_player'],row['second_player'])
        if k:bykey[k].append(row)
    if len(rows)<1000:break
else:raise RuntimeError('incomplete')
counts=collections.Counter()
matches=collections.defaultdict(set)
bands=collections.defaultdict(set)
daily=collections.defaultdict(collections.Counter)
for k,t in switches.items():
    hits=bykey.get(k,[])
    if not hits:
        hits=[r for i in [-1,1] for r in bykey.get(day(k[:10],i)+k[10:],[])]
        mode='near'
    else:mode='exact'
    if len(hits)!=1 or not hits[0]['play_seen_at']:
        counts[mode+' missing/ambiguous']+=1;continue
    row=hits[0]
    gap=seconds(row['play_seen_at'])-seconds(t)
    flag=seconds(row['first_live_seen_at'])-seconds(t)
    level='challenger' if 'challenger' in str(row['event_type_type']).lower() else 'itf' if 'itf' in str(row['event_type_type']).lower() else 'other'
    band='after play' if gap < 0 else '0-300s' if gap<=300 else '5-15m' if gap<=900 else '15-60m' if gap<=3600 else '1-24h' if gap<=86400 else 'over 24h'
    counts[mode+' '+band]+=1
    ident=row['event_key']
    matches['all'].add(ident)
    if gap>300:
        matches['affected'].add(ident)
        matches[mode].add(ident)
        if gap>3600:matches['over_hour'].add(ident)
        if gap>86400:matches['over_day'].add(ident)
        if flag>300:matches['before_flag'].add(ident)
        bands[band].add(ident)
    daily[row['event_date'][:10]][band]+=1
    if gap>300:
        counts['over 5m '+level]+=1
        if flag>300:counts['over 5m before live flag']+=1
    if k=='2027-01-02|cobolli|rune':print('Cobolli-Rune gap in minutes:',round(gap/60,1))
assert bykey
print('AUDIT',len(switches),json.dumps(counts,sort_keys=True))

print('UNIQUE',json.dumps({k:len(v) for k,v in matches.items()},sort_keys=True))
print('BANDS',json.dumps({k:len(v) for k,v in bands.items()},sort_keys=True))
for d, c in sorted(daily.items()):
    print('DAY', d, json.dumps(c,sort_keys=True))

# Replay the release guard against the historical projections. The input is
# public. Only counts are reported from the private first-point records.
P = runpy.run_path('ten225-publish-card-state.py')
def historical():
    return {k: {'startTsSource':'bet105-switch','startTs':t,'sides':{}} for k,t in switches.items()}
current,prev=historical(),historical()
result=P['check_switches'](current,prev,[r for rs in bykey.values() for r in rs])
assert result['invalid_switch_previous']==result['invalid_switch_current']
assert set(prev)=={k for k,v in current.items() if v.get('startTs')}
print('GUARD',json.dumps(result,sort_keys=True))
distinct={}
for k in sorted(switches):
    hits=bykey.get(k,[]) or [r for i in [-1,1] for r in bykey.get(day(k[:10],i)+k[10:],[])]
    if len(hits)!=1 or not hits[0]['play_seen_at']:continue
    row=hits[0];ident=row['event_key']
    delta=seconds(row['play_seen_at'])-seconds(switches[k])
    if ident not in distinct or delta>distinct[ident][0]:distinct[ident]=(delta,row)
daily=collections.defaultdict(collections.Counter)
types=collections.Counter()
for delta,row in distinct.values():
    band='within' if delta<=300 else '5-15m' if delta<=900 else '15-60m' if delta<=3600 else '1-24h' if delta<=86400 else 'over 24h'
    daily[row['event_date'][:10]][band]+=1
    if delta>300:
        level=str(row['event_type_type']).lower()
        types[level if level in ('atp singles','challenger men singles','itf men singles','wta singles','itf women singles') else 'other']+=1
print('LEVELS',json.dumps(types,sort_keys=True))
for d,c in sorted(daily.items()):print('DISTINCT',d,json.dumps(c,sort_keys=True))
