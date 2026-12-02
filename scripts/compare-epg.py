#!/usr/bin/env python3
"""Standalone XMLTV comparison. Python 3.10+, no third-party packages."""
import argparse
import csv
import gzip
import io
import json
import hashlib
import statistics
import re
import sys
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROME = ZoneInfo('Europe/Rome')
FEEDS = {
    'epgshare01': 'https://epgshare01.online/epgshare01/epg_ripper_IT1.xml.gz',
    'open3': 'https://www.open-epg.com/files/italy3.xml.gz',
    'open8': 'https://www.open-epg.com/files/italy8.xml.gz',
    'epgitalia': 'https://www.epgitalia.tv/gzip',
    'tvit': 'https://tvit.leicaflorianrobert.dev/epg/list.xml',
    'open2': 'https://www.open-epg.com/files/italy2.xml.gz',
    'open5': 'https://www.open-epg.com/files/italy5.xml.gz',
}
LIMIT = 150 * 1024 * 1024


def norm(s):
    return ''.join(c for c in unicodedata.normalize('NFKD', s.casefold()) if c.isalnum())


def channel_key(s):
    s = re.sub(r'\.it$', '', s.strip(), flags=re.I)
    s = re.sub(r'\b(?:hd|sd)\b[ ._-]*\d*$', '', s, flags=re.I)
    return norm(s)


def stamp(s):
    m = re.fullmatch(r'(\d{14}|\d{12})\s*([+-]\d{4})?', s.strip())
    if not m:
        raise ValueError(f'Unsupported timestamp: {s}')
    fmt = '%Y%m%d%H%M%S' if len(m[1]) == 14 else '%Y%m%d%H%M'
    # XMLTV specifies UTC when timezone is absent.
    return datetime.strptime(m[1] + (m[2] or '+0000'), fmt + '%z').astimezone(ROME)


def load(name, cache, offline, snapshot=None):
    today = snapshot or datetime.now(ROME).date().isoformat()
    path = cache / today / (name + '.xml')
    if path.exists():
        data = path.read_bytes()
    else:
        if offline or snapshot:
            raise ValueError(f'No cached snapshot for {today}')
        req = urllib.request.Request(FEEDS[name], headers={'User-Agent': 'EasyMedia-EPG-Diagnostics/1.0'})
        with urllib.request.urlopen(req, timeout=45) as response:
            data = response.read(LIMIT + 1)
        if len(data) > LIMIT:
            raise ValueError('Download too large')
        if data.startswith(b'\x1f\x8b'):
            with gzip.GzipFile(fileobj=io.BytesIO(data)) as stream:
                data = stream.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise ValueError('XML too large')
    if re.search(br'<!ENTITY\s', data, re.I):
        raise ValueError('XML entity declarations rejected')
    root = ET.fromstring(data)
    if root.tag != 'tv':
        raise ValueError('Not an XMLTV document')
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(data)
        tmp.replace(path)
    return root, path


def extract(root, channel, override, start, end):
    key = channel_key(channel)
    ids = {c.get('id') for c in root.findall('channel') if key in {channel_key(s) for s in [c.get('id', ''), *(d.text or '' for d in c.findall('display-name'))]}}
    if override:
        if override not in {c.get('id') for c in root.findall('channel')}:
            raise ValueError('Unknown explicit channel ID: '+override)
        ids = {override}
    if not ids:
        raise ValueError('Channel not matched; use --list-channels or --id')
    all_rows = {i: [] for i in ids}
    invalid = Counter()
    for p in root.findall('programme'):
        i = p.get('channel')
        if i not in ids:
            continue
        try:
            a, b = stamp(p.get('start', '')), stamp(p.get('stop', ''))
            if b <= a:
                raise ValueError('Invalid interval')
        except ValueError:
            invalid[i] += 1
            continue
        titles = p.findall('title')
        title = next((t.text for t in titles if t.get('lang') in ('it', 'ita') and t.text), None) or next((t.text for t in titles if t.text), '(untitled)')
        all_rows[i].append((a, b, title))
    populated = [i for i in ids if any(a < end and b > start for a,b,t in all_rows[i])]
    if len(populated) > 1:
        raise ValueError('Ambiguous channel IDs: ' + ', '.join(sorted(populated)) + '; select --id')
    i = populated[0] if populated else sorted(ids)[0]
    rows = sorted(all_rows[i])
    selected = [r for r in rows if r[0] < end and r[1] > start]
    return i, rows, selected, invalid[i]


