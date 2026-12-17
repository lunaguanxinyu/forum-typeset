# -*- coding: utf-8 -*-
"""make_cast.py — 名单 + 楼层匹配 → floor_cast.json（给 build_forum.py 用）+ 楼层匹配表.csv（人工复核用）

输入（都在项目目录里）：
  名单.xlsx        问卷星导出即可，脚本自动认列：序号 / 含"id"的列 / 含"属性"的列 / 含"归类"的列（可没有）
  名单.csv         或者用 CSV：序号,ID,属性原文,属性归类（属性归类可留空）
  楼层匹配.csv     楼层,语气/立场标注,属性归类,问卷序号,备注,赞数（赞数可留空=自动打分）
  头像_方/         crop_avatars.py 的输出；没有就退回 头像原图/
  内容.txt         可选，用来校验楼层标签有没有对不上

"问卷序号"列的写法：
  12        → 名单里序号 12 的人
  ==        → 匿名楼层，用户名就显示这串字符（头像用匿名头像）
  管理员    → 管理员楼层（用户名不动，只换头像）

"属性归类"是给人看的分类（串子 / 团粉 / 毒唯 …），留空就沿用问卷里的属性原文。

用法：
    python tools/make_cast.py --project 我的项目
    python tools/make_cast.py --project 我的项目 --source 我的项目/内容.txt
    python tools/make_cast.py --people 名单.xlsx --floors 楼层匹配.csv --avatar-dir 头像_方
"""
import argparse
import csv
import json
import re
import sys
import zlib
from pathlib import Path

# ---------- 赞数：楼里串子多，偏好吐槽/搞笑的发言，不赞同楼主和明显的粉丝表达 ----------
FUNNY_WORDS = ["缺德", "调侃", "嘲讽", "玩梗", "梗", "复读", "笑", "乐子", "反讽", "揭穿",
               "质疑", "拆台", "吐槽", "嫌弃", "起哄", "挑事", "吃瓜", "看乐子", "速报", "喊"]
SHARP_WORDS = ["狠骂", "尖锐", "骂"]
FAN_WORDS = ["嗑", "尖叫", "护", "心疼", "恭喜", "夸", "催", "表白", "忠诚", "澄清", "解释"]

ADMIN_WORDS = {"管理员", "管理", "admin"}
FLOOR_LABEL_RE = re.compile(r"^\s*#\s*(\d+)\s*L\s*(?:[（(][^）)]*[）)])?\s*$", re.IGNORECASE)


def read_csv_rows(path):
    for enc in ("utf-8-sig", "utf-8", "gb18030"):
        try:
            with open(path, encoding=enc, newline="") as f:
                return list(csv.DictReader(f))
        except UnicodeDecodeError:
            continue
    sys.exit(f"无法识别文件编码：{path}")


def pick(row, *keys):
    """按候选表头取值（去空格、忽略大小写）"""
    norm = {str(k).strip().lower(): v for k, v in row.items() if k is not None}
    for k in keys:
        v = norm.get(k.lower())
        if v is not None and str(v).strip() != "":
            return str(v).strip()
    return ""


def load_people_xlsx(path):
    try:
        import openpyxl
    except ImportError:
        sys.exit("读 xlsx 需要 openpyxl，请先运行：pip install -r requirements.txt\n"
                 "或者把名单另存成 名单.csv（列：序号,ID,属性原文,属性归类）")
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb.active
    rows = list(ws.iter_rows(values_only=True))
    if not rows:
        sys.exit(f"名单是空的：{path}")

    # 找表头行：第一行里同时出现"序号"和"id"
    head_idx, header = None, None
    for i, r in enumerate(rows[:10]):
        cells = [str(c).strip() if c is not None else "" for c in r]
        joined = " ".join(cells).lower()
        if "序号" in joined and "id" in joined:
            head_idx, header = i, cells
            break
    if header is None:
        sys.exit(f"没认出名单表头（需要含“序号”和“id”的列）：{path}")

    def col(*names):
        for idx, h in enumerate(header):
            hl = h.lower()
            for n in names:
                if n.lower() in hl:
                    return idx
        return None

    i_no = col("序号")
    i_id = col("id")
    i_attr = col("属性原文", "属性")
    i_cat = col("归类")
    if i_no is None or i_id is None:
        sys.exit(f"表头缺少“序号”或“id”列：{header}")

    people = {}
    for r in rows[head_idx + 1:]:
        if r is None or i_no >= len(r) or r[i_no] in (None, ""):
            continue
        try:
            no = int(str(r[i_no]).strip())
        except ValueError:
            continue
        pid = str(r[i_id]).strip() if i_id < len(r) and r[i_id] is not None else ""
        attr = str(r[i_attr]).strip() if i_attr is not None and i_attr < len(r) and r[i_attr] is not None else ""
        cat = str(r[i_cat]).strip() if i_cat is not None and i_cat < len(r) and r[i_cat] is not None else ""
        if not pid:
            continue
        people[no] = {"id": pid, "attrRaw": attr, "attr": cat or attr}
    return people


