"""
增量同步工具 (sync.py)
======================
用法:
    python sync.py               # 全自动: 检测新增 → 拉取 → 重建 → 提示推送
    python sync.py --check       # 只检测有多少新增, 不下载
    python sync.py --push        # 同步后自动推送到 GitHub

原理:
    源站 video_id 自增, 本地记录最大 id (catalog/state.json)
    从 page 1 往后翻, 直到遇到的 video_id 都已存在 => 停止
    这样增量同步通常只需拉 1-3 页
"""
import requests, json, base64, os, sys, time
from Crypto.Cipher import AES
from Crypto.Util.Padding import unpad

API = 'https://api.yueseglobal.com/'
K = b'LqzCOd16vnYhOHTz'
H = {'User-Agent': 'okhttp/4.9.3', 'Accept': 'application/json',
     'Content-Type': 'application/x-www-form-urlencoded'}
CAT = 'catalog'
STATE = f'{CAT}/state.json'
BATCH = 100


def dec(c):
    if isinstance(c, dict) and c.get('encrypt') == 1:
        try:
            return json.loads(unpad(AES.new(K, AES.MODE_CBC, K).decrypt(
                base64.b64decode(c['encryptData'])), 16))
        except Exception:
            return None
    return c


def api(path, data):
    for _ in range(3):
        try:
            j = requests.post(API + path, headers=H, data=data, timeout=25).json()
            return dec(j.get('content')), j.get('error'), j.get('message')
        except Exception:
            time.sleep(1)
    return None, -1, 'network'


def load_local():
    if not os.path.exists(f'{CAT}/videos.json'):
        return [], set()
    v = json.load(open(f'{CAT}/videos.json', encoding='utf-8'))
    return v, set(str(x['video_id']) for x in v)


