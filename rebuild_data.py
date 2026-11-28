"""
重建数据分片: 加入封面图路径 + 分类索引映射
============================================
封面图字段: 从 video_img 提取相对路径(去掉 CDN 前缀), 前端按当前可用线路拼接
  img: "videos_screenshots/179000/179440/320x180/1.jpg.aes"
"""
import json, os, re

SRC = 'catalog/videos.json'
DST = 'dist/data'
os.makedirs(DST, exist_ok=True)

videos = json.load(open(SRC, encoding='utf-8'))
videos.sort(key=lambda x: -int(x['video_id']))
print('总数', len(videos))

IMG_RE = re.compile(r'https?://[^/]+/contents/(.+)$')

slim = []
for v in videos:
    img = v.get('video_img') or ''
    m = IMG_RE.search(img)
    rel = m.group(1) if m else ''
    slim.append({
        'i': v['video_id'],
        't': v.get('title', ''),
        'd': v.get('duration', 0),
        'h': v.get('is_hd', 0),
        'g': rel,          # 图片相对路径
    })

CHUNK = 2000
chunks = [slim[i:i + CHUNK] for i in range(0, len(slim), CHUNK)]
for i, ch in enumerate(chunks):
    json.dump(ch, open(f'{DST}/{i}.json', 'w', encoding='utf-8'),
              ensure_ascii=False, separators=(',', ':'))
print('分片', len(chunks), '个')

json.dump({'chunks': len(chunks), 'chunk_size': CHUNK, 'total': len(slim)},
          open(f'{DST}/index.json', 'w', encoding='utf-8'), ensure_ascii=False)

tot = sum(os.path.getsize(f'{DST}/{i}.json') for i in range(len(chunks)))
print('数据总大小 %.1f MB' % (tot / 1024 / 1024))