def load_people_csv(path):
    people = {}
    for row in read_csv_rows(path):
        no = pick(row, "序号", "no", "id序号")
        pid = pick(row, "id", "ID", "用户名", "昵称")
        if not no or not pid:
            continue
        try:
            no = int(no)
        except ValueError:
            continue
        attr = pick(row, "属性原文", "属性", "3、属性")
        cat = pick(row, "属性归类", "归类", "分类")
        people[no] = {"id": pid, "attrRaw": attr, "attr": cat or attr}
    return people


def load_people(path):
    if path.suffix.lower() in (".xlsx", ".xlsm"):
        return load_people_xlsx(path)
    return load_people_csv(path)


def like_score(label, stance, who, scale, op_max):
    if who is None:                      # 管理员楼层
        return 0
    score = 28
    score += min(45, 13 * sum(1 for w in FUNNY_WORDS if w in stance))
    score += min(20, 10 * sum(1 for w in SHARP_WORDS if w in stance))
    score -= min(30, 12 * sum(1 for w in FAN_WORDS if w in stance))
    score += (zlib.crc32(label.encode("utf-8")) % 17) - 8   # 稳定的小幅波动
    score = int(round(score * scale))
    if label == "楼主":
        score = min(score, op_max)
    return max(0, min(100, score))


def source_labels(path):
    """从原文里读出楼层标签（楼主 / 1L / 2L …），用来校验楼层匹配表"""
    for enc in ("utf-8-sig", "utf-8", "gb18030"):
        try:
            text = path.read_text(encoding=enc)
            break
        except UnicodeDecodeError:
            continue
    else:
        return None
    labels = ["楼主"]
    for line in text.splitlines():
        m = FLOOR_LABEL_RE.match(line)
        if m:
            labels.append(f"{int(m.group(1))}L")
    return labels


