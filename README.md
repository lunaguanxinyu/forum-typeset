# 论坛体排版工具箱（forum-typeset）

把「论坛体同人文」排成 InDesign 版面：问卷星收集的读者 ID + 头像，按楼层分配到原文的每一层，
自动生成带头像、用户名、赞数、引用块、分割线的论坛页面。

**你只需要提供原始素材、装一次环境、把脚本拖进 InDesign；剩下整理表格、跑流程、排错都可以交给大模型。**

---

## 一、谁做什么

| 事情 | 谁来做 | 备注 |
| --- | --- | --- |
| 提供原文 txt、问卷星导出 xlsx、头像附件 | **你** | 原始素材 |
| 建项目文件夹、摆好模板 | 大模型 | 也可以你自己建 |
| 把问卷导出整理成 `名单.csv` / `楼层匹配.csv`（读懂每层语气、给每层配人） | **大模型** | 你最后复核一眼 |
| 跑 `run.py` 各步、读输出、修正表格 | 大模型 | 命令行输出会告诉它哪里不对 |
| 装 Python + 依赖 | **你** | 一条命令 |
| 把 jsx 拖进 InDesign 脚本面板 | **你** | 一次性，拖一次就够 |
| 在 InDesign 里点运行、看结果 | **你** | |
| 调版式（间距、头像大小、分割线） | 大模型改脚本顶部常量 | 改完要重跑 `import_forum.jsx` |
| 排错（导出白底、链接丢失、楼层没配上人） | 大模型给方案 | 你执行 InDesign 里的操作 |

给大模型的现成提示词见 `docs/给大模型的提示词.md`，规范细节见 `docs/输入格式规范.md`。

---

## 二、你要做的四件事

### 1. 装环境

需要 Python 3.8+ 和 InDesign。在本文件夹打开终端运行：

```bash
pip install -r requirements.txt
```

### 2. 准备素材

新建一个项目文件夹（例如 `我的项目`），放三样东西：

```
我的项目/
├─ 内容.txt        论坛体原文（格式见 templates/内容模板.txt）
├─ 名单.xlsx       问卷星导出，直接用即可
└─ 头像原图/       问卷附件，文件名形如 序号12_头像_xxx.jpg
```

- 原文格式：`标题：xxx` → 楼主正文 → `#1L` / `#2L` …，末尾可加 `-------管理员已锁定-------`。
- 名单：问卷星导出就能用，脚本自动认「序号 / id / 属性」列。
- 头像：文件名里的 `序号N` 要和名单序号对上；没有头像的楼层会退回彩色圆点。
- 管理员楼层头像（可选）：项目根目录放 `管理员.jpg`。

> 这一步做完就可以把文件夹丢给大模型了，`名单.csv`、`楼层匹配.csv` 让它生成。

### 3. 把脚本放进 InDesign（一次性）

包里的 6 个脚本在 `indesign/` 文件夹：`import_forum.jsx`、`update_cast.jsx`、`place_shell.jsx`、
`add_bg.jsx`、`fix_opbox.jsx`、`check_links.jsx`。

1. 打开 InDesign，菜单 **窗口 > 实用程序 > 脚本**（英文版是 Window > Utilities > Scripts）。
2. 在脚本面板里随便右键点一项 → **在资源管理器中显示**（macOS 是「在访达中显示」）。
   弹出的就是脚本面板文件夹，Windows 上通常长这样：
   `%APPDATA%\Adobe\InDesign\Version 21.0-J\zh_CN\Scripts\Scripts Panel`
3. 把 `indesign/` 里的 **6 个 .jsx 文件拖进这个文件夹**（只要 .jsx，不要拖文件夹）。
4. 回到 InDesign 的脚本面板，右键 → **刷新**（或关掉面板再打开），
   在「用户」下面就能看到这 6 个脚本。

> 不想拷贝也行：**文件 > 脚本 > 其他脚本…** 直接选中 .jsx 运行，效果一样，只是每次都要选文件。

### 4. 在 InDesign 里排版

1. 打开或新建 **A5** 文档（页面尺寸、出血、页边距脚本都不改）。
2. 脚本面板里双击 `import_forum.jsx`，在弹出的文件选择框里选
   `我的项目/output/forum_data.json`。
3. 脚本会问要不要把「浏览器壳」从另一个 indd 复制到主页——**建议先选「否」**，
   排完后单独跑 `place_shell.jsx` 导入壳（它能处理壳放在壳文档主页上的情况，还会自动修链接）。
   自带的这个导入只认「壳在壳文档第 1 页」的情况，壳在主页上时会提示复制 0 个。
4. 排完后可以手工微调间距。

---

## 三、之后只换人 / 换头像

改 `名单.xlsx` 或 `楼层匹配.csv`（或者让大模型改）→

```bash
python run.py cast  --project 我的项目
python run.py build --project 我的项目
```

然后在 InDesign 里双击 **`update_cast.jsx`**（选同一个 json）。
它只替换用户名文字和头像链接，**不会重建文本框，你手调过的版式全部保留**。

