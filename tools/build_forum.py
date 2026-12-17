# -*- coding: utf-8 -*-
"""
build_forum.py — 把论坛体 txt 解析成楼层结构，输出 forum_data.json，
供 import_forum.jsx 在 InDesign 中自动排版。

用法：
    python build_forum.py 内容.txt -o output
    python build_forum.py 内容.txt -c config.json -o output   # 自定义时间/占位用户名

支持两种原文：
1) 论坛模式（自动识别）：原文里已有 "#1L" "#2L" 这样的楼层标记
   - 开头的 "*" 说明行自动忽略；"标题：xxx" 作为帖子标题
   - "#NL" 之前的正文自动归为楼主层
   - "回复#7L" 解析为对 7 楼的回复引用
   - "-----------附件-------------" 到 "-----" 之间的内容作为引用块
   - "-------管理员已锁定-------" 作为结尾锁定提示
   - 用户名/头像暂用占位（彩色圆形 + 占位用户名）
2) 小说模式（mode=chapter/blank/paragraph）：按章节/空行/段落自动切楼
"""
import argparse
import datetime
import json
import random
import re
from pathlib import Path

CHAPTER_RE = re.compile(
    r"^\s*(第\s*[0-9零一二三四五六七八九十百千两]+\s*[章节回].*|Chapter\s*\d+.*)\s*$",
    re.IGNORECASE,
)
REPLY_RE = re.compile(r"^\s*(@[^，。@\s]+|回复|>>)\s*")

# ---- 论坛体标记 ----
FLOOR_RE = re.compile(r"^\s*#\s*(\d+)\s*L\s*(?:[（(]\s*([^）)]+)\s*[）)])?\s*$", re.IGNORECASE)
REPLY_MARK_RE = re.compile(r"^\s*回复\s*#\s*(\d+)\s*L\s*[：:，,]?\s*(.*)$")
TITLE_RE = re.compile(r"^\s*标题\s*[：:]\s*(.+?)\s*$")
ATTACH_START_RE = re.compile(r"^\s*-{2,}\s*附件\s*-{2,}\s*$")
LOCK_RE = re.compile(r"^\s*-{2,}\s*管理员已锁定\s*-{2,}\s*$")
RULE_RE = re.compile(r"^\s*-{5,}\s*$")

PALETTE = [
    "#3B6EA5", "#C65A3B", "#4E9A6C", "#8E6FB0", "#C29B3C", "#7A7A7A",
    "#2F8F9D", "#A64B6A", "#5B7F3A", "#8C6D46", "#B0578D", "#4C6FA8",
]

DEFAULT_CONFIG = {
    "mode": "auto",             # auto=自动识别论坛体 | chapter | blank | paragraph
    "paras_per_post": 5,
    "reply_ratio": 0.3,
    "start_time": "2026-12-08 21:00",
    "minutes_min": 1,
    "minutes_max": 9,
    "thread_title": "论坛体同人文",
    "seed": 42,
    "user_prefix": "用户",
    "user_count": 12,
    "users": [],
}


def read_text(path):
    for enc in ("utf-8-sig", "utf-8", "gb18030"):
        try:
            text = path.read_text(encoding=enc)
            return text.replace("\u00a0", " ")  # 不间断空格统一为普通空格
        except UnicodeDecodeError:
            continue
    raise SystemExit(f"无法识别文件编码：{path}")


def load_config(path):
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    if path and path.exists():
        with open(path, encoding="utf-8") as f:
            cfg.update(json.load(f))
    elif path:
        raise SystemExit(f"配置文件不存在：{path}")
    return cfg


# ---------------------------------------------------------------- 论坛体解析
def split_blocks(lines):
    """按空行把行切成段落块（块内多行合并成一段）。"""
    blocks, buf = [], []
    for line in lines:
        s = line.strip()
        if s:
            buf.append(s)
        elif buf:
            blocks.append("".join(buf))
            buf = []
    if buf:
        blocks.append("".join(buf))
    return blocks


def is_forum_thread(text):
    return len(re.findall(r"^\s*#\s*\d+\s*L\s*(?:[（(][^）)]*[）)])?\s*$", text, re.MULTILINE)) >= 3


