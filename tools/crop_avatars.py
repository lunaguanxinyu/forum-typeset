# -*- coding: utf-8 -*-
"""把问卷头像批量居中裁成正方形 / 圆形（透明底），输出到头像目录。

排版原理：InDesign 按图片自身分辨率换算物理尺寸（像素 ÷ dpi），
所以这里直接把图片存成"目标物理边长"，排版时不需要再缩放，最稳。
圆形以外的四个角是透明的，InDesign 会直接透出底色。

用法：
    python tools/crop_avatars.py --project 我的项目
    python tools/crop_avatars.py --project 我的项目 --size 40        # A4 版式
    python tools/crop_avatars.py --src 头像原图 --out 头像_方 --size 26 --dpi 300
    python tools/crop_avatars.py --project 我的项目 --square          # 保留方形不裁圆

头像文件命名要求：序号N_头像_任意.png/jpg（N = 问卷序号），例如
    序号12_头像_IMG_1234.jpg
脚本按"序号N"前缀与名单对应，文件名其余部分随意。
管理员头像：项目目录下的 管理员.jpg（或 --admin 指定），输出为 管理员.png。
"""
import argparse
import sys
from pathlib import Path

try:
    from PIL import Image, ImageDraw
except ImportError:
    sys.exit("缺少依赖 Pillow，请先运行：pip install -r requirements.txt")

SS = 4   # 圆形蒙版超采样倍数，边缘更平滑


def build_mask(px, round_mask):
    if not round_mask:
        return None
    big = Image.new("L", (px * SS, px * SS), 0)
    ImageDraw.Draw(big).ellipse([0, 0, px * SS - 1, px * SS - 1], fill=255)
    return big.resize((px, px), Image.LANCZOS)


def process(src, dst, px, dpi, mask):
    """居中裁正方形 → 缩放 → 套圆形蒙版 → 存 PNG（带 dpi）"""
    im = Image.open(src)
    im.load()
    if im.mode in ("RGBA", "LA", "P"):        # 原图透明底先铺白，避免边缘发黑
        im = im.convert("RGBA")
        bg = Image.new("RGB", im.size, (255, 255, 255))
        bg.paste(im, mask=im.split()[-1])
        im = bg
    else:
        im = im.convert("RGB")

    w, h = im.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    im = im.crop((left, top, left + side, top + side))
    im = im.resize((px, px), Image.LANCZOS)

    if mask is not None:                      # 圆形以外透明
        im = im.convert("RGBA")
        im.putalpha(mask)

    im.save(dst, "PNG", dpi=(dpi, dpi))       # 写入 pHYs：像素 ÷ dpi = 目标物理尺寸


def main():
    ap = argparse.ArgumentParser(description="问卷头像 → 圆形透明底 PNG")
    ap.add_argument("--project", help="项目目录（自动取 <项目>/头像原图 → <项目>/头像_方）")
    ap.add_argument("--src", help="头像原图目录（默认 <项目>/头像原图）")
    ap.add_argument("--out", help="输出目录（默认 <项目>/头像_方）")
    ap.add_argument("--size", type=float, default=26.0, help="头像边长 pt（默认 26，A5 版式；A4 用 40）")
    ap.add_argument("--dpi", type=int, default=300, help="输出 dpi（默认 300）")
    ap.add_argument("--square", action="store_true", help="保留方形，不裁圆")
    ap.add_argument("--admin", help="管理员头像原图（默认 <项目>/管理员.jpg）")
    args = ap.parse_args()

    if not args.project and not (args.src and args.out):
        ap.error("请给 --project，或同时给 --src 和 --out")

    proj = Path(args.project) if args.project else None
    src = Path(args.src) if args.src else (proj / "头像原图")
    out = Path(args.out) if args.out else (proj / "头像_方")
    admin_src = Path(args.admin) if args.admin else (proj / "管理员.jpg" if proj else None)

    if not src.is_dir():
        sys.exit(f"找不到头像原图目录：{src}\n"
                 f"请把问卷附件放进这个目录，文件名形如 序号12_头像_xxx.jpg")

    px = max(8, int(round(args.size * args.dpi / 72)))
    mask = build_mask(px, not args.square)
    out.mkdir(parents=True, exist_ok=True)

    ok = fail = 0
    for f in sorted(src.iterdir()):
        if not f.is_file():
            continue
        try:
            process(f, out / (f.stem + ".png"), px, args.dpi, mask)   # 统一转 PNG，InDesign 放置更稳
            ok += 1
        except Exception as e:                     # 读不出来的跳过，不影响其它头像
            print(f"  ! 跳过 {f.name}：{e}")
            fail += 1

    admin_note = ""
    if admin_src and admin_src.exists():
        try:
            process(admin_src, out / "管理员.png", px, args.dpi, mask)
            admin_note = "；管理员头像 → 管理员.png"
        except Exception as e:
            admin_note = f"；管理员头像处理失败：{e}"
    else:
        admin_note = "；未找到管理员头像（管理员楼层将不带头像）"

    print(f"完成：{ok} 张 → {out}/（{px}px @ {args.dpi}dpi = {args.size:g}pt，"
          + ("圆形透明底" if mask else "方形")
          + (f"，失败 {fail} 张" if fail else "")
          + admin_note)


if __name__ == "__main__":
    main()
