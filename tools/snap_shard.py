"""快照分片 v2: 用 ID 索引表精确定位, 避免 ID 不连续导致错块
================================================================
产物:
  dist/data/snap/index.json   { chunk, count, total, ids: [按升序的 id 列表] }
  dist/data/snap/N.json       { "<vid>": "<url>" }

前端: 用二分查找在 ids 里定位 vid 的序号 → 块号 = 序号 // chunk
"""
import json, os, bisect

SNAP = 'dist/data/snapshot.json'
OUTDIR = 'dist/data/snap'
CHUNK = 20000

snap = json.load(open(SNAP, encoding='utf-8'))
print(f'[*] 快照总数 {len(snap)}')

os.makedirs(OUTDIR, exist_ok=True)

# 按 video_id 升序
items = sorted(((int(k), v) for k, v in snap.items()), key=lambda x: x[0])
ids = [k for k, _ in items]

chunks = [items[i:i + CHUNK] for i in range(0, len(items), CHUNK)]
for i, ch in enumerate(chunks):
    d = {str(k): v for k, v in ch}
    json.dump(d, open(f'{OUTDIR}/{i}.json', 'w', encoding='utf-8'),
              ensure_ascii=False, separators=(',', ':'))
    print(f'  {i}.json  {len(d)} 条  {os.path.getsize(f"{OUTDIR}/{i}.json")//1024}KB')

json.dump({'chunk': CHUNK, 'count': len(chunks), 'total': len(snap), 'ids': ids},
          open(f'{OUTDIR}/index.json', 'w', encoding='utf-8'),
          ensure_ascii=False, separators=(',', ':'))

# 修正前端: 加 ids 索引时用二分
print(f'\n[+] 共 {len(chunks)} 片')
print(f'[+] index.json 含 {len(ids)} 个 id (供二分查找)')

# 自检
if ids:
    for probe in [ids[0], ids[len(ids) // 2], ids[-1]]:
        pos = bisect.bisect_left(ids, probe)
        ci = pos // CHUNK
        ok = str(probe) in json.load(open(f'{OUTDIR}/{ci}.json', encoding='utf-8'))
        print(f'  自检 id={probe} -> 块{ci} 命中={ok}')
