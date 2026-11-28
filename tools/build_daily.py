"""
生成每日更新列表 (daily.json)
=============================
输出两份产物:
  dist/data/daily.json    每日分组完整列表(供前端「最近更新」用)
  dist/data/daily.md      纯文本清单(可直接分享/存档)

分组规则:
  以 video_id 反推日期(基于 timeline.json 时间轴)
  每个日期保留最多 300 条(够看了, 控制体积)
"""
import json, os, datetime
from collections import OrderedDict

CAT = 'catalog'
DST = 'dist/data'
MAX_PER_DAY = 120
FULL_LIST_DAYS = 90   # 只有最近 90 天带完整条目

videos = json.load(open(f'{CAT}/videos.json', encoding='utf-8'))
videos.sort(key=lambda x: -int(x['video_id']))

tl = json.load(open(f'{CAT}/timeline.json', encoding='utf-8'))


def est_date(vid):
    """根据时间轴线性插值推算日期"""
    if not tl:
        return '未知'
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


def fmt_dur(s):
    s = int(s or 0)
    h, m = s // 3600, (s % 3600) // 60
    return f'{h}:{m:02d}:{s % 60:02d}' if h else f'{m}:{s % 60:02d}'


# ---------- 按日期分组 ----------
bydate = OrderedDict()
for v in videos:
    vid = int(v['video_id'])
    d = est_date(vid)
    bydate.setdefault(d, []).append(v)

days = sorted(bydate.keys(), reverse=True)

groups = []
for d in days:
    items = bydate[d]
    idx = len(groups)
    g = {'date': d, 'count': len(items)}
    if idx < FULL_LIST_DAYS:
        g['items'] = [{
            'i': v['video_id'],
            't': v.get('title', ''),
            'd': v.get('duration', 0),
            'h': v.get('is_hd', 0),
            'g': (v.get('video_img') or '').replace(
                'https://tp.fdhxwp.com/contents/', '').split('/contents/')[-1],
        } for v in items[:MAX_PER_DAY]]
    groups.append(g)

json.dump(groups, open(f'{DST}/daily.json', 'w', encoding='utf-8'),
          ensure_ascii=False, separators=(',', ':'))
print(f'[+] daily.json  {len(groups)} 天 / {os.path.getsize(f"{DST}/daily.json")//1024} KB')

# ---------- 生成 Markdown 清单(最近 14 天) ----------
lines = ['# 月色视频 · 每日更新清单', '']
lines.append(f'> 统计时间：{datetime.datetime.now().strftime("%Y-%m-%d %H:%M")}')
lines.append(f'> 总视频数：{len(videos):,}')
lines.append('')
lines.append('---')
lines.append('')

FULL_DAYS = 14
for i, g in enumerate(groups[:FULL_DAYS]):
    lines.append(f'## {g["date"]}　新增 {g["count"]} 部')
    lines.append('')
    for v in g['items'][:60]:
        dur = fmt_dur(v['d'])
        hd = ' `HD`' if v['h'] else ''
        lines.append(f'- `{v["i"]}`　{dur}　{v["t"][:70]}{hd}')
    if g['count'] > 60:
        lines.append(f'- …… 其余 {g["count"] - 60} 部见网站')
    lines.append('')

if len(groups) > FULL_DAYS:
    lines.append('---')
    lines.append('')
    lines.append('## 更早的记录')
    lines.append('')
    lines.append('| 日期 | 数量 |')
    lines.append('|------|------|')
    for g in groups[FULL_DAYS:]:
        lines.append(f'| {g["date"]} | {g["count"]} |')
    lines.append('')

lines.append('---')
lines.append('')
lines.append('数据来源为自动同步，日期由视频 ID 顺序推算，可能有±1天误差。')

open(f'{DST}/daily.md', 'w', encoding='utf-8').write('\n'.join(lines))
print(f'[+] daily.md  {os.path.getsize(f"{DST}/daily.md")//1024} KB')

# ---------- 摘要统计 ----------
print('\n[统计]')
print(f'  总天数: {len(groups)}')
print(f'  日均  : {sum(g["count"] for g in groups) // len(groups)} 部')
print('\n  最近 7 天:')
for g in groups[:7]:
    bar = '█' * min(40, g['count'] // 20)
    print(f'    {g["date"]}  {g["count"]:>4}  {bar}')