def title_key(title):
    # Strip only recognized trailing metadata, not arbitrary subtitles.
    pattern = r"\s*(?:\((?:19\d{2}|20\d{2}|diretta|st\.\s*\d+\s*-\s*ep\.\s*\d+)\)|1\^TV)\s*$"
    while True:
        cleaned = re.sub(pattern, '', title, flags=re.I)
        if cleaned == title:
            return norm(title)
        title = cleaned


def compare(base, other):
    # Global chronological alignment: maximize matches, then minimize
    # total boundary error. No crossing or reuse of repeated titles.
    n, m = len(base), len(other)
    dp = [[(0, 0) for _ in range(m+1)] for _ in range(n+1)]
    action = {}
    for i in range(n-1, -1, -1):
        a,b,t = base[i]
        for j in range(m-1, -1, -1):
            x,y,u = other[j]
            choices = [(dp[i+1][j], 'base'), (dp[i][j+1], 'other')]
            if title_key(t) == title_key(u) and abs((x-a).total_seconds()) <= 5400:
                count, cost = dp[i+1][j+1]
                error = abs((x-a).total_seconds()) + abs((y-b).total_seconds())
                choices.insert(0, ((count+1, cost-error), 'match'))
            dp[i][j], action[i,j] = max(choices, key=lambda v:v[0])
    i=j=0
    while i<n or j<m:
        op = action[i,j] if i<n and j<m else ('base' if i<n else 'other')
        if op == 'match':
            a,b,t=base[i]; x,y,u=other[j]
            yield t,a.isoformat(),round((x-a).total_seconds()/60,2),round((y-b).total_seconds()/60,2),'matched'
            i+=1; j+=1
        elif op == 'base':
            a,b,t=base[i]; yield t,a.isoformat(),'','','unmatched'; i+=1
        else:
            x,y,u=other[j]; yield u,x.isoformat(),'','','alternative-only'; j+=1


def quality(rows, start, end):
    cursor = start
    covered = overlap = 0
    for a,b,t in sorted(rows):
        a,b=max(a,start),min(b,end)
        if b<=a: continue
        overlap += max(0,(min(cursor,b)-a).total_seconds()/60)
        covered += max(0,(b-max(cursor,a)).total_seconds()/60)
        cursor=max(cursor,b)
    return dict(covered_minutes=round(covered,2), gap_minutes=round((end-start).total_seconds()/60-covered,2), overlap_minutes=round(overlap,2))


