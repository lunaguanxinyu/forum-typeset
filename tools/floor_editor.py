# -*- coding: utf-8 -*-
"""floor_editor.py — 图形界面：手动填每一层（头像 / ID / 内容 / 点赞数…），导出 forum_data.json

不用命令行、不用大模型也能出 json：左侧选楼层，右侧填内容，填完点「导出 forum_data.json」，
然后在 InDesign 里跑 import_forum.jsx（首次排版）或 update_cast.jsx（只换 ID 和头像）。

用法：
    python tools/floor_editor.py            # 打开界面
    python tools/floor_editor.py 我的项目    # 打开并把导出目录默认设成 我的项目/output

界面功能：
    - 「从 内容.txt 导入楼层」：自动把论坛体原文拆成楼层，你只需要补 ID、头像、赞数
    - 「打开已有 JSON」：继续编辑以前导出的 forum_data.json
    - 导出时可选把头像复制到导出目录下的 头像/ 文件夹（换电脑也不丢链接）
"""
import json
import random
import re
import shutil
import sys
import tkinter as tk
from pathlib import Path
from tkinter import filedialog, messagebox, ttk

PALETTE = [
    "#3B6EA5", "#C65A3B", "#4E9A6C", "#8E6FB0", "#C29B3C", "#7A7A7A",
    "#2F8F9D", "#A64B6A", "#5B7F3A", "#8C6D46", "#B0578D", "#4C6FA8",
]

FLOOR_RE = re.compile(r"^\s*#\s*(\d+)\s*L\s*(?:[（(][^）)]*[）)])?\s*$", re.IGNORECASE)
REPLY_RE = re.compile(r"^\s*回复\s*#\s*(\d+)\s*L\s*[：:，,]?\s*(.*)$")
TITLE_RE = re.compile(r"^\s*标题\s*[：:]\s*(.+?)\s*$")
ATTACH_START_RE = re.compile(r"^\s*-{2,}\s*附件\s*-{2,}\s*$")
LOCK_RE = re.compile(r"^\s*-{2,}\s*管理员已锁定\s*-{2,}\s*$")
RULE_RE = re.compile(r"^\s*-{5,}\s*$")


# ---------------------------------------------------------------- 纯逻辑（可单独测试）
def read_text(path):
    for enc in ("utf-8-sig", "utf-8", "gb18030"):
        try:
            return Path(path).read_text(encoding=enc)
        except UnicodeDecodeError:
            continue
    raise ValueError(f"无法识别文件编码：{path}")


def split_paragraphs(text):
    """按空行分段；每段内的多行会合并成一段。"""
    out, buf = [], []
    for line in (text or "").splitlines():
        s = line.strip()
        if s:
            buf.append(s)
        elif buf:
            out.append("".join(buf))
            buf = []
    if buf:
        out.append("".join(buf))
    return out


def empty_floor(label):
    return {
        "label": label, "userName": "", "avatar": "", "likes": 0, "time": "",
        "attr": "", "role": "", "replyTo": "", "replyToUser": "", "color": "",
        "anon": False, "paragraphs": [], "quote": [],
    }


def label_for(index):
    return "楼主" if index == 0 else f"{index}L"


def parse_source(path):
    """把论坛体原文拆成楼层骨架。返回 (标题, 锁帖提示, [楼层 dict])。"""
    title, lock = "", ""
    floors = [empty_floor("楼主")]
    in_attach = False
    buf = []                       # 当前段落缓冲，空行时分段

    def flush():
        if buf:
            floors[-1]["quote" if in_attach else "paragraphs"].append("".join(buf))
            buf.clear()

    for line in read_text(path).splitlines():
        s = line.strip()
        if LOCK_RE.match(line):
            flush()
            lock = "管理员已锁定"
            continue
        m = TITLE_RE.match(line)
        if m and not title:
            flush()
            title = m.group(1)
            continue
        m = FLOOR_RE.match(line)
        if m:
            flush()
            floors.append(empty_floor(f"{int(m.group(1))}L"))
            in_attach = False
            continue
        if ATTACH_START_RE.match(line):
            flush()
            in_attach = True
            continue
        if in_attach and RULE_RE.match(line):
            flush()
            in_attach = False
            continue
        if not s:
            flush()
            continue
        if s.startswith("*"):
            continue
        fl = floors[-1]
        if not in_attach and not buf and not fl["paragraphs"] and not fl["replyTo"]:
            m = REPLY_RE.match(s)
            if m:                                   # 「回复#7L：xxx」→ 记成引用，正文去掉前缀
                fl["replyTo"] = f"{int(m.group(1))}L"
                s = m.group(2).strip()
                if not s:
                    continue
        buf.append(s)
    flush()
    return title, lock, floors