def main():
    ap = argparse.ArgumentParser(description="名单 + 楼层匹配 → floor_cast.json")
    ap.add_argument("--project", help="项目目录（默认当前目录）")
    ap.add_argument("--people", help="名单文件（默认 <项目>/名单.xlsx，没有就用 名单.csv）")
    ap.add_argument("--floors", help="楼层匹配表（默认 <项目>/楼层匹配.csv）")
    ap.add_argument("--avatar-dir", help="头像目录（默认 <项目>/头像_方，没有就退回 头像原图）")
    ap.add_argument("--source", help="原文 txt，用来校验楼层标签")
    ap.add_argument("--anon-avatar", type=int, help="匿名楼层用哪个序号的头像（默认找归类含“匿名”的人）")
    ap.add_argument("--admin-avatar", default="管理员.png", help="管理员头像文件名（默认 管理员.png）")
    ap.add_argument("--likes-scale", type=float, default=1.45, help="赞数整体放大系数（默认 1.45）")
    ap.add_argument("--op-likes-max", type=int, default=25, help="楼主楼层赞数上限（默认 25）")
    args = ap.parse_args()

    proj = Path(args.project) if args.project else Path(".")

    # ---------- 名单 ----------
    people_path = Path(args.people) if args.people else None
    if not people_path:
        for cand in ("名单.xlsx", "名单.csv"):
            if (proj / cand).exists():
                people_path = proj / cand
                break
    if not people_path or not people_path.exists():
        sys.exit(f"找不到名单文件：请在 {proj} 放 名单.xlsx（问卷星导出）或 名单.csv\n"
                 f"格式见 templates/名单模板.csv 和 docs/输入格式规范.md")
    people = load_people(people_path)
    if not people:
        sys.exit(f"名单里没读到任何人：{people_path}")
    print(f"名单：{people_path.name}，{len(people)} 人")

    # ---------- 楼层匹配 ----------
    floors_path = Path(args.floors) if args.floors else (proj / "楼层匹配.csv")
    if not floors_path.exists():
        sys.exit(f"找不到楼层匹配表：{floors_path}\n格式见 templates/楼层匹配模板.csv")
    floor_rows = read_csv_rows(floors_path)
    if not floor_rows:
        sys.exit(f"楼层匹配表是空的：{floors_path}")

    # ---------- 头像目录 ----------
    avatar_dir = Path(args.avatar_dir) if args.avatar_dir else (proj / "头像_方")
    if not avatar_dir.is_dir() or not any(avatar_dir.iterdir()):
        fallback = proj / "头像原图"
        avatar_dir = fallback if fallback.is_dir() else avatar_dir
    avatars = {}
    if avatar_dir.is_dir():
        for f in avatar_dir.iterdir():
            m = re.match(r"序号(\d+)_头像_(.+)$", f.stem)
            if m:
                avatars[int(m.group(1))] = f.name
    if not avatars:
        print("  ! 头像目录里没有 序号N_头像_xxx 形式的文件，所有人将不带头像"
              "（先跑 python run.py avatars）")

    # ---------- 匿名头像：优先命令行指定，其次找归类里带"匿名"的人 ----------
    anon_no = args.anon_avatar
    if anon_no is None:
        for no, p in people.items():
            if "匿名" in p["attr"]:
                anon_no = no
                break

    # ---------- 逐层解析 ----------
    floors = []          # (label, stance, attr, who, note, likes)
    problems = []
    for row in floor_rows:
        label = pick(row, "楼层", "label")
        if not label:
            continue
        stance = pick(row, "语气/立场标注", "语气", "立场")
        attr = pick(row, "属性归类", "归类", "分类")
        raw = pick(row, "问卷序号", "序号", "用户")
        note = pick(row, "备注", "note")
        likes_txt = pick(row, "赞数", "likes")

        who = None
        if raw == "" or raw.lower() in ADMIN_WORDS:
            who = None                                   # 管理员：用户名不动
            if raw == "":
                problems.append(f"{label}：问卷序号为空，按管理员楼层处理")
        elif raw.isdigit():
            who = int(raw)
            if who not in people:
                problems.append(f"{label}：序号 {who} 不在名单里")
        else:
            who = raw                                     # 匿名代称

        if isinstance(who, int) and who in people and not attr:
            attr = people[who]["attr"]

        if likes_txt:
            try:
                likes = max(0, min(100, int(float(likes_txt))))
            except ValueError:
                problems.append(f"{label}：赞数 {likes_txt} 不是数字，已改成自动打分")
                likes = like_score(label, stance, who, args.likes_scale, args.op_likes_max)
        else:
            likes = like_score(label, stance, who, args.likes_scale, args.op_likes_max)

        floors.append((label, stance, attr, who, note, likes))

    # ---------- 校验：楼层标签对不对得上原文 ----------
    src_path = Path(args.source) if args.source else (proj / "内容.txt")
    if src_path.exists():
        labels = source_labels(src_path)
        if labels:
            have = {f[0] for f in floors}
            missing = [x for x in labels if x not in have]
            extra = [f[0] for f in floors if f[0] not in labels]
            if missing:
                problems.append(f"原文有 {len(missing)} 层没配人：{'、'.join(missing[:12])}"
                                + ("…" if len(missing) > 12 else ""))
            if extra:
                problems.append(f"楼层匹配表里有原文没有的楼层：{'、'.join(extra[:12])}"
                                + ("…" if len(extra) > 12 else ""))
    else:
        print("  （没找到 内容.txt，跳过楼层标签校验）")

    # ---------- 输出 1：floor_cast.json ----------
    people_out = {str(no): {"id": p["id"], "attr": p["attr"], "attrRaw": p["attrRaw"],
                            "avatar": avatars.get(no, "")}
                  for no, p in sorted(people.items())}
    floors_map = {f[0]: f[3] for f in floors}
    likes_map = {f[0]: f[5] for f in floors}
    admin_file = args.admin_avatar if (avatar_dir / args.admin_avatar).exists() else ""

    cast = {
        "_说明": "楼层 → 问卷用户。数字=问卷序号；字符串=匿名代称；null=管理员（不换用户名）。"
                 "改完 名单 / 楼层匹配.csv 后重新跑 make_cast.py 与 build_forum.py 即可。",
        "avatarDir": avatar_dir.name,
        "anonAvatar": avatars.get(anon_no, "") if anon_no is not None else "",
        "adminAvatar": admin_file,
        "likes": likes_map,
        "people": people_out,
        "floors": floors_map,
    }
    out_json = proj / "floor_cast.json"
    out_json.write_text(json.dumps(cast, ensure_ascii=False, indent=2), encoding="utf-8")

    # ---------- 输出 2：楼层匹配表.csv（人工复核用） ----------
    out_csv = proj / "楼层匹配表.csv"
    with open(out_csv, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["楼层", "语气/立场标注", "属性归类", "问卷序号", "ID", "头像文件", "赞数", "备注"])
        for label, stance, attr, who, note, likes in floors:
            if isinstance(who, int) and who in people:
                w.writerow([label, stance, attr, who, people[who]["id"], avatars.get(who, ""), likes, note])
            elif who is None:
                w.writerow([label, stance, attr, "", "管理员", admin_file, likes, note])
            else:
                anon_file = avatars.get(anon_no, "") if anon_no is not None else ""
                w.writerow([label, stance, attr, anon_no if anon_no is not None else "", who,
                            anon_file, likes, "匿名代称"])

    # ---------- 报告 ----------
    used = {}
    for _, _, _, who, _, _ in floors:
        if isinstance(who, int):
            used[who] = used.get(who, 0) + 1
    no_avatar = [no for no in sorted(people) if no not in avatars]
    print(f"楼层：{len(floors)}｜匿名楼层：{sum(1 for f in floors if isinstance(f[3], str))}"
          f"｜管理员楼层：{sum(1 for f in floors if f[3] is None)}")
    print(f"未出场的人：{[people[n]['id'] for n in people if n not in used and n != anon_no] or '无'}")
    if no_avatar:
        print(f"  ! 没有头像的序号：{no_avatar}（检查 头像原图/ 里的文件名是否形如 序号N_头像_xxx）")
    for p in problems:
        print("  ! " + p)
    print(f"已写出：{out_json.name}、{out_csv.name}")


if __name__ == "__main__":
    main()