def parse_forum_thread(text):
    """解析已带 #NL 标记的论坛体原文。返回 {title, op, floors, lockNotice, warnings}"""
    lines = text.splitlines()
    title = None
    lock_notice = None
    floors = []          # [{label, role, replyToLabel, blocks, quote}]
    current = {"label": "楼主", "role": None, "lines": [], "replyToLabel": None, "quote": None}
    started = False
    in_attach = False

    def flush():
        blocks = split_blocks(current["lines"])
        reply_to = current["replyToLabel"]
        if blocks and reply_to is None:
            m = REPLY_MARK_RE.match(blocks[0])
            if m:
                reply_to = f"{m.group(1)}L"
                first_rest = m.group(2).strip()
                blocks = ([first_rest] if first_rest else []) + blocks[1:]
        floors.append({
            "label": current["label"],
            "role": current["role"],
            "replyToLabel": reply_to,
            "blocks": blocks,
            "quote": current["quote"],
        })
        current["lines"] = []
        current["replyToLabel"] = None
        current["quote"] = None

    for raw in lines:
        line = raw.strip()
        m_floor = FLOOR_RE.match(line)
        if m_floor:
            if started or current["lines"] or current["quote"]:
                flush()
            started = True
            current["label"] = f"{m_floor.group(1)}L"
            current["role"] = m_floor.group(2)
            continue
        if LOCK_RE.match(line):
            lock_notice = "管理员已锁定"
            continue
        if ATTACH_START_RE.match(line):
            in_attach = True
            current["quote"] = []
            continue
        if in_attach and RULE_RE.match(line):
            in_attach = False
            continue
        if RULE_RE.match(line):
            continue
        if not started:
            # 台头区：标题、作者说明（* 开头）等
            m_title = TITLE_RE.match(line)
            if m_title:
                title = m_title.group(1)
            elif line.startswith("*"):
                continue
            else:
                # 无 "#1L" 时的正文归入楼主；空行作为段落分隔保留
                current["lines"].append(line)
            continue
        if not line:
            current["lines"].append("")
            continue
        (current["quote"] if in_attach else current["lines"]).append(line)

    if started:
        flush()
    elif current["lines"]:
        title = title or "论坛体同人文"
        flush()

    return {"title": title, "floors": floors, "lockNotice": lock_notice}


# ---------------------------------------------------------------- 小说体解析
def split_paragraphs(text):
    return [l.strip() for l in text.splitlines() if l.strip()]


def split_into_chapters(text, mode):
    if mode == "paragraph":
        return [(None, split_paragraphs(text))]
    if mode == "blank":
        blocks = []
        for block in re.split(r"\n\s*\n", text):
            block = block.strip()
            if block:
                blocks.append("\n".join(l.strip() for l in block.splitlines()))
        return [(None, blocks)]

    chapters, current_title, current = [], None, []
    for line in text.splitlines():
        m = CHAPTER_RE.match(line)
        if m:
            if current or current_title is not None:
                chapters.append((current_title, current))
            current_title, current = line.strip(), []
        elif line.strip():
            current.append(line.strip())
    if current_title is not None or current:
        chapters.append((current_title, current))
    return chapters or [(None, split_paragraphs(text))]


def group_into_posts(paragraphs, paras_per_post, rng):
    posts, i = [], 0
    while i < len(paragraphs):
        size = max(1, paras_per_post + rng.randint(-1, 2))
        posts.append(paragraphs[i:i + size])
        i += size
    return posts


def detect_reply(paragraphs):
    first = paragraphs[0]
    m = REPLY_RE.match(first)
    if m:
        token = m.group(1)
        rest = first[m.end():].strip()
        rest_paras = ([rest] if rest else []) + paragraphs[1:]
        if token.startswith("@"):
            return token[1:].strip(), rest_paras
        return "__PREV__", rest_paras
    return None, paragraphs