def floors_from_json(data):
    out = []
    for i, fl in enumerate(data.get("floors", [])):
        d = empty_floor(fl.get("label") or label_for(i))
        d["userName"] = fl.get("userName") or ""
        d["avatar"] = fl.get("avatar") or ""
        d["likes"] = int(fl.get("likes") or 0)
        d["time"] = fl.get("time") or ""
        d["attr"] = fl.get("attr") or ""
        d["role"] = fl.get("role") or ""
        d["replyTo"] = fl.get("replyTo") or ""
        d["replyToUser"] = fl.get("replyToUser") or ""
        d["color"] = fl.get("userColor") or ""
        d["anon"] = bool(fl.get("anon"))
        d["paragraphs"] = list(fl.get("paragraphs") or [])
        d["quote"] = list(fl.get("quote") or [])
        out.append(d)
    return out


def build_data(title, lock_notice, floors):
    """组装成 import_forum.jsx / update_cast.jsx 读的 forum_data.json 结构。"""
    out_floors = []
    for i, fl in enumerate(floors):
        likes = fl.get("likes") or 0
        try:
            likes = int(likes)
        except (TypeError, ValueError):
            likes = 0
        likes = max(0, min(100, likes))
        anon = bool(fl.get("anon"))
        out_floors.append({
            "floor": i + 1,
            "label": fl.get("label") or label_for(i),
            "role": fl.get("role") or None,
            "isOP": i == 0,
            "userName": fl.get("userName") or ("==" if anon else ""),
            "userColor": fl.get("color") or ("#000000" if anon else PALETTE[i % len(PALETTE)]),
            "time": fl.get("time") or "",
            "replyTo": fl.get("replyTo") or None,
            "replyToUser": fl.get("replyToUser") or None,
            "paragraphs": list(fl.get("paragraphs") or []),
            "quote": list(fl.get("quote") or []) or None,
            "avatar": fl.get("avatar") or "",
            "attr": fl.get("attr") or "",
            "anon": anon,
            "likes": likes,
        })
    return {"threadTitle": title or "", "floors": out_floors, "lockNotice": lock_notice or None}


def auto_times(floors, start="2026-12-08 21:00", seed=42):
    """按楼层顺序生成递增时间（每层随机 +1~9 分钟）。"""
    import datetime
    try:
        t = datetime.datetime.strptime(start, "%Y-%m-%d %H:%M")
    except ValueError:
        t = datetime.datetime(2026, 12, 8, 21, 0)
    rng = random.Random(seed)
    for i, fl in enumerate(floors):
        if i:
            t += datetime.timedelta(minutes=rng.randint(1, 9))
        fl["time"] = t.strftime("%Y-%m-%d %H:%M")
    return floors


def export_json(data, path, copy_avatars=True):
    """写 json；copy_avatars=True 时把头像复制到 <目录>/头像/ 并改写路径。返回 (路径, 复制数, 失败列表)。"""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    copied, failed = 0, []
    if copy_avatars:
        av_dir = path.parent / "头像"
        for i, fl in enumerate(data["floors"]):
            src = fl.get("avatar") or ""
            if not src:
                continue
            sp = Path(src)
            if not sp.exists():
                failed.append(f"{fl['label']}：找不到 {src}")
                continue
            try:
                if av_dir.exists() and sp.parent.resolve() == av_dir.resolve():
                    continue                      # 已经在 头像/ 里了，不用再复制
            except Exception:
                pass
            av_dir.mkdir(parents=True, exist_ok=True)
            dst = av_dir / f"{fl['label']}_{sp.name}"
            try:
                shutil.copy2(sp, dst)
                fl["avatar"] = str(dst.resolve())
                copied += 1
            except Exception as e:
                failed.append(f"{fl['label']}：复制失败 {e}")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    return str(path), copied, failed


