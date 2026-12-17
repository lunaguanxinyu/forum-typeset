# -*- coding: utf-8 -*-
"""install_scripts.py — 把 indesign/ 里的 jsx 拷到 InDesign 的「脚本」面板目录。

脚本面板目录因系统、InDesign 版本、语言而不同，这里自动探测：
  Windows  %APPDATA%\\Adobe\\InDesign\\Version *\\<语言>\\Scripts\\Scripts Panel
  macOS    ~/Library/Preferences/Adobe InDesign/Version */Scripts/Scripts Panel

用法：
    python tools/install_scripts.py                 # 自动探测并拷贝
    python tools/install_scripts.py --list          # 只列出探测到的目录，不拷贝
    python tools/install_scripts.py --dir "D:\\我的脚本"   # 手动指定目录
"""
import argparse
import os
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "indesign"


def candidates():
    out = []
    home = Path.home()
    if os.name == "nt":
        appdata = os.environ.get("APPDATA")
        if appdata:
            base = Path(appdata) / "Adobe" / "InDesign"
            if base.is_dir():
                for ver in sorted(base.glob("Version *")):
                    for lang in ("zh_CN", "en_US"):
                        p = ver / lang / "Scripts" / "Scripts Panel"
                        if p.is_dir():
                            out.append(p)
                    # 个别版本语言目录不同，兜底扫一层
                    for p in ver.glob("*/Scripts/Scripts Panel"):
                        if p not in out:
                            out.append(p)
    else:
        base = home / "Library" / "Preferences" / "Adobe InDesign"
        if base.is_dir():
            for ver in sorted(base.glob("Version *")):
                p = ver / "Scripts" / "Scripts Panel"
                if p.is_dir():
                    out.append(p)
    return out


def main():
    ap = argparse.ArgumentParser(description="把 jsx 安装到 InDesign 脚本面板")
    ap.add_argument("--dir", help="手动指定脚本面板目录")
    ap.add_argument("--list", action="store_true", help="只列出探测到的目录，不拷贝")
    args = ap.parse_args()

    if not SRC.is_dir():
        sys.exit(f"找不到脚本源目录：{SRC}")

    targets = [Path(args.dir)] if args.dir else candidates()
    if not targets:
        print("没探测到 InDesign 脚本面板目录。")
        print("请先打开一次 InDesign（让它创建目录），或者手动拷贝：")
        print(f"  把 {SRC} 里的 *.jsx 复制到 InDesign 的「窗口 > 实用程序 > 脚本」面板所在文件夹。")
        print("  在脚本面板里右键 > 在资源管理器/访达中显示，即可看到该文件夹。")
        return

    print("探测到的脚本面板目录：")
    for t in targets:
        print("  " + str(t))
    if args.list:
        return

    target = targets[-1]            # 版本号最大的那个
    if args.dir and not target.is_dir():
        target.mkdir(parents=True, exist_ok=True)

    n = 0
    for f in sorted(SRC.glob("*.jsx")):
        shutil.copy2(f, target / f.name)
        n += 1
        print(f"  已安装 {f.name}")
    print(f"完成：{n} 个脚本 → {target}")
    print("在 InDesign 里：窗口 > 实用程序 > 脚本，双击即可运行。")


if __name__ == "__main__":
    main()