# ---------------------------------------------------------------- 名单映射（floor_cast.json）
def load_cast(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def apply_cast(floors, cast, cast_path):
    """按 floor_cast.json 覆盖每层的用户名 / 头像。

    映射值含义：数字 = 问卷序号；字符串 = 匿名代称；null = 不动（管理员等）。
    楼层没出现在映射里时保持原来的占位用户，方便以后只改局部。
    """
    people = cast.get("people", {})
    mapping = cast.get("floors", {})
    base = Path(cast_path).parent
    avatar_dir = (base / cast["avatarDir"]).resolve() if cast.get("avatarDir") else None
    anon_avatar = cast.get("anonAvatar", "")
    admin_avatar = cast.get("adminAvatar", "")

    def avatar_path(name):
        if not avatar_dir or not name:
            return ""
        p = (avatar_dir / name).resolve()
        return str(p) if p.exists() else ""

    hit = 0
    for fl in floors:
        fl.setdefault("avatar", "")
        if fl["label"] not in mapping:
            continue
        who = mapping[fl["label"]]
        if who is None:                                 # 管理员：用户名不动，只给头像
            if admin_avatar:
                fl["avatar"] = avatar_path(admin_avatar)
            continue
        if isinstance(who, str):                       # 匿名代称
            fl["userName"] = who
            fl["userColor"] = "#000000"
            fl["anon"] = True
            fl["avatar"] = avatar_path(anon_avatar)
            hit += 1
            continue
        person = people.get(str(who))
        if not person:
            print(f"  ! {fl['label']} 指向的序号 {who} 不在 people 里，已跳过")
            continue
        fl["userName"] = person["id"]
        fl["userColor"] = PALETTE[int(who) % len(PALETTE)]
        fl["attr"] = person.get("attr", "")
        fl["anon"] = False
        fl["avatar"] = avatar_path(person.get("avatar", ""))
        hit += 1
    return hit


def apply_likes(floors, cast):
    """按 floor_cast.json 的 likes 给每层定赞数（0-100）。

    被回复的楼层再加一点（"回复更多的发言"更容易被赞），最后夹在 0-100。
    """
    base = cast.get("likes", {})
    replied = {}
    for fl in floors:
        if fl.get("replyTo"):
            replied[fl["replyTo"]] = replied.get(fl["replyTo"], 0) + 1
    for fl in floors:
        n = base.get(fl["label"])
        if n is None:
            n = 0 if (fl.get("role") and "管理" in str(fl["role"])) else 20
        n += min(24, 12 * replied.get(fl["label"], 0))
        fl["likes"] = max(0, min(100, int(n)))


# ---------------------------------------------------------------- 楼层构造
def placeholder_users(cfg):
    if cfg.get("users"):
        return [{"name": u["name"], "color": u.get("color", PALETTE[i % len(PALETTE)])}
                for i, u in enumerate(cfg["users"])]
    count = int(cfg.get("user_count", 12))
    prefix = cfg.get("user_prefix", "用户")
    return [{"name": f"{prefix}{i + 1:02d}", "color": PALETTE[i % len(PALETTE)]} for i in range(count)]


def build_forum_floors(parsed, cfg, rng):
    users = placeholder_users(cfg)
    start = datetime.datetime.strptime(cfg["start_time"], "%Y-%m-%d %H:%M")
    floors, by_label, prev_user = [], {}, None

    for idx, fl in enumerate(parsed["floors"]):
        label = fl["label"]
        role = fl["role"]
        is_op = idx == 0 and label == "楼主"

        if is_op:
            user = {"name": "楼主", "color": "#2B2B2B"}
            t = start
        elif role and "管理" in role:
            user = {"name": "管理员", "color": "#C0392B"}
            t = None
        else:
            pool = [u for u in users if u["name"] != prev_user] or users
            user = rng.choice(pool)
            t = None

        if t is None:
            gap = rng.randint(1, 3) if fl["replyToLabel"] else rng.randint(
                cfg["minutes_min"], cfg["minutes_max"])
            start += datetime.timedelta(minutes=gap)
            t = start

        reply_to_user = None
        if fl["replyToLabel"]:
            target = by_label.get(fl["replyToLabel"])
            reply_to_user = target["userName"] if target else None

        floor = {
            "floor": idx + 1,
            "label": label,
            "role": role,
            "isOP": is_op,
            "userName": user["name"],
            "userColor": user["color"],
            "time": t.strftime("%Y-%m-%d %H:%M"),
            "replyTo": fl["replyToLabel"],
            "replyToUser": reply_to_user,
            "paragraphs": fl["blocks"],
            "quote": fl["quote"],
        }
        floors.append(floor)
        by_label[label] = floor
        prev_user = user["name"]
    return floors


def build_novel_floors(chapters, cfg, rng):
    users = placeholder_users(cfg)
    start = datetime.datetime.strptime(cfg["start_time"], "%Y-%m-%d %H:%M")
    floors, prev_in_chapter, prev_user, n = [], None, None, 0

    for chap_idx, (title, paras) in enumerate(chapters):
        for post_idx, post in enumerate(group_into_posts(paras, cfg["paras_per_post"], rng)):
            reply_target, paragraphs = detect_reply(post)
            n += 1
            user = rng.choice([u for u in users if u["name"] != prev_user] or users)
            start += datetime.timedelta(minutes=rng.randint(cfg["minutes_min"], cfg["minutes_max"]))
            reply_to, reply_to_user = None, None
            if post_idx > 0 and prev_in_chapter is not None and (
                    reply_target in ("__PREV__", None)) and rng.random() < cfg["reply_ratio"]:
                reply_to, reply_to_user = prev_in_chapter["label"], prev_user
            floors.append({
                "floor": n,
                "label": f"{n}L",
                "role": None,
                "isOP": False,
                "userName": user["name"],
                "userColor": user["color"],
                "time": start.strftime("%Y-%m-%d %H:%M"),
                "replyTo": reply_to,
                "replyToUser": reply_to_user,
                "paragraphs": paragraphs,
                "quote": None,
                "chapterTitle": title if post_idx == 0 else None,
            })
            prev_in_chapter = {"label": f"{n}L"}
            prev_user = user["name"]
    return floors


def write_tagged(data, path):
    """输出 InDesign 标记文本（文件 > 置入即可带段落样式导入，无需脚本）。"""
    lines = ["<ParaStyle:论坛-标题>" + data["threadTitle"]]
    for fl in data["floors"]:
        label = fl.get("label") or f"第{fl['floor']}楼"
        meta = f"{label} · {fl['time']}"
        if fl.get("isOP") and label != "楼主":
            meta += " · 楼主"
        elif fl.get("role"):
            meta += " · " + fl["role"]
        lines.append("<ParaStyle:论坛-用户名>●\t" + fl["userName"])
        lines.append("<ParaStyle:论坛-楼层信息>" + meta)
        if fl.get("replyTo"):
            r = "回复 #" + str(fl["replyTo"])
            if fl.get("replyToUser"):
                r += " @" + fl["replyToUser"]
            lines.append("<ParaStyle:论坛-回复引用>" + r + "：")
        for p in fl["paragraphs"]:
            lines.append("<ParaStyle:论坛-正文>" + p)
        for q in fl.get("quote") or []:
            lines.append("<ParaStyle:论坛-附件引用>" + q)
        lines.append("<ParaStyle:论坛-分隔线>" + "─" * 40)
    if data.get("lockNotice"):
        lines.append("<ParaStyle:论坛-锁帖提示>—— " + data["lockNotice"] + " ——")
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        f.write("\r\n".join(lines) + "\r\n")


def main():
    ap = argparse.ArgumentParser(description="txt → 论坛体楼层结构 JSON / 标记文本")
    ap.add_argument("input", help="原文 txt 路径")
    ap.add_argument("-c", "--config", help="config.json 路径")
    ap.add_argument("-k", "--cast", help="楼层名单映射 JSON（默认取原文同目录的 floor_cast.json）")
    ap.add_argument("-o", "--output", default="output", help="输出目录（默认 output）")
    args = ap.parse_args()

    src = Path(args.input)
    if not src.exists():
        raise SystemExit(f"找不到原文：{src}")
    cfg = load_config(Path(args.config) if args.config else None)
    rng = random.Random(cfg.get("seed", 42))
    text = read_text(src)

    mode = cfg.get("mode", "auto")
    if mode == "auto":
        mode = "forum" if is_forum_thread(text) else "chapter"

    if mode == "forum":
        parsed = parse_forum_thread(text)
        floors = build_forum_floors(parsed, cfg, rng)
        title = parsed["title"] or cfg["thread_title"]
        lock_notice = parsed["lockNotice"]
    else:
        floors = build_novel_floors(split_into_chapters(text, mode), cfg, rng)
        title = cfg["thread_title"]
        lock_notice = None

    if not floors:
        raise SystemExit("没有解析到任何楼层，请检查原文格式")

    # 名单映射：把问卷里的真实 ID / 头像套到对应楼层
    cast_path = Path(args.cast) if args.cast else (src.parent / "floor_cast.json")
    cast = None
    if cast_path.exists():
        cast = load_cast(cast_path)
        hit = apply_cast(floors, cast, cast_path)
        print(f"名单映射：{cast_path.name}，命中 {hit}/{len(floors)} 层")
    elif args.cast:
        raise SystemExit(f"找不到名单文件：{cast_path}")
    else:
        for fl in floors:
            fl.setdefault("avatar", "")
        print("名单映射：未找到 floor_cast.json，全部使用占位用户")

    # 赞数：串子楼的口味（吐槽/搞笑/回复多的多赞，护主和粉丝表达少赞）
    apply_likes(floors, cast or {})

    out_dir = Path(args.output)
    out_dir.mkdir(parents=True, exist_ok=True)
    data = {"threadTitle": title, "floors": floors, "lockNotice": lock_notice}
    out_file = out_dir / "forum_data.json"
    with open(out_file, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    tagged_file = out_dir / "forum_tagged.txt"
    write_tagged(data, tagged_file)

    replies = sum(1 for f in floors if f["replyTo"])
    quotes = sum(1 for f in floors if f["quote"])
    paras = sum(len(f["paragraphs"]) + len(f["quote"] or []) for f in floors)
    print(f"模式：{mode}｜楼层：{len(floors)}｜回复引用：{replies}｜附件引用块：{quotes}｜段落：{paras}")
    print(f"标题：{title}")
    print(f"JSON：{out_file.resolve()}")
    print(f"标记文本：{tagged_file.resolve()}")


if __name__ == "__main__":
    main()