# ---------------------------------------------------------------- 界面
class Editor(tk.Tk):
    def __init__(self, project=None):
        super().__init__()
        self.title("论坛体楼层编辑器 → forum_data.json")
        self.geometry("1040x680")
        self.minsize(900, 600)

        self.floors = [empty_floor("楼主")]
        self.current = 0
        self._photo = None
        self.project = Path(project) if project else Path.cwd()

        self._build_ui()
        self._refresh_list()
        self._load_floor(0)

    # ---------- 布局 ----------
    def _build_ui(self):
        top = ttk.Frame(self, padding=(10, 8))
        top.pack(fill="x")
        ttk.Label(top, text="帖子标题：").grid(row=0, column=0, sticky="w")
        self.var_title = tk.StringVar()
        ttk.Entry(top, textvariable=self.var_title).grid(row=0, column=1, sticky="ew", padx=(0, 12))
        ttk.Label(top, text="锁帖提示：").grid(row=0, column=2, sticky="w")
        self.var_lock = tk.StringVar()
        ttk.Entry(top, textvariable=self.var_lock, width=18).grid(row=0, column=3, sticky="w")
        top.columnconfigure(1, weight=1)

        main = ttk.Frame(self, padding=(10, 0))
        main.pack(fill="both", expand=True)

        # 左：楼层列表
        left = ttk.Frame(main)
        left.pack(side="left", fill="y")
        ttk.Label(left, text="楼层").pack(anchor="w")
        self.listbox = tk.Listbox(left, width=24, exportselection=False)
        self.listbox.pack(fill="y", expand=True)
        self.listbox.bind("<<ListboxSelect>>", self._on_select)
        btns = ttk.Frame(left)
        btns.pack(fill="x", pady=(6, 0))
        ttk.Button(btns, text="新增", width=7, command=self.add_floor).pack(side="left")
        ttk.Button(btns, text="删除", width=7, command=self.remove_floor).pack(side="left", padx=3)
        ttk.Button(btns, text="上移", width=7, command=lambda: self.move(-1)).pack(side="left")
        ttk.Button(btns, text="下移", width=7, command=lambda: self.move(1)).pack(side="left", padx=3)

        # 右：表单
        right = ttk.Frame(main, padding=(12, 0))
        right.pack(side="left", fill="both", expand=True)
        right.columnconfigure(1, weight=1)

        self.var_name = tk.StringVar()
        self.var_avatar = tk.StringVar()
        self.var_likes = tk.StringVar(value="0")
        self.var_time = tk.StringVar()
        self.var_attr = tk.StringVar()
        self.var_role = tk.StringVar()
        self.var_reply = tk.StringVar()
        self.var_reply_user = tk.StringVar()
        self.var_color = tk.StringVar()
        self.var_anon = tk.BooleanVar(value=False)
        self.var_label = tk.StringVar()

        r = 0
        ttk.Label(right, text="楼层标签：").grid(row=r, column=0, sticky="w", pady=2)
        ttk.Entry(right, textvariable=self.var_label, width=12).grid(row=r, column=1, sticky="w")
        ttk.Label(right, text="（楼主 / 1L / 2L …）", foreground="#777").grid(row=r, column=2, sticky="w")

        r += 1
        ttk.Label(right, text="用户名 / ID：").grid(row=r, column=0, sticky="w", pady=2)
        ttk.Entry(right, textvariable=self.var_name).grid(row=r, column=1, sticky="ew")
        ttk.Checkbutton(right, text="匿名（显示 ==）", variable=self.var_anon).grid(row=r, column=2, sticky="w")

        r += 1
        ttk.Label(right, text="头像：").grid(row=r, column=0, sticky="w", pady=2)
        ttk.Entry(right, textvariable=self.var_avatar).grid(row=r, column=1, sticky="ew")
        ttk.Button(right, text="选择图片…", command=self.pick_avatar).grid(row=r, column=2, sticky="w")

        r += 1
        self.lbl_preview = ttk.Label(right, text="（未选头像）", foreground="#777")
        self.lbl_preview.grid(row=r, column=1, sticky="w", pady=(0, 4))

        r += 1
        ttk.Label(right, text="点赞数：").grid(row=r, column=0, sticky="w", pady=2)
        ttk.Entry(right, textvariable=self.var_likes, width=8).grid(row=r, column=1, sticky="w")
        ttk.Label(right, text="（0–100）", foreground="#777").grid(row=r, column=2, sticky="w")

        r += 1
        ttk.Label(right, text="时间：").grid(row=r, column=0, sticky="w", pady=2)
        ttk.Entry(right, textvariable=self.var_time, width=20).grid(row=r, column=1, sticky="w")
        ttk.Button(right, text="全部自动生成时间", command=self.gen_times).grid(row=r, column=2, sticky="w")

        r += 1
        ttk.Label(right, text="属性（可空）：").grid(row=r, column=0, sticky="w", pady=2)
        ttk.Entry(right, textvariable=self.var_attr).grid(row=r, column=1, sticky="ew")

        r += 1
        ttk.Label(right, text="角色（可空）：").grid(row=r, column=0, sticky="w", pady=2)
        ttk.Entry(right, textvariable=self.var_role).grid(row=r, column=1, sticky="ew")

        r += 1
        ttk.Label(right, text="回复某层：").grid(row=r, column=0, sticky="w", pady=2)
        self.cmb_reply = ttk.Combobox(right, textvariable=self.var_reply, values=[""], width=10)
        self.cmb_reply.grid(row=r, column=1, sticky="w")
        ttk.Label(right, text="回复对象 ID：").grid(row=r, column=2, sticky="e")
        ttk.Entry(right, textvariable=self.var_reply_user, width=16).grid(row=r, column=3, sticky="w")

        r += 1
        ttk.Label(right, text="用户名颜色：").grid(row=r, column=0, sticky="w", pady=2)
        ttk.Entry(right, textvariable=self.var_color, width=12).grid(row=r, column=1, sticky="w")
        ttk.Label(right, text="（留空自动配色，如 #3B6EA5）", foreground="#777").grid(row=r, column=2, sticky="w")

        r += 1
        ttk.Label(right, text="正文（段落之间空一行）：").grid(row=r, column=0, sticky="nw", pady=2)
        self.txt_body = tk.Text(right, height=10, wrap="word")
        self.txt_body.grid(row=r, column=1, columnspan=3, sticky="nsew", pady=2)
        right.rowconfigure(r, weight=1)

        r += 1
        ttk.Label(right, text="引用块（可空，段落之间空一行）：").grid(row=r, column=0, sticky="nw", pady=2)
        self.txt_quote = tk.Text(right, height=5, wrap="word")
        self.txt_quote.grid(row=r, column=1, columnspan=3, sticky="nsew", pady=2)
        right.rowconfigure(r, weight=1)

        # 底部操作
        bottom = ttk.Frame(self, padding=(10, 8))
        bottom.pack(fill="x")
        ttk.Button(bottom, text="从 内容.txt 导入楼层", command=self.import_source).pack(side="left")
        ttk.Button(bottom, text="打开已有 JSON", command=self.open_json).pack(side="left", padx=6)
        self.var_copy = tk.BooleanVar(value=True)
        ttk.Checkbutton(bottom, text="导出时把头像复制到 头像/ 文件夹", variable=self.var_copy).pack(side="left", padx=6)
        ttk.Button(bottom, text="导出 forum_data.json", command=self.export).pack(side="right")

        self.status = ttk.Label(self, text="", foreground="#555", padding=(10, 0, 10, 6))
        self.status.pack(fill="x")

    # ---------- 楼层操作 ----------
    def _refresh_list(self):
        self.listbox.delete(0, "end")
        for i, fl in enumerate(self.floors):
            name = fl["userName"] or ("==" if fl["anon"] else "（未填 ID）")
            self.listbox.insert("end", f"{fl['label']} · {name}")
        if self.floors:
            self.listbox.selection_clear(0, "end")
            self.listbox.selection_set(min(self.current, len(self.floors) - 1))
        labels = [""] + [fl["label"] for fl in self.floors[1:]]
        self.cmb_reply["values"] = labels

    def _save_current(self):
        if not self.floors:
            return
        fl = self.floors[self.current]
        fl["label"] = self.var_label.get().strip() or label_for(self.current)
        fl["userName"] = self.var_name.get().strip()
        fl["avatar"] = self.var_avatar.get().strip()
        try:
            fl["likes"] = int(float(self.var_likes.get() or 0))
        except ValueError:
            fl["likes"] = 0
        fl["time"] = self.var_time.get().strip()
        fl["attr"] = self.var_attr.get().strip()
        fl["role"] = self.var_role.get().strip()
        fl["replyTo"] = self.var_reply.get().strip()
        fl["replyToUser"] = self.var_reply_user.get().strip()
        fl["color"] = self.var_color.get().strip()
        fl["anon"] = bool(self.var_anon.get())
        fl["paragraphs"] = split_paragraphs(self.txt_body.get("1.0", "end"))
        fl["quote"] = split_paragraphs(self.txt_quote.get("1.0", "end"))

    def _load_floor(self, index):
        if not self.floors:
            return
        self.current = max(0, min(index, len(self.floors) - 1))
        fl = self.floors[self.current]
        self.var_label.set(fl["label"])
        self.var_name.set(fl["userName"])
        self.var_avatar.set(fl["avatar"])
        self.var_likes.set(str(fl["likes"]))
        self.var_time.set(fl["time"])
        self.var_attr.set(fl["attr"])
        self.var_role.set(fl["role"])
        self.var_reply.set(fl["replyTo"])
        self.var_reply_user.set(fl["replyToUser"])
        self.var_color.set(fl["color"])
        self.var_anon.set(bool(fl["anon"]))
        self.txt_body.delete("1.0", "end")
        self.txt_body.insert("1.0", "\n\n".join(fl["paragraphs"]))
        self.txt_quote.delete("1.0", "end")
        self.txt_quote.insert("1.0", "\n\n".join(fl["quote"]))
        self._update_preview()

    def _on_select(self, _event=None):
        sel = self.listbox.curselection()
        if not sel:
            return
        self._save_current()
        self._load_floor(sel[0])
        self._refresh_list()

    def add_floor(self):
        self._save_current()
        self.floors.append(empty_floor(label_for(len(self.floors))))
        self.current = len(self.floors) - 1
        self._refresh_list()
        self._load_floor(self.current)

    def remove_floor(self):
        if len(self.floors) <= 1:
            messagebox.showinfo("提示", "至少要保留一层（楼主）。")
            return
        if not messagebox.askyesno("确认", f"删除「{self.floors[self.current]['label']}」这一层？"):
            return
        del self.floors[self.current]
        self.current = min(self.current, len(self.floors) - 1)
        self._refresh_list()
        self._load_floor(self.current)

    def move(self, delta):
        self._save_current()
        i, j = self.current, self.current + delta
        if j < 0 or j >= len(self.floors):
            return
        self.floors[i], self.floors[j] = self.floors[j], self.floors[i]
        for k, fl in enumerate(self.floors):        # 标签按顺序重排，楼主永远第一
            if k == 0:
                fl["label"] = "楼主"
            elif re.fullmatch(r"\d+L", fl["label"] or ""):
                fl["label"] = f"{k}L"
        self.current = j
        self._refresh_list()
        self._load_floor(self.current)

    def pick_avatar(self):
        path = filedialog.askopenfilename(
            title="选择头像",
            filetypes=[("图片", "*.png *.jpg *.jpeg *.gif *.tif *.tiff"), ("所有文件", "*.*")])
        if path:
            self.var_avatar.set(path)
            self._update_preview()

    def _update_preview(self):
        path = self.var_avatar.get().strip()
        self._photo = None
        if not path or not Path(path).exists():
            self.lbl_preview.configure(text="（未选头像）" if not path else f"（找不到文件：{path}）", image="")
            return
        try:
            from PIL import Image, ImageTk
            im = Image.open(path).convert("RGBA")
            im.thumbnail((56, 56))
            self._photo = ImageTk.PhotoImage(im)
            self.lbl_preview.configure(image=self._photo, text="")
        except Exception:
            self.lbl_preview.configure(text=f"已选：{Path(path).name}", image="")

    def gen_times(self):
        self._save_current()
        start = self.floors[0]["time"] or "2026-12-08 21:00"
        auto_times(self.floors, start=start)
        self._load_floor(self.current)
        self.status.configure(text="已按楼层顺序生成时间")

    # ---------- 导入 / 导出 ----------
    def import_source(self):
        path = filedialog.askopenfilename(title="选择论坛体原文", filetypes=[("文本", "*.txt"), ("所有文件", "*.*")])
        if not path:
            return
        try:
            title, lock, floors = parse_source(path)
        except Exception as e:
            messagebox.showerror("导入失败", str(e))
            return
        if not messagebox.askyesno("确认", f"解析到 {len(floors)} 层，会替换当前编辑的内容。\n继续？"):
            return
        self.floors = floors
        self.current = 0
        if title:
            self.var_title.set(title)
        if lock:
            self.var_lock.set(lock)
        auto_times(self.floors)
        self._refresh_list()
        self._load_floor(0)
        self.status.configure(text=f"已从 {Path(path).name} 导入 {len(floors)} 层，接下来补 ID、头像和赞数")

    def open_json(self):
        path = filedialog.askopenfilename(title="打开 forum_data.json", filetypes=[("JSON", "*.json"), ("所有文件", "*.*")])
        if not path:
            return
        try:
            data = json.loads(read_text(path))
        except Exception as e:
            messagebox.showerror("打开失败", str(e))
            return
        floors = floors_from_json(data)
        if not floors:
            messagebox.showinfo("提示", "这个 json 里没有楼层。")
            return
        self.floors = floors
        self.current = 0
        self.var_title.set(data.get("threadTitle") or "")
        self.var_lock.set(data.get("lockNotice") or "")
        self._refresh_list()
        self._load_floor(0)
        self.status.configure(text=f"已打开 {Path(path).name}（{len(floors)} 层）")

    def export(self):
        self._save_current()
        problems = []
        for fl in self.floors:
            if not fl["userName"] and not fl["anon"]:
                problems.append(f"{fl['label']}：没填用户名（想匿名请勾选「匿名」）")
            if not fl["paragraphs"]:
                problems.append(f"{fl['label']}：正文是空的")
        if problems:
            messagebox.showwarning("还差一点", "\n".join(problems[:12]) + ("\n…" if len(problems) > 12 else ""))
            return

        default = self.project / "output" / "forum_data.json"
        path = filedialog.asksaveasfilename(
            title="导出 forum_data.json", defaultextension=".json",
            initialdir=str(default.parent if default.parent.exists() else self.project),
            initialfile="forum_data.json", filetypes=[("JSON", "*.json")])
        if not path:
            return
        data = build_data(self.var_title.get().strip(), self.var_lock.get().strip(), self.floors)
        try:
            out, copied, failed = export_json(data, path, copy_avatars=bool(self.var_copy.get()))
        except Exception as e:
            messagebox.showerror("导出失败", str(e))
            return
        msg = f"已导出 {len(data['floors'])} 层 →\n{out}"
        if copied:
            msg += f"\n已复制头像 {copied} 张到 头像/ 文件夹"
        if failed:
            msg += "\n\n头像有问题：\n" + "\n".join(failed[:8])
        msg += "\n\n接下来在 InDesign 里：\n首次排版 → import_forum.jsx\n只换 ID/头像 → update_cast.jsx"
        messagebox.showinfo("导出完成", msg)
        self.status.configure(text=f"已导出：{out}")


def main():
    project = sys.argv[1] if len(sys.argv) > 1 else None
    Editor(project).mainloop()


if __name__ == "__main__":
    main()
