# -*- coding: utf-8 -*-
"""run.py — 论坛体排版全流程总控（分步执行，每步都能单独跑）

    python run.py all      --project 我的项目      # 一条龙：体检 → 头像 → 名单 → 数据
    python run.py check    --project 我的项目      # 只体检输入
    python run.py avatars  --project 我的项目      # 只裁头像
    python run.py cast     --project 我的项目      # 只生成 floor_cast.json
    python run.py build    --project 我的项目      # 只生成 forum_data.json
    python run.py install                         # 【可选】把 jsx 自动拷进 InDesign 脚本面板
                                                  #   默认不跑这一步：脚本由你自己拖进脚本面板文件夹

项目目录里应该放：
    内容.txt            论坛体原文（格式见 templates/内容模板.txt）
    名单.xlsx           问卷星导出即可（或 名单.csv）
    楼层匹配.csv        楼层 → 问卷序号（格式见 templates/楼层匹配模板.csv）
    头像原图/           问卷附件，文件名形如 序号12_头像_xxx.jpg
    管理员.jpg          可选，管理员楼层头像
    config.json         可选，时间/标题等参数

跑完会得到：
    头像_方/            裁好的圆形透明底头像
    floor_cast.json     楼层 → 用户的映射
    楼层匹配表.csv      人工复核表
    output/forum_data.json   InDesign 脚本要读的数据
"""
import argparse
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
TOOLS = ROOT / "tools"
PY = sys.executable


def run(script, *args):
    cmd = [PY, str(TOOLS / script), *[str(a) for a in args]]
    print("\n$ " + " ".join(cmd[1:]), flush=True)   # flush：保证命令先于子进程输出显示
    r = subprocess.run(cmd)
    if r.returncode != 0:
        sys.exit(f"\n✗ 步骤失败：{script}（退出码 {r.returncode}）")


def find_people(proj):
    for cand in ("名单.xlsx", "名单.csv"):
        if (proj / cand).exists():
            return proj / cand
    return None


def step_check(proj, args):
    print("=== 体检 ===")
    ok = True

    def need(cond, msg, hint=""):
        nonlocal ok
        if cond:
            print("  ✓ " + msg)
        else:
            ok = False
            print("  ✗ " + msg)
            if hint:
                print("      " + hint)

    need(proj.is_dir(), f"项目目录：{proj}")
    if not proj.is_dir():
        return False

    need((proj / "内容.txt").exists(), "内容.txt（论坛体原文）",
         "格式见 templates/内容模板.txt：标题：xxx → 楼主正文 → #1L / #2L …")
    people = find_people(proj)
    need(people is not None, "名单.xlsx 或 名单.csv",
         "问卷星导出即可；或照 templates/名单模板.csv 填")
    need((proj / "楼层匹配.csv").exists(), "楼层匹配.csv",
         "照 templates/楼层匹配模板.csv 填：楼层,语气/立场标注,属性归类,问卷序号,备注")
    src_dir = proj / "头像原图"
    n_av = len([f for f in src_dir.iterdir() if f.is_file()]) if src_dir.is_dir() else 0
    need(n_av > 0, f"头像原图/（当前 {n_av} 个文件）",
         "文件名形如 序号12_头像_xxx.jpg，序号要和名单对上")

    try:
        import PIL  # noqa: F401
        print("  ✓ Pillow 已安装")
    except ImportError:
        ok = False
        print("  ✗ 缺少 Pillow → pip install -r requirements.txt")
    if people and people.suffix.lower() in (".xlsx", ".xlsm"):
        try:
            import openpyxl  # noqa: F401
            print("  ✓ openpyxl 已安装")
        except ImportError:
            ok = False
            print("  ✗ 读 xlsx 需要 openpyxl → pip install -r requirements.txt"
                  "（或把名单另存为 名单.csv）")

    if not ok:
        print("\n体检没通过，把上面标 ✗ 的补齐再继续。")
    else:
        print("\n体检通过，可以继续：python run.py all --project " + str(proj))
    return ok


def main():
    ap = argparse.ArgumentParser(description="论坛体排版全流程")
    ap.add_argument("step", choices=["check", "avatars", "cast", "build", "install", "all"],
                    help="要执行的步骤")
    ap.add_argument("--project", default=".", help="项目目录（默认当前目录）")
    ap.add_argument("--avatar-size", type=float, default=26.0,
                    help="头像边长 pt（默认 26，A5 版式；A4 版式用 40）")
    ap.add_argument("--dpi", type=int, default=300, help="头像输出 dpi（默认 300）")
    args = ap.parse_args()

    proj = Path(args.project).resolve()
    step = args.step

    if step in ("check", "all"):
        if not step_check(proj, args) and step == "all":
            sys.exit(1)

    if step in ("avatars", "all"):
        print("\n=== 1/3 裁头像 ===")
        run("crop_avatars.py", "--project", proj, "--size", args.avatar_size, "--dpi", args.dpi)

    if step in ("cast", "all"):
        print("\n=== 2/3 名单 → 楼层映射 ===")
        run("make_cast.py", "--project", proj)

    if step in ("build", "all"):
        print("\n=== 3/3 原文 → 排版数据 ===")
        src = proj / "内容.txt"
        if not src.exists():
            sys.exit(f"找不到原文：{src}")
        cast = proj / "floor_cast.json"
        build_args = [src, "-o", proj / "output"]
        if cast.exists():
            build_args += ["-k", cast]
        cfg = proj / "config.json"
        if cfg.exists():
            build_args += ["-c", cfg]
        run("build_forum.py", *build_args)

    if step == "install":
        print("\n=== 可选：自动安装 InDesign 脚本 ===")
        print("（默认不需要：把 indesign/ 里的 jsx 自己拖进脚本面板文件夹即可）")
        run("install_scripts.py")

    if step in ("build", "all"):
        print("\n=== 接下来在 InDesign 里 ===")
        print("  1) 打开（或新建）A5 文档，页面设置保持默认")
        print("  2) 窗口 > 实用程序 > 脚本 → 双击 import_forum.jsx → 选 "
              + str(proj / "output" / "forum_data.json"))
        print("     （脚本还没放进脚本面板？见 README「把脚本放进 InDesign」一节）")
        print("  3) 以后只换人/换头像时：改 名单 / 楼层匹配.csv → python run.py cast + build")
        print("     → 双击 update_cast.jsx（只换 ID 和头像，不动版式）")
        print("  4) 导出前双击 check_links.jsx 确认没有丢失的链接；")
        print("     导出有白底就再跑 add_bg.jsx")


if __name__ == "__main__":
    main()
