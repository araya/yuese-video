"""播放地址快照: 提前保存 m3u8 地址, 抗 API 失效
================================================================
原理: switch_line 返回的 m3u8 地址实测不校验签名(k/t 参数可去),
      CDN 上文件本身不删除就能一直播。
      提前批量抓取 → 存成静态 JSON → API 挂了也能从快照取。

用法:
  python snapshot.py --top 5000    # 抓前 5000 部(按 ID 降序)
  python snapshot.py --all         # 全量 17 万(约 6 小时)
输出: dist/data/snapshot.json
"""
import requests, json, base64, time, os, sys, threading, queue
from Crypto.Cipher import AES
from Crypto.Util.Padding import unpad

API = 'https://api.yueseglobal.com/'
K = b'LqzCOd16vnYhOHTz'
H = {'User-Agent': 'okhttp/4.9.3', 'Accept': 'application/json',
     'Content-Type': 'application/x-www-form-urlencoded'}
OUT = 'dist/data/snapshot.json'


def dec(c):
    if isinstance(c, dict) and c.get('encrypt') == 1:
        try:
            return json.loads(unpad(AES.new(K, AES.MODE_CBC, K).decrypt(
                base64.b64decode(c['encryptData'])), 16))
        except Exception:
            return None
    return c


def api(p, d, retry=3):
    for _ in range(retry):
        try:
            j = requests.post(API + p, headers=H, data=d, timeout=20).json()
            return dec(j.get('content')), j.get('error'), j.get('message')
        except Exception:
            time.sleep(0.8)
    return None, -1, 'fail'


def clean_url(u):
    """去掉签名参数(k/t), 保留纯净 m3u8 地址"""
    if not u:
        return None
    if '?' in u:
        u = u.split('?')[0]
    return u


def main():
    ids = []
    if '--all' in sys.argv:
        v = json.load(open('catalog/videos.json', encoding='utf-8'))
        v.sort(key=lambda x: -int(x['video_id']))
        ids = [x['video_id'] for x in v]
    else:
        n = 5000
        for i, a in enumerate(sys.argv):
            if a == '--top':
                n = int(sys.argv[i + 1])
        v = json.load(open('catalog/videos.json', encoding='utf-8'))
        v.sort(key=lambda x: -int(x['video_id']))
        ids = [x['video_id'] for x in v[:n]]

    print(f'[*] 目标 {len(ids)} 部')

    # 断点续跑
    snap = {}
    if os.path.exists(OUT):
        try:
            snap = json.load(open(OUT, encoding='utf-8'))
            print(f'[*] 已有 {len(snap)} 条, 继续补')
        except Exception:
            snap = {}

    todo = [i for i in ids if str(i) not in snap]
    print(f'[*] 待抓 {len(todo)} 部')

    lock = threading.Lock()
    q = queue.Queue()
    for i in todo:
        q.put(i)
    done = [0]
    fail = [0]
    t0 = time.time()

    def worker():
        s = requests.Session()
        s.headers.update(H)
        while True:
            try:
                vid = q.get_nowait()
            except queue.Empty:
                return
            url = None
            # 尝试线路 0
            try:
                c, e, m = None, -1, ''
                try:
                    j = s.post(API + 'videos/switch_line',
                               data={'video_id': vid, 'line_idx': 0}, timeout=15).json()
                    c = dec(j.get('content'))
                except Exception:
                    pass
                url = (c or {}).get('video_url') if isinstance(c, dict) else None
                if not url:
                    try:
                        j = s.post(API + 'videos/switch_line',
                                   data={'video_id': vid, 'line_idx': 1}, timeout=15).json()
                        c = dec(j.get('content'))
                        url = (c or {}).get('video_url') if isinstance(c, dict) else None
                    except Exception:
                        pass
            except Exception:
                pass

            with lock:
                if url:
                    snap[str(vid)] = clean_url(url)
                else:
                    fail[0] += 1
                done[0] += 1
                if done[0] % 200 == 0:
                    el = time.time() - t0
                    rate = done[0] / el
                    eta = (len(todo) - done[0]) / rate / 60 if rate else 0
                    print(f'    {done[0]}/{len(todo)} {rate:.1f}/s 失败{fail[0]} ETA {eta:.0f}min', flush=True)
                    os.makedirs('dist/data', exist_ok=True)
                    json.dump(snap, open(OUT, 'w', encoding='utf-8'),
                              ensure_ascii=False, separators=(',', ':'))

    ths = [threading.Thread(target=worker, daemon=True) for _ in range(20)]
    t_start = time.time()
    [t.start() for t in ths]
    [t.join() for t in ths]

    os.makedirs('dist/data', exist_ok=True)
    json.dump(snap, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    sz = os.path.getsize(OUT) / 1024 / 1024
    print(f'\n[+] 完成 {len(snap)} 条, 失败 {fail[0]}, 耗时 {(time.time()-t_start)/60:.1f} 分钟')
    print(f'[+] 文件 {OUT}  {sz:.1f} MB')

    # 抽检
    sample = list(snap.items())[:3]
    print('\n[抽检]')
    for k, v in sample:
        print(f'  {k}: {v[:90]}')


if __name__ == '__main__':
    main()
