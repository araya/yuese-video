"""
构建时间轴 (timeline.json)
=========================
源站没有 post_date, 所以用两种方式推断:

A. 精确方案(推荐, 越用越准):
   每次 sync 记录 {time, max_id, total}
   同一个 ID 区间的视频 ≈ 该时间段发布

B. 初始回填:
   用"最近 N 天"的近似: 假设站点稳定更新, 按 ID 区间线性均摊
   看 site 从 1 到 max_id 跨越的时间(用最新/最老的同步时间或运营号注册时间估)

输出: catalog/timeline.json
    [{ "max_id": 179787, "time": "2026-11-28 16:05:00", "total": 170146 }, ...]
      按 max_id 升序
"""
import json, os, time

CAT = 'catalog'
TL = f'{CAT}/timeline.json'
ST = f'{CAT}/state.json'


def load():
    if os.path.exists(TL):
        try:
            return json.load(open(TL, encoding='utf-8'))
        except Exception:
            pass
    return []


def record(max_id, total, ts=None):
    tl = load()
    ts = ts or time.strftime('%Y-%m-%d %H:%M:%S')
    # 同一 max_id 不重复记
    if tl and tl[-1].get('max_id') == max_id:
        return tl
    tl.append({'max_id': int(max_id), 'total': int(total), 'time': ts})
    tl.sort(key=lambda x: x['max_id'])
    json.dump(tl, open(TL, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    return tl


def bootstrap():
    """首次运行: 用运营号注册时间作为起点估算"""
    tl = load()
    if tl:
        return tl
    if not os.path.exists(f'{CAT}/videos.json'):
        return []
    v = json.load(open(f'{CAT}/videos.json', encoding='utf-8'))
    mx = max(int(x['video_id']) for x in v)
    # 站点上线时间参考: user_id=1 的 Admin 注册 2026-01-16
    start = '2026-01-16 11:01:57'
    now = time.strftime('%Y-%m-%d %H:%M:%S')
    tl = [
        {'max_id': 1, 'total': 1, 'time': start},
        {'max_id': int(mx), 'total': len(v), 'time': now},
    ]
    json.dump(tl, open(TL, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'[+] 时间轴初始化: {start} (id=1) -> {now} (id={mx})')
    return tl


def estimate(vid, tl):
    """根据时间轴, 估算某 video_id 的发布时间(取区间中位)"""
    if not tl:
        return None
    for i in range(len(tl) - 1):
        a, b = tl[i], tl[i + 1]
        if a['max_id'] <= vid <= b['max_id']:
            import datetime
            ta = datetime.datetime.strptime(a['time'], '%Y-%m-%d %H:%M:%S')
            tb = datetime.datetime.strptime(b['time'], '%Y-%m-%d %H:%M:%S')
            span = (b['max_id'] - a['max_id']) or 1
            ratio = (vid - a['max_id']) / span
            t = ta + (tb - ta) * ratio
            return t.strftime('%Y-%m-%d %H:%M:%S')
    last = tl[-1]
    if vid > last['max_id']:
        return last['time']
    return tl[0]['time']


if __name__ == '__main__':
    tl = bootstrap()
    print('时间轴节点:')
    for x in tl:
        print(f"  id<={x['max_id']:<8} {x['time']}  累计 {x['total']}")
    if len(tl) >= 2:
        print('\n估算示例:')
        for vid in [179787, 179000, 170000, 100000, 50000, 10000]:
            print(f'  id={vid:<8} ≈ {estimate(vid, tl)}')