def observations(path, schedules, channel, date):
    with path.open(encoding='utf-8-sig', newline='') as f:
        for row in csv.DictReader(f):
            if row['channel'].casefold()!=channel.casefold() or row['date']!=date: continue
            actual=datetime.fromisoformat(date+'T'+row['actual_start']).replace(tzinfo=ROME)
            for provider, rows in schedules.items():
                candidates=sorted((abs((a-actual).total_seconds()),a,t) for a,b,t in rows if title_key(t)==title_key(row['title']) and abs((a-actual).total_seconds())<=5400)
                if candidates and (len(candidates)==1 or candidates[0][0]<candidates[1][0]):
                    _,a,t=candidates[0]
                    yield provider,row['title'],actual.isoformat(),a.isoformat(),round((a-actual).total_seconds()/60,2),'matched'
                else:
                    yield provider,row['title'],actual.isoformat(),'','','unmatched'


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--channel', default='TV8')
    p.add_argument('--date', default=datetime.now(ROME).date().isoformat())
    p.add_argument('--providers', nargs='+', choices=FEEDS, default=list(FEEDS)[:5])
    p.add_argument('--id', action='append', default=[], metavar='PROVIDER=XMLTV_ID')
    p.add_argument('--list-channels', action='store_true')
    p.add_argument('--offline', action='store_true')
    p.add_argument('--snapshot', help='Read cached download date YYYY-MM-DD (no downloads)')
    p.add_argument('--observations', type=Path, help='CSV: channel,date,title,actual_start')
    p.add_argument('--cache', type=Path, default=Path.home()/'.cache/easymedia-epg-diagnostics')
    p.add_argument('--output', type=Path, default=Path('epg-report'))
    args = p.parse_args()
    try:
        overrides = dict(s.split('=',1) for s in args.id)
        start = datetime.strptime(args.date, '%Y-%m-%d').replace(tzinfo=ROME)
    except ValueError as e:
        p.error(str(e))
    end = start + timedelta(days=1)
    args.output.mkdir(parents=True, exist_ok=True)
    schedules = {}
    metrics = {}
    failures = 0
    print(f'Channel: {args.channel} | Date: {args.date} | Europe/Rome')
    for name in dict.fromkeys(args.providers):
        try:
            root, path = load(name, args.cache, args.offline, args.snapshot)
            if args.list_channels:
                for c in root.findall('channel'):
                    print(name, c.get('id'), '|', ' / '.join(d.text or '' for d in c.findall('display-name')))
                continue
            cid, all_rows, rows, invalid = extract(root, args.channel, overrides.get(name), start, end)
            schedules[name] = rows
            metrics[name] = dict(channel_id=cid, programmes=len(rows), invalid_intervals_all_snapshot=invalid, duplicates=sum(n-1 for n in Counter(rows).values()), snapshot=str(path), sha256=hashlib.sha256(path.read_bytes()).hexdigest(), **quality(rows,start,end))
            print(f'\n{name}: {cid} | {len(rows)} programmes | snapshot {path}')
            if all_rows:
                print(f'Coverage: {all_rows[0][0].isoformat()} to {max(r[1] for r in all_rows).isoformat()}')
            print(f'Invalid intervals: {invalid}; exact duplicates: {sum(n-1 for n in Counter(rows).values())}')
            for a,b,t in rows:
                print(f'{a:%d/%m %H:%M} – {b:%d/%m %H:%M}  {t}')
            for prev, cur in zip(rows, rows[1:]):
                delta = (cur[0]-prev[1]).total_seconds()/60
                if delta:
                    print(f'  {"Gap" if delta>0 else "Overlap"}: {abs(delta):g} min at {cur[0]:%H:%M}')
        except Exception as e:
            failures += 1
            metrics[name] = {"error": str(e)}
            print(f'{name}: ERROR: {e}', file=sys.stderr)
    if args.list_channels:
        return 2 if failures else 0
    with (args.output/'schedules.csv').open('w', encoding='utf-8', newline='') as f:
        w = csv.writer(f); w.writerow(['provider','start','stop','title'])
        for name, rows in schedules.items():
            w.writerows((name,a.isoformat(),b.isoformat(),t) for a,b,t in rows)
    with (args.output/'differences.csv').open('w', encoding='utf-8', newline='') as f:
        w = csv.writer(f); w.writerow(['provider','title','reference_start','start_delta_min','stop_delta_min','status'])
        if schedules.get('epgshare01'):
            for name, rows in schedules.items():
                if name == 'epgshare01': continue
                results = list(compare(schedules['epgshare01'], rows))
                w.writerows((name,*r) for r in results)
                print(f'\n{name} vs epgshare01: {dict(Counter(r[-1] for r in results))}')
                for t,a,d,e,status in results:
                    if status != 'matched' or d or e:
                        print(f'  {t}: {status}; start {d}; end {e}')
        else:
            print('Baseline unavailable; no pairwise comparison.')
    if args.observations:
        with (args.output/'observations.csv').open('w', encoding='utf-8', newline='') as f:
            w=csv.writer(f); w.writerow(['provider','title','actual_start','scheduled_start','error_minutes','status'])
            w.writerows(observations(args.observations,schedules,args.channel,args.date))
    (args.output/'quality.json').write_text(json.dumps(metrics,indent=2),encoding='utf-8')
    print(f'\nCSV reports: {args.output.resolve()}')
    return 2 if failures else 0


if __name__ == '__main__':
    sys.exit(main())