> ⚠️ 不要再跑 `import_forum.jsx`：它会删掉名为「论坛排版」的文本框并整篇重建，手调会全部丢失。

### 其余脚本

| 脚本 | 作用 |
| --- | --- |
| `place_shell.jsx` | 把浏览器壳从另一个 indd 导入到主页：先报告壳在页面还是主页，再选源和目标主页，复制后自动修复丢链的图标 |
| `add_bg.jsx` | 在页面最底垫一层满版底色（默认 `#1F2430`），解决导出 PDF/图片出现白底 |
| `fix_opbox.jsx` | 只重新套一次主楼外框（框线跑到只剩用户名一行时用） |
| `check_links.jsx` | 只读体检：列出丢失/过期的链接，导出前跑一次 |

---

## 四、命令行流程（可以全交给大模型）

```bash
python run.py check   --project 我的项目     # 体检：缺什么会明确告诉你
python run.py avatars --project 我的项目     # 裁头像 → 头像_方/
python run.py cast    --project 我的项目     # 名单 + 楼层匹配 → floor_cast.json
python run.py build   --project 我的项目     # 原文 → output/forum_data.json
# 或者一条龙：python run.py all --project 我的项目
```

A4 版式（头像更大）加 `--avatar-size 40`。

跑完得到：`头像_方/`、`floor_cast.json`、`楼层匹配表.csv`（人工复核表）、
`output/forum_data.json`（InDesign 脚本要读的数据）、`output/forum_tagged.txt`。

> `python run.py install` 是可选的自动装脚本命令；默认不跑，脚本由你自己拖进脚本面板。

---

## 五、附：论坛体模板（浏览器壳）

`templates/论坛体模板/` 里是排版用的 InDesign 模板文档和它链接的图标素材：

```
templates/论坛体模板/
├─ 论坛体.indd        模板文档（页面设置 + 浏览器壳，不含任何正文和名单）
├─ 浏览器.svg          壳用到的图标，和 indd 放在同一目录
├─ 方形未选中.svg
└─ arrow-down.svg / close.svg / search.svg / favorite.svg …（共 15 个 svg）
```

用法：

1. 把整个 `论坛体模板` 文件夹下载到本地（**indd 和 svg 要放在一起**）。
2. 用 InDesign 打开 `论坛体.indd`，另存到你的项目里再改。
3. 排完版之后，双击 `place_shell.jsx` 导入壳：选这个 indd → 它会先报告壳在第 1 页还是主页上 →
   选源和目标主页 → 复制完成后选「是」修链接，指向同一个文件夹里的 svg。

> 如果打开时提示「链接缺失」：说明 indd 里记的是原作者机器上的绝对路径。
> 打开 `窗口 > 链接` 面板，选中缺失项 → 重新链接 → 指向同一文件夹里的同名 svg 即可
> （InDesign 通常会自己在文档所在文件夹里找到它们）。`place_shell.jsx` 导入时也会顺手修一遍。

---

## 六、常见问题

- **导出有白底、但预览看不出来**：先跑 `check_links.jsx`。InDesign 预览用缓存缩略图，链接丢了也「看起来正常」，导出时才变空白。有丢失项就在 `窗口 > 链接` 里重新链接；链接都正常就跑 `add_bg.jsx` 垫底色。
- **主楼灰框只剩用户名一行**：跑 `fix_opbox.jsx`。
- **某层掉了几行到下一页**：排版脚本会自动收紧；想手动控制，改 `import_forum.jsx` 顶部的 `COMPACT_FLOORS`。
- **楼层没配上人**：`楼层匹配.csv` 的「楼层」列必须和原文标签完全一致（`楼主`、`1L`、`2L`…）。`run.py cast` 会打印对不上的楼层。
- **头像没出来**：检查 `头像原图/` 里的文件名是不是 `序号N_头像_xxx`，以及序号在不在名单里。
- **脚本面板里看不到脚本**：确认拖的是 `.jsx` 文件本身，且拖进了「Scripts Panel」文件夹（不是上一级），然后右键刷新面板。

更多细节见 `docs/排错与版式.md`。

---

## 七、目录结构

```
forum-typeset/
├─ README.md              本文件
├─ SKILL.md               给大模型的说明书
├─ run.py                 分步总控
├─ requirements.txt
├─ tools/                 crop_avatars.py / make_cast.py / build_forum.py / install_scripts.py
├─ indesign/              6 个 jsx 脚本（拖进 InDesign 脚本面板）
├─ templates/             名单、楼层匹配、原文、config 模板 + 论坛体模板（indd + svg）
├─ examples/示例项目/      一套脱敏示例，可直接跑通
└─ docs/                  给大模型的提示词 / 输入格式规范 / 排错与版式
```

真实素材（问卷导出、头像、原文）不要提交到仓库，`.gitignore` 已经挡掉；
把项目文件夹放在仓库外，或者放在被忽略的 `我的项目/` 里。