def save_state(d):
    os.makedirs(CAT, exist_ok=True)
    json.dump(d, open(STATE, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


def check():
    """返回源站总数与本地总数"""
    c, e, m = api('videos/index', {'page': 1, 'size': 1, 'sort': 'post_date'})
    total = (c or {}).get('total') or 0
    vids, known = load_local()
    return total, len(known), vids, known


def fetch_new(max_pages=30):
    """从 page 1 往后拉, 遇到全是已存在的就停"""
    vids, known = load_local()
    if not known:
        print('[!] 本地无数据, 请先跑 export_catalog.py')
        return []
    max_id = max(int(x) for x in known)

    new_items = []
    dup_pages = 0
    page = 1
    t0 = time.time()
    while page <= max_pages:
        c, e, m = api('videos/index', {'page': page, 'size': BATCH, 'sort': 'post_date'})
        rows = (c or {}).get('data') or []
        if not rows:
            break
        fresh = [r for r in rows if str(r.get('video_id')) not in known]
        if fresh:
            new_items.extend(fresh)
            dup_pages = 0
            print(f'   page {page}: +{len(fresh)} 新增 (累计 {len(new_items)})', flush=True)
        else:
            dup_pages += 1
            print(f'   page {page}: 0 新增', flush=True)
            if dup_pages >= 1:
                print('   已追平本地数据, 停止', flush=True)
                break
        page += 1
    print(f'[*] 新增 {len(new_items)} 条 / {time.time()-t0:.0f}s')

    # 转成本地格式
    out = []
    for r in new_items:
        vid = r.get('video_id')
        if not vid:
            continue
        out.append({
            'video_id': vid,
            'title': r.get('title', ''),
            'duration': r.get('duration', 0),
            'video_img': r.get('video_img', ''),
            'is_hd': r.get('is_hd', 0),
            'rating': r.get('rating', 0),
        })
    return out




def fetch_full(max_pages=2000):
    """全量重扫, 可发现删除与修改"""
    vids, known = load_local()
    by_id = {str(x['video_id']): x for x in vids}
    seen = set()
    changed = []
    deleted = []
    page = 1
    t0 = time.time()
    while page <= max_pages:
        c, e, m = api('videos/index', {'page': page, 'size': BATCH, 'sort': 'post_date'})
        rows = (c or {}).get('data') or []
        if not rows:
            break
        for r in rows:
            vid = str(r.get('video_id'))
            if not vid:
                continue
            seen.add(vid)
            old = by_id.get(vid)
            if not old:
                changed.append({
                    'video_id': r['video_id'], 'title': r.get('title', ''),
                    'duration': r.get('duration', 0), 'video_img': r.get('video_img', ''),
                    'is_hd': r.get('is_hd', 0), 'rating': r.get('rating', 0)})
            elif old.get('title') != r.get('title'):
                old['title'] = r.get('title', '')
                changed.append(old)
        if page % 200 == 0:
            print(f'   page {page} 已扫 {len(seen)} / 变更 {len(changed)}', flush=True)
        if page >= ((c or {}).get('last_page') or page):
            break
        page += 1
    deleted = [k for k in by_id if k not in seen]
    print(f'[*] 全量扫描完成: 变更/新增 {len(changed)}, 源站已删除 {len(deleted)} / {time.time()-t0:.0f}s')
    if deleted:
        keep = [v for v in vids if str(v['video_id']) not in set(deleted)]
        json.dump(keep, open(f'{CAT}/videos.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        print(f'[*] 已移除 {len(deleted)} 条失效记录')
    return changed

def verify_titles(new_items, vids):
    """检查是否有老视频标题被改(可选, 默认不做以省时间)"""
    by_id = {str(x['video_id']): x for x in vids}
    changed = 0
    for n in new_items:
        old = by_id.get(str(n['video_id']))
        if old and old.get('title') != n.get('title'):
            changed += 1
    return changed


def merge(new_items):
    """合并写入 catalog/videos.json"""
    vids, known = load_local()
    added = 0
    for n in new_items:
        if str(n['video_id']) not in known:
            vids.append(n)
            known.add(str(n['video_id']))
            added += 1
    json.dump(vids, open(f'{CAT}/videos.json', 'w', encoding='utf-8'),
              ensure_ascii=False, indent=1)
    print(f'[*] 已合并, 本地总条数 {len(vids)} (+{added})')
    save_state({
        'last_sync': time.strftime('%Y-%m-%d %H:%M:%S'),
        'total': len(vids),
        'max_id': max(int(x['video_id']) for x in vids),
    })
    return added


def main():
    do_check_only = '--check' in sys.argv
    do_push = '--push' in sys.argv

    print('=' * 50)
    print(' 月色视频 · 增量同步')
    print('=' * 50)

    total, local, vids, known = check()
    print(f'源站总数: {total:,}')
    print(f'本地总数: {local:,}')
    diff = total - local
    if diff <= 0:
        print('\n[✓] 已是最新')
        # 若 dist 产物缺失(如云端首次运行), 仍需重建
        need_build = not os.path.exists('dist/data/index.json') or \
                     not os.path.exists('dist/data/taxonomy.json')
        if need_build:
            print('[*] 检测到产物缺失, 开始重建...')
            os.system('python rebuild_data.py')
            os.system('python build_taxonomy.py')
            os.system('python build_recent.py')
            print('[*] 生成每日更新列表...')
            os.system('python build_daily.py')
        if do_push:
            os.system('python gh_push.py')
        return
    print(f'待同步:   {diff:,} 条\n')

    if do_check_only:
        return

    if '--full' in sys.argv:
        print('[*] 全量对账模式 (约 6 分钟)')
        new_items = fetch_full()
    else:
        new_items = fetch_new()
    if not new_items:
        print('\n[!] 未拉到新数据(可能被限流, 稍后重试)')
        return

    merge(new_items)

    # 记录时间轴节点(用于推算发布时间)
    print('\n[*] 更新时间轴...')
    import subprocess as sp
    ids = [int(x['video_id']) for x in json.load(open(f'{CAT}/videos.json', encoding='utf-8'))]
    sp.run(['python', 'timeline.py'], check=False)
    import timeline as TL
    TL.record(max(ids), len(ids))
    print(f'    记录节点 max_id={max(ids)} total={len(ids)}')

    print('\n[*] 重建数据分片...')
    os.system('python rebuild_data.py')
    print('\n[*] 重建分类索引...')
    os.system('python build_taxonomy.py')
    print('\n[*] 重建最近更新...')
    os.system('python build_recent.py')
    print('\n[*] 生成每日更新列表...')
    os.system('python build_daily.py')

    if do_push:
        print('\n[*] 推送到 GitHub...')
        os.system('python gh_push.py')
    else:
        print('\n[✓] 本地已更新, 执行 python sync.py --push 或 python gh_push.py 发布')


if __name__ == '__main__':
    main()
