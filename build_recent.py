"""给站点加「最近更新」+ 时间轴数据"""
import json, os, time

CAT = 'catalog'
DST = 'dist/data'

# ---------- 1. 生成带时间的视频数据 ----------
videos = json.load(open(f'{CAT}/videos.json', encoding='utf-8'))
videos.sort(key=lambda x: -int(x['video_id']))

tl = json.load(open(f'{CAT}/timeline.json', encoding='utf-8'))


def estimate(vid):
    import datetime
    if not tl:
        return None
    for i in range(len(tl) - 1):
        a, b = tl[i], tl[i + 1]
        if a['max_id'] <= vid <= b['max_id']:
            ta = datetime.datetime.strptime(a['time'], '%Y-%m-%d %H:%M:%S')
            tb = datetime.datetime.strptime(b['time'], '%Y-%m-%d %H:%M:%S')
            span = (b['max_id'] - a['max_id']) or 1
            ratio = (vid - a['max_id']) / span
            return (ta + (tb - ta) * ratio).strftime('%Y-%m-%d')
    if vid > tl[-1]['max_id']:
        return tl[-1]['time'][:10]
    return tl[0]['time'][:10]


# 只给最新 20000 条算时间(其余用不到), 减小体积
RECENT = 20000
slim = []
for i, v in enumerate(videos):
    item = {'i': v['video_id'], 't': v.get('title', ''), 'd': v.get('duration', 0),
            'h': v.get('is_hd', 0), 'g': v.get('video_img', '')}
    if i < RECENT:
        item['p'] = estimate(int(v['video_id']))     # publish date
    slim.append(item)

# 重写 img 路径
import re
IMG_RE = re.compile(r'https?://[^/]+/contents/(.+)$')
for x in slim:
    m = IMG_RE.search(x['g'] or '')
    x['g'] = m.group(1) if m else ''

CHUNK = 2000
chunks = [slim[i:i + CHUNK] for i in range(0, len(slim), CHUNK)]
for i, ch in enumerate(chunks):
    json.dump(ch, open(f'{DST}/{i}.json', 'w', encoding='utf-8'),
              ensure_ascii=False, separators=(',', ':'))
print(f'分片 {len(chunks)} 个, 前 {RECENT} 条带日期')

json.dump({'chunks': len(chunks), 'chunk_size': CHUNK, 'total': len(slim),
           'recent': min(RECENT, len(slim))},
          open(f'{DST}/index.json', 'w', encoding='utf-8'), ensure_ascii=False)

# ---------- 2. 生成「最近更新」专用数据(按日期分组) ----------
from collections import OrderedDict
bydate = OrderedDict()
for x in slim[:RECENT]:
    d = x.get('p') or '未知'
    bydate.setdefault(d, []).append(x)

groups = []
for d in sorted(bydate.keys(), reverse=True)[:30]:
    items = bydate[d]
    groups.append({'date': d, 'count': len(items),
                   'items': [{'i': x['i'], 't': x['t'], 'd': x['d'],
                              'h': x['h'], 'g': x['g']} for x in items[:200]]})
json.dump(groups, open(f'{DST}/recent.json', 'w', encoding='utf-8'),
          ensure_ascii=False, separators=(',', ':'))
print(f'最近更新: {len(groups)} 天')
for g in groups[:7]:
    print(f"  {g['date']}  {g['count']} 部")

print('完成')
