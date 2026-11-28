"""
智能分类: 从标题关键词自动打标签 + AI 类单独成区
================================================
因分类接口不生效, 改用标题语义分类, 覆盖度更高且可控。
输出 dist/data/taxonomy.json:
  {
    "ai":      [videoIdx...],      # AI 换脸/AI 生成/换脸明星
    "anime":   [...],              # 动漫/3D/卡通
    "cg":      [...],              # 3D/CG
    "cn":      [...],              # 国产
    "jp":      [...],              # 日本(有码/无码/番号)
    "west":    [...],              # 欧美
    "selfie":  [...],              # 自拍/偷拍/泄密
    "chat":    [...],              # 吃瓜/黑料/热点
    "av":      [...],              # 片商/番号
    "amateur": [...],              # 素人/业余
    ...
  }
idx 为 videos.json 中的下标(已按 id 降序)
"""
import json, re, os

SRC = 'catalog/videos.json'
DST = 'dist/data/taxonomy.json'

videos = json.load(open(SRC, encoding='utf-8'))
videos.sort(key=lambda x: -int(x['video_id']))
print('视频总数', len(videos))

# 分类规则: (key, 显示名, 正则)
RULES = [
    ('ai', 'AI 换脸 · AI 生成',
     r'(?i)\bai\b|换脸|deepfake|deep\s*fake|ai生成|ai绘|ai画|ai制作|'
     r'虚拟人|合成脸|明星脸|ai换|复刻脸|一键换|ai视频|ai作品|unpai'),

    ('anime', '动漫 · 二次元',
     r'动漫|动画|二次元|卡通|里番|番剧|漫画|同人|2d动画|anime|hentai|'
     r'里区|みこ|エロアニメ'),

    ('cg3d', '3D · CG',
     r'(?i)\b3d\b|\bcg\b|3dcg|建模|渲染|虚拟主播|vtuber|blender|'
     r'3d动画|3d作品|maya'),

    ('cn', '国产 · 中文',
     r'国产|中文|中字|中文字幕|国产传媒|麻豆|天美|精东|星空无限|果冻|'
     r'皇家华人|扣扣传媒|大象传媒|兔子先生|91制片|蜜桃|swag|爱妃'),

    ('jp', '日本 · 番号',
     r'(?i)ssis|midv|ssni|apns|apak|jur-|cawd|pppe|fsdss|adn-|prdp|'
     r'mide|sone|ipx|snis|abp|hnm|dass|abw|meyd|jul-|'
     r'日本|日韩|东京热|无码|有码|骑兵|步兵'),

    ('west', '欧美',
     r'(?i)欧美|洋妞|白种|blacked|brazzers|realitykings|onlyfans|'
     r'latina|ebony|milf|teen|amateur.*euro|欧洲|美国|英国|法国|德国'),

    ('selfie', '自拍 · 偷拍 · 泄密',
     r'自拍|偷拍|泄密|流出|偷情|酒店|车内|车震|地铁|厕所|裙底|'
     r'针孔|监控|偷录|私拍|约啪|野战|户外'),

    ('gossip', '吃瓜 · 黑料 · 热点',
     r'吃瓜|黑料|热点|网红|爆料|曝光|热搜|大瓜|翻车|出轨|小三|'
     r'原配|撕逼|明星|主播翻车'),

    ('amateur', '素人 · 业余',
     r'素人|业余|真实|学生|大学生|高中生|校花|学妹|学姐|新人|'
     r'第一次|初下海|素颜'),

    ('pro', '制片厂 · 专业',
     r'制片|出品|传媒|影业|公司|工作室|系列|合集|精选|第\d+[集弹]'),

    ('hd', '高清 · 4K',
     r'(?i)4k|1080p|720p|高清|超清|蓝光|hd|fhd|原画'),

    ('long', '长片 · 30分+', None),   # 按时长
    ('short', '短片 · 5分内', None),  # 按时长
]

out = {}
for key, name, pat in RULES:
    out[key] = {'name': name, 'idx': []}

rx = {k: re.compile(p) for k, n, p in RULES if p}

for i, v in enumerate(videos):
    t = v.get('title', '')
    d = int(v.get('duration') or 0)
    for key, name, pat in RULES:
        if pat is None:
            continue
        if rx[key].search(t):
            out[key]['idx'].append(i)
    if d >= 1800:
        out['long']['idx'].append(i)
    if 0 < d <= 300:
        out['short']['idx'].append(i)

for k, v in out.items():
    print(f'  {k:>8} {v["name"]:<18} {len(v["idx"]):>6}')

os.makedirs('dist/data', exist_ok=True)
json.dump(out, open(DST, 'w', encoding='utf-8'), ensure_ascii=False,
          separators=(',', ':'))
print('已写', DST, os.path.getsize(DST) // 1024, 'KB')
