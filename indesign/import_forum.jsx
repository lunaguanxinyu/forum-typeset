// import_forum.jsx — 在 InDesign 中运行：窗口 > 实用程序 > 脚本 面板双击，或 文件 > 脚本 > 其他脚本…
// 读取 build_forum.py 生成的 forum_data.json，在当前打开的文档中逐楼排版。
// 不修改页面尺寸/出血/页边距/对页设置，字号与缩进按页面尺寸自动适配（A5/A4）。

#target indesign

(function () {
    var jsonFile = File.openDialog("选择 forum_data.json", "*.json");
    if (!jsonFile) return;
    jsonFile.encoding = "UTF-8";
    jsonFile.open("r");
    var raw = jsonFile.read();
    jsonFile.close();
    var data = eval("(" + raw + ")"); // ExtendScript 无原生 JSON，文件内容可信

    // ---------- 运行日志：写到 JSON 同目录的 forum_run.log，排错用 ----------
    var logLines = [], logPath = "";
    try { logPath = jsonFile.parent.fsName + "/forum_run.log"; } catch (eLp) { logPath = ""; }
    function log(s) { try { logLines.push(String(s)); } catch (eL) {} }
    function writeLog() {
        if (!logPath) return;
        try {
            var lf = new File(logPath);
            lf.encoding = "UTF-8";
            lf.open("w");
            lf.write(logLines.join("\r"));
            lf.close();
        } catch (eLog) {}
    }
    var withAvatar = 0;
    for (var ai = 0; ai < data.floors.length; ai++) { if (data.floors[ai].avatar) withAvatar++; }
    log("读取：" + jsonFile.fsName);
    log("楼层数=" + data.floors.length + "，带 avatar 字段=" + withAvatar);
    log("首楼 ID=" + data.floors[0].userName + "｜avatar=" + data.floors[0].avatar);
    writeLog();

    // ---------- 使用当前文档，保留 A5 / 出血 / 页边距 ----------
    var doc = app.activeDocument;
    if (!doc) doc = app.documents.add();
    // 顺序很重要：先开"页面随机排布"，再开对页，否则已有的重叠页面不会被重排
    try { doc.documentPreferences.allowPageShuffle = true; } catch (eShuffle) {}
    try { doc.documentPreferences.facingPages = true; } catch (eFP) {}   // 恢复双页（对页）布局

    // ---------- 清掉上次运行留下的框架，避免重跑时新旧内容叠在一起 ----------
    var removedOld = 0;
    for (var rf = doc.textFrames.length - 1; rf >= 0; rf--) {
        var oldFrame = doc.textFrames.item(rf);
        var oldName = "";
        try { oldName = oldFrame.name; } catch (eOldN) {}
        if (oldName === "论坛排版") { try { oldFrame.remove(); removedOld++; } catch (eOldR) {} }
    }
    if (removedOld) log("清理上次遗留的文本框 " + removedOld + " 个");

    // ---------- 可选：把浏览器壳（另一个 indd）复制到主页 ----------
    // 源：壳文档的「主页」有元素就用主页（逐页对应，正反面各放各的），没有才用第 1 页；
    //     主页导完后，如果壳文档第 1 页还有元素（svg 图标常在这里），会问要不要一起导。
    // 复制后：修链接（链接原位置 → 壳 indd 所在文件夹 → 子文件夹）；
    //     如果图形没跟过来（源有链接、新元素是空框），按源链接把文件重新置入。
    var shStat = { copied: 0, failed: 0, fixed: 0, placed: 0, noGraphic: 0, missing: {} };

    function shAllLinks(it, out) {
        out = out || [];
        try { if (it.itemLink && it.itemLink.isValid) out.push(it.itemLink); } catch (e1) {}
        try {
            var ag = it.allGraphics;
            for (var i1 = 0; i1 < ag.length; i1++) {
                try { var g1 = ag.item(i1); if (g1.itemLink && g1.itemLink.isValid) out.push(g1.itemLink); } catch (e2) {}
            }
        } catch (e3) {}
        try {
            var gs = it.graphics;
            for (var i2 = 0; i2 < gs.length; i2++) {
                try { var g2 = gs.item(i2); if (g2.itemLink && g2.itemLink.isValid) out.push(g2.itemLink); } catch (e4) {}
            }
        } catch (e5) {}
        try {
            var kids = it.pageItems;
            for (var i3 = 0; i3 < kids.length; i3++) {
                try { shAllLinks(kids.item(i3), out); } catch (e6) {}
            }
        } catch (e7) {}
        return out;
    }

    function shFindFile(name, dirs, origPath) {
        try { if (origPath) { var o = new File(origPath); if (o.exists) return o; } } catch (e1) {}
        for (var i = 0; i < dirs.length; i++) {
            try { var f = new File(dirs[i].fsName + "/" + name); if (f.exists) return f; } catch (e2) {}
        }
        return null;
    }

    function shCopyItems(items, targetPage, dirs) {
        for (var i = 0; i < items.length; i++) {
            var src = items.item(i);
            var srcLinks = shAllLinks(src);
            var srcInfo = [];
            for (var a = 0; a < srcLinks.length; a++) {
                var nm = "", fp = "";
                try { nm = srcLinks[a].name; } catch (e1) {}
                try { fp = srcLinks[a].filePath ? srcLinks[a].filePath.fsName : ""; } catch (e2) {}
                srcInfo.push({ name: nm, path: fp });
            }

            var ni = null;
            try { ni = src.duplicate(targetPage); } catch (eDup) { shStat.failed++; continue; }
            if (!ni) { shStat.failed++; continue; }
            shStat.copied++;

            var newLinks = shAllLinks(ni);
            if (srcInfo.length > 0 && newLinks.length === 0) {
                // 图形没跟过来：按源链接把文件重新置入这个框
                var done = false;
                for (var b = 0; b < srcInfo.length && !done; b++) {
                    if (!srcInfo[b].name) continue;
                    var f = shFindFile(srcInfo[b].name, dirs, srcInfo[b].path);
                    if (!f) { shStat.missing[srcInfo[b].name] = 1; continue; }
                    try { ni.place(f); done = true; shStat.placed++; } catch (ePl) {
                        try {
                            var kids2 = ni.pageItems;
                            if (kids2 && kids2.length > 0) { kids2.item(0).place(f); done = true; shStat.placed++; }
                        } catch (ePl2) {}
                    }
                    if (!done) shStat.missing[srcInfo[b].name] = 1;
                }
                if (!done) shStat.noGraphic++;
            } else {
                for (var c = 0; c < newLinks.length; c++) {
                    var lk = newLinks[c], st;
                    try { st = lk.status; } catch (eSt) { continue; }
                    if (st === LinkStatus.NORMAL || st === LinkStatus.LINK_EMBEDDED) continue;
                    var fn = "";
                    try { fn = lk.name; } catch (eNm) {}
                    if (!fn) continue;
                    var fp2 = "";
                    try { fp2 = lk.filePath ? lk.filePath.fsName : ""; } catch (eFp) {}
                    var f2 = shFindFile(fn, dirs, fp2);
                    if (f2) {
                        try { lk.relink(f2); shStat.fixed++; } catch (eRl) { shStat.missing[fn] = 1; }
                    } else {
                        shStat.missing[fn] = 1;
                    }
                }
            }
        }
    }

    var wantShell = false;
    try { wantShell = confirm("要把浏览器壳 .indd 复制到主页 吗？\n\n⚠ 已知问题：模板带 svg 图标时，自动导入会出现「框来了、图没来」。\n带 svg 的模板请选「否」，手动复制粘贴 + 补链接（见 README 第五节）。\n\n是：选择壳文件自动导入（仅建议用于不含 svg 的纯框线模板）\n否：跳过（手动放好壳）"); } catch (eC) {}
    if (wantShell) {
        var shellFile = File.openDialog("选择浏览器壳 .indd", "*.indd");
        if (shellFile) {
            try {
                var shellDoc = app.open(shellFile);
                try { app.scriptPreferences.measurementUnit = MeasurementUnits.POINTS; } catch (eMU0) {}

                // 目标主页：优先当前文档第 1 页实际套用的主页
                var shMaster = null;
                try {
                    if (doc.pages.length > 0) {
                        var shAM = doc.pages.item(0).appliedMaster;
                        if (shAM && shAM.isValid) shMaster = shAM;
                    }
                } catch (eAM) {}
                if (!shMaster || !shMaster.isValid) shMaster = doc.masterSpreads.item(0);
                if (!shMaster || !shMaster.isValid) shMaster = doc.masterSpreads.add();

                // 目标主页有没有被页面套用（没被套用的话，壳不会显示在页面上）
                var shApplied = 0, shP;
                try {
                    for (shP = 0; shP < doc.pages.length; shP++) {
                        var shPg = doc.pages.item(shP);
                        var shPM = shPg.appliedMaster;
                        if (shPM && shPM.isValid && String(shPM.id) === String(shMaster.id)) shApplied++;
                    }
                } catch (eAP) {}
                var shSizeNote = "";
                try {
                    var shSW = Number(shellDoc.documentPreferences.pageWidth);
                    var shSH = Number(shellDoc.documentPreferences.pageHeight);
                    var shDW = Number(doc.documentPreferences.pageWidth);
                    var shDH = Number(doc.documentPreferences.pageHeight);
                    if (Math.abs(shSW - shDW) > 1 || Math.abs(shSH - shDH) > 1) {
                        shSizeNote = "\n⚠ 页面尺寸不同：壳 " + shSW.toFixed(0) + "×" + shSH.toFixed(0) +
                                     "pt，目标文档 " + shDW.toFixed(0) + "×" + shDH.toFixed(0) + "pt，壳元素可能落在页面外。";
                    }
                } catch (eSz) {}

                // 候选素材目录：壳 indd 所在文件夹 + 子文件夹（最多两层）
                var shDirs = [], shD, shQ;
                try { shDirs.push(shellFile.parent); } catch (eLD) {}
                try {
                    var shSubs = shellFile.parent.getFiles();
                    for (shD = 0; shD < shSubs.length; shD++) {
                        if (shSubs[shD] instanceof Folder) {
                            shDirs.push(shSubs[shD]);
                            try {
                                var shSubs2 = shSubs[shD].getFiles();
                                for (shQ = 0; shQ < shSubs2.length; shQ++) {
                                    if (shSubs2[shQ] instanceof Folder) shDirs.push(shSubs2[shQ]);
                                }
                            } catch (eS2) {}
                        }
                    }
                } catch (eS1) {}

                // 源页：先看壳文档主页（跨页的每一页各算一页），主页没元素再退回第 1 页
                var shSrcPages = [], shI, shJ;
                try {
                    for (shI = 0; shI < shellDoc.masterSpreads.length; shI++) {
                        var shMS = shellDoc.masterSpreads.item(shI);
                        for (shJ = 0; shJ < shMS.pages.length; shJ++) {
                            var shIt = shMS.pages.item(shJ).pageItems;
                            if (shIt.length > 0) shSrcPages.push(shIt);
                        }
                    }
                } catch (eSM) {}
                var shSrcLabel = "主页";
                if (shSrcPages.length === 0) {
                    shSrcLabel = "第 1 页";
                    try {
                        if (shellDoc.pages.length > 0) shSrcPages.push(shellDoc.pages.item(0).pageItems);
                    } catch (eSP) {}
                }

                // 逐页对应复制（正反面各放各的壳）
                var shPairs = 0;
                var shN = Math.min(shSrcPages.length, shMaster.pages.length);
                for (var mp = 0; mp < shN; mp++) {
                    shCopyItems(shSrcPages[mp], shMaster.pages.item(mp), shDirs);
                    shPairs++;
                }

                // 主页导完后，壳文档第 1 页还有元素（svg 图标常在这里）→ 问要不要一起导
                var shPageLeft = 0, shExtra = 0;
                try { if (shellDoc.pages.length > 0) shPageLeft = shellDoc.pages.item(0).pageItems.length; } catch (ePL) {}
                if (shSrcLabel === "主页" && shPageLeft > 0) {
                    if (confirm("壳文档第 1 页还有 " + shPageLeft + " 个元素（svg 图标可能在这里）。\n\n要一起导入到目标主页的第 1 页吗？")) {
                        try {
                            shCopyItems(shellDoc.pages.item(0).pageItems, shMaster.pages.item(0), shDirs);
                            shExtra = shPageLeft;
                        } catch (eEx) {}
                    }
                }

                try { shellDoc.close(SaveOptions.NO); } catch (eClose) {}

                var shMasterName = "?";
                try { shMasterName = shMaster.name; } catch (eMN) {}
                var shMissList = [];
                for (var shM in shStat.missing) shMissList.push(shM);

                var shMsg = "已复制 " + shStat.copied + " 个壳元素\n来源：壳文档" + shSrcLabel +
                            "（页对页 " + shPairs + " 组）" + (shExtra ? "，另加第 1 页 " + shExtra + " 个" : "") +
                            "\n目标主页：" + shMasterName + "（被 " + shApplied + " 个页面套用）" + shSizeNote;
                if (shStat.failed) shMsg += "\n复制失败 " + shStat.failed + " 个";
                if (shStat.placed) shMsg += "\n图形没跟过来、已重新置入 " + shStat.placed + " 个";
                if (shStat.fixed) shMsg += "\n已修复链接 " + shStat.fixed + " 个";
                if (shStat.noGraphic) shMsg += "\n⚠ 有 " + shStat.noGraphic + " 个元素没能补上图";
                if (shMissList.length) {
                    shMsg += "\n\n仍然缺失 " + shMissList.length + " 个：\n" + shMissList.slice(0, 10).join("\n") +
                             (shMissList.length > 10 ? "\n…" : "") +
                             "\n请在 窗口 > 链接 里重新链接（把 svg 放到壳 indd 同一文件夹或子文件夹，重新导一次即可自动修好）。";
                }

                if (shApplied === 0 && doc.pages.length > 0) {
                    if (confirm(shMsg + "\n\n⚠ 目标主页没有被任何页面套用，壳不会显示在页面上。\n\n要把「" + shMasterName + "」套用到全部页面吗？")) {
                        var shOK = 0;
                        for (var shQ2 = 0; shQ2 < doc.pages.length; shQ2++) {
                            try { doc.pages.item(shQ2).appliedMaster = shMaster; shOK++; } catch (eSet) {}
                        }
                        shMsg += "\n已套用到 " + shOK + " 个页面";
                    }
                }
                alert(shMsg);
            } catch (eShell) {
                alert("自动导入失败：" + eShell.message + "\n请手动复制：壳文件全选 → 复制 → 本文件主页粘贴。");
            }
        }
    }

    // 统一脚本测量单位为点：文档标尺是毫米时，读到的 pageWidth 会是 148 而非 419
    try { app.scriptPreferences.measurementUnit = MeasurementUnits.POINTS; } catch (eMU) {}

    var PW = Number(doc.documentPreferences.pageWidth);
    var PH = Number(doc.documentPreferences.pageHeight);
    if (PW < 250) { PW = PW * 72 / 25.4; PH = PH * 72 / 25.4; }   // 仍是毫米时兜底换算

    // 根据页面宽度自动选参数：A5 ≈ 419pt，A4 ≈ 595pt
    var small = PW < 480;
    var AVATAR = small ? 26 : 40;
    var SZ = small
        ? { title: 15, user: 10, meta: 8, body: 10, bodyLead: 16.5, reply: 9,
            quote: 8.5, quoteLead: 14, lock: 8.5 }
        : { title: 19, user: 12, meta: 8.5, body: 10.5, bodyLead: 18, reply: 9.5,
            quote: 9, quoteLead: 15, lock: 9 };

    // ===== 版心：按标尺读数设定（单位 mm，从页面左上角量起）=====
    // 左 10、右对称 10；上边界在标尺 30，下边界在标尺 200
    var MM = 72 / 25.4;
    var M_TOP = 30, M_SIDE = 10;
    var BOTTOM_POS = 200;                       // 下边界的标尺读数
    var PH_MM = PH / MM;
    var botGap = PH_MM - BOTTOM_POS;            // 换算成下边距
    var M_BOTTOM = (botGap >= 6 && botGap <= 20) ? botGap : 16;   // 非 A5 页面时退回常规下边距
    var TOPM = M_TOP * MM;
    var BOTM = M_BOTTOM * MM;
    var SIDE = M_SIDE * MM;
    // ===== 内容在文本框内居中：左右留白取同一个值 =====
    var CONTENT_PAD = small ? 18 : 26;   // 内容左右留白（pt），左右一致即居中
    var BODY_INDENT = CONTENT_PAD;
    // ===== 头像 / ID 位置：调这几个数即可 =====
    var AVATAR_X = CONTENT_PAD + 4;    // 头像左边缘距版心左的距离（pt）
    var AVATAR_Y = -AVATAR * 0.05;     // 头像垂直偏移：负值向下、正值向上（pt）
    var ID_Y = AVATAR * 0.3;           // 用户名垂直偏移（圆点方案）：正值向上（pt）
    var ID_Y_IMG = AVATAR * 0.36;      // 用户名垂直偏移（头像图片方案）：图片底边贴基线，中心更高
    var OP_USER_DROP = 12;             // 楼主那一行（头像 + ID）整体下移（pt），想更靠下就调大
    var OP_BOX_TOP = 18;               // 主楼框线离段落顶部的距离（pt），调大 = 框线往上移
    var HIDE_FRAME_EDGES = true;       // 屏幕显示：隐藏头像/图标外框的蓝框（不影响导出）
    var AUTO_COMPACT = true;           // 某层只有几行掉到下一页时，自动把这层收紧一点
    var COMPACT_MAX_LINES = 4;         // 掉到下一页的行数超过这个就不压（压不回来）
    var COMPACT_LEAD_K = 0.92;         // 压缩时行距乘的系数（越小收得越紧）
    var COMPACT_FLOORS = [];           // 手动指定要收紧的楼层，如 ["6L", "7L", "8L", "9L", "10L"]
    var NO_SEP_FLOORS = [];            // 手动指定"不画分割线"的楼层（该层末尾那条），如 ["6L", "7L"]
    var DROP_SEP_BOTTOM = true;        // 自动去掉落在页面最下方的分割线
    var DROP_SEP_TOP = false;          // 自动去掉独占页顶的分割线
    var ID_GAP_PT = small ? 2 : 3;     // 头像与 ID 之间的间隙（pt）：用缩小的全角空格实现，调这个数即可
    var ID_GAP_CHAR = "\u3000";        // 全角空格（所有中文字体都有，不会缺字），宽度 = 字号
    var USE_AVATAR_IMG = true;         // 头像图片开关：true=用裁好的圆形头像；false=一律用彩色圆点
    var MAX_PAGES = 60;                // 自动加页硬上限：超过就停手并提示，防止无限加页
    var FRAME_W = PW - SIDE * 2;

    // ===== 板块名（标题上方的灰色小字，左对齐）=====
    var BOARD_NAME = "竞境有区>舟er复始>槽来槽往>>";
    // ===== 主楼（楼主发言）专用：收窄宽度 + 放大行距/段距，并自动拟合到两页 =====
    var OP_NARROW = small ? 10 : 14;   // 主楼内容左右各收窄（pt）
    var OP_FIT_PAGES = 2;              // 主楼目标占用页数
    var OP_MIN_K = 1.1;                // 主楼行距倍数下限（比正文略松）
    var OP_MAX_K = 1.25;               // 主楼行距倍数上限：再大就成"隔行空一行"，宁可不铺满
    var OP_SA = small ? 8 : 9;         // 主楼正文段后距（pt），固定值

    // 文本框边界：统一按版心，不读文档页边距（避免不同页内外侧不一致）
    function boundsOf() {
        return [TOPM, SIDE, PH - BOTM, PW - SIDE];
    }

    // 清理上一次脚本生成的文本框，避免重叠（按名称或使用"论坛-"样式识别）
    for (var k = doc.textFrames.length - 1; k >= 0; k--) {
        var tf = doc.textFrames.item(k), drop = false;
        try { if (tf.name === "论坛排版") drop = true; } catch (eN) {}
        if (!drop) {
            try {
                var st = tf.paragraphs.item(0).appliedParagraphStyle;
                if (st && st.name && st.name.indexOf("论坛-") === 0) drop = true;
            } catch (eS) {}
        }
        if (drop) { try { tf.remove(); } catch (eR) {} }
    }

    // ---------- 检测页面重叠（对页文档里右页叠在左页上）----------
    function pagesOverlap() {
        try {
            for (var si = 0; si < doc.spreads.length; si++) {
                var sp = doc.spreads.item(si);
                for (var a = 0; a < sp.pages.length; a++) {
                    for (var b = a + 1; b < sp.pages.length; b++) {
                        var ba = sp.pages.item(a).bounds, bb = sp.pages.item(b).bounds;
                        if (ba[1] < bb[3] - 0.5 && bb[1] < ba[3] - 0.5) return true;   // 水平方向有重叠
                    }
                }
            }
        } catch (eOv) {}
        return false;
    }
    if (pagesOverlap()) {
        var rebuild = false;
        try {
            rebuild = confirm("检测到页面重叠（右页叠在左页上）。\n\n" +
                "要删除第 2 页及之后的页面、重新生成吗？\n" +
                "脚本会按内容重新排版并自动补齐页数。\n\n" +
                "是：重建页面\n否：保持现状继续");
        } catch (eC2) {}
        if (rebuild) {
            for (var pi2 = doc.pages.length - 1; pi2 >= 1; pi2--) {
                try { doc.pages.item(pi2).remove(); } catch (eRm) {}
            }
        }
    }

    // ---------- 中文字体：避免缺失字形保护的彩色小方块 ----------
    var fontNames = ["SimSun", "宋体", "Microsoft YaHei", "微软雅黑", "SimHei", "Noto Sans CJK SC"];
    var cnFont = null;
    for (var f = 0; f < fontNames.length; f++) {
        var fnt = app.fonts.itemByName(fontNames[f]);
        if (fnt.isValid) { cnFont = fnt; break; }
    }
    function setRegular(target) {
        if (!cnFont) return;
        var styles = ["Regular", "常规", "Roman", "Normal", "Book"];
        for (var s = 0; s < styles.length; s++) {
            try { target.fontStyle = styles[s]; if (target.fontStyle === styles[s]) break; } catch (eStyle) {}
        }
    }
    // 黑体（标题用）
    var heiNames = ["SimHei", "黑体", "Microsoft YaHei", "微软雅黑"];
    var heiFont = null;
    for (var hf = 0; hf < heiNames.length; hf++) {
        var hfnt = app.fonts.itemByName(heiNames[hf]);
        if (hfnt.isValid) { heiFont = hfnt; break; }
    }
    if (cnFont) {
        try { doc.textDefaults.appliedFont = cnFont; } catch (eFont) {}
        setRegular(doc.textDefaults);
    }

    // ---------- 颜色 ----------
    function hexToRgb(hex) {
        hex = hex.replace("#", "");
        return [parseInt(hex.substr(0, 2), 16), parseInt(hex.substr(2, 2), 16), parseInt(hex.substr(4, 2), 16)];
    }
    function swatch(hex, name) {
        var sw = doc.colors.itemByName(name || ("论坛色_" + hex));
        if (!sw.isValid) {
            sw = doc.colors.add({
                name: name || ("论坛色_" + hex), model: ColorModel.PROCESS,
                space: ColorSpace.RGB, colorValue: hexToRgb(hex)
            });
        }
        return sw;
    }
    var cGray = swatch("#808080", "论坛灰"), cLightGray = swatch("#D9D9D9", "论坛浅灰"),
        cHairline = swatch("#DCDCDC", "论坛分隔线"), cShade = swatch("#F5F5F5", "论坛引用底"),
        cOpBox = swatch("#BFBFBF", "论坛主楼框");

    // ---------- 段落样式（每次运行覆盖属性，保证参数随页面尺寸更新）----------
    function ensurePS(name, props) {
        var ps = doc.paragraphStyles.itemByName(name);
        if (ps.isValid) { try { ps.remove(); } catch (eRmv) {} }   // 重建，清除旧属性残留
        ps = doc.paragraphStyles.add({ name: name });
        if (cnFont) {
            try { ps.appliedFont = cnFont; } catch (eFont2) {}
            setRegular(ps);
        }
        if (props) for (var k in props) { try { ps[k] = props[k]; } catch (e) {} }
        return ps;
    }

    // 头像与 ID 之间不再用制表符：制表位刚好等于圆点宽度时会跳到下一个默认制表位，
    // 中间出现一大段空白。现在改用一个缩小的全角空格，宽度 = ID_GAP_PT

    // 标题：黑体 + 靠左对齐
    var stTitle = ensurePS("论坛-标题", {
        pointSize: SZ.title, fontStyle: "Bold", justification: Justification.LEFT_ALIGN,
        spaceAfter: small ? 20 : 30, ruleBelow: true, ruleBelowWeight: 0.75, ruleBelowColor: cLightGray,
        ruleBelowOffset: small ? 8 : 10          // 标题下的线离标题远一点（调这个数）
    });
    if (heiFont) { try { stTitle.appliedFont = heiFont; } catch (eHei) {} }
    var stUser = ensurePS("论坛-用户名", {
        pointSize: SZ.user, fontStyle: "Bold", leading: SZ.user + 7,   // 固定行距：大头像不撑高行
        spaceBefore: small ? 18 : 24, spaceAfter: small ? 4 : 6,     // 头像离分割线远一点、正文往上靠
        leftIndent: AVATAR_X, keepWithNext: true
    });
    if (heiFont) { try { stUser.appliedFont = heiFont; } catch (eUserFont) {} setRegular(stUser); }   // 用户名用黑体
    var stMeta = ensurePS("论坛-楼层信息", {
        pointSize: SZ.meta, spaceBefore: small ? 5 : 6, spaceAfter: 0,
        leftIndent: BODY_INDENT, rightIndent: CONTENT_PAD, fillColor: cGray
    });
    // 赞评：独立右对齐段落（不依赖制表位枚举，Justification.RIGHT_ALIGN 已在标题验证有效）
    var stActions = ensurePS("论坛-赞评", {
        pointSize: SZ.meta, spaceBefore: 0, spaceAfter: 0,
        rightIndent: CONTENT_PAD,                   // 与正文右边缘对齐，内容整体居中
        justification: Justification.RIGHT_ALIGN, fillColor: cGray
    });
    var stBody = ensurePS("论坛-正文", {
        pointSize: SZ.body, leading: SZ.bodyLead, spaceBefore: 0, spaceAfter: small ? 3 : 4,
        leftIndent: BODY_INDENT, rightIndent: CONTENT_PAD,   // 左右留白一致 → 内容在文本框内居中
        keepLinesTogether: true                    // 段落内不拆行
    });
    var stReply = ensurePS("论坛-回复引用", {
        pointSize: SZ.reply, leading: SZ.reply + 5, spaceBefore: 3, spaceAfter: small ? 7 : 8,
        leftIndent: BODY_INDENT, rightIndent: CONTENT_PAD, fillColor: cGray, keepWithNext: true
    });
    var stQuote = ensurePS("论坛-附件引用", {
        pointSize: SZ.quote, leading: SZ.quoteLead, spaceBefore: 4, spaceAfter: 4,
        leftIndent: BODY_INDENT + 10, rightIndent: CONTENT_PAD,
        paragraphShadingOn: true, paragraphShadingColor: cShade, paragraphShadingTint: 100
    });
    // 分隔线：不设 ruleBelowWidth，用默认「文本宽度」跟随段落缩进 → 与正文同宽同左对齐
    var sepProps = {
        pointSize: 1, leading: 2, spaceBefore: small ? 8 : 10, spaceAfter: small ? 4 : 5,
        leftIndent: BODY_INDENT, rightIndent: CONTENT_PAD,
        ruleBelow: true, ruleBelowWeight: 0.5, ruleBelowColor: cHairline,
        ruleBelowLeftIndent: BODY_INDENT, ruleBelowRightIndent: CONTENT_PAD   // 线与正文同宽同起点
    };
    var stSep = ensurePS("论坛-分隔线", sepProps);
    var stLock = ensurePS("论坛-锁帖提示", {
        pointSize: SZ.lock, justification: Justification.CENTER_ALIGN, fillColor: cGray,
        spaceBefore: small ? 16 : 24, spaceAfter: small ? 8 : 12
    });
    // 板块名：标题上方的灰色小字，左对齐（与标题左边缘对齐）
    var stBoard = ensurePS("论坛-板块名", {
        pointSize: SZ.meta, leading: SZ.meta + 5, fillColor: cGray,
        justification: Justification.LEFT_ALIGN,
        spaceBefore: 0, spaceAfter: small ? 8 : 10
    });

    // ---------- 收集所有段落（先收集，后一次性写入）----------
    // op：该段属于主楼（加外框）；actions：该段是赞评行（图标内联放置）；brk：该段前强制换页
    // user：该段是"头像 + ID"行；avatar：头像图片路径（没有就退回彩色圆点）
    var paras = [];
    var breakNext = false;
    function push(text, style, dotColor, op, actions, avatar, user) {
        paras.push({ text: text, style: style, dotColor: dotColor || null,
                     op: !!op, actions: !!actions, brk: breakNext,
                     avatar: avatar || "", user: !!user });
        breakNext = false;
    }

    push(BOARD_NAME, stBoard);        // 板块名：标题上方的灰色小字
    push(data.threadTitle, stTitle);

    var floorRanges = [];   // 每层占的段落范围，后面"防溢出压缩"要用
    for (var fi = 0; fi < data.floors.length; fi++) {
        var fl = data.floors[fi];
        var label = fl.label || ("第" + fl.floor + "楼");
        var isOP = (!!fl.isOP) || fi === 0;   // 主楼：数据标记或第一楼
        var fStart = paras.length;

        // 有头像图片时不放占位圆点，直接把图片放在段首（USE_AVATAR_IMG 关掉时一律用圆点）
        var avatarPath = (USE_AVATAR_IMG && fl.avatar) ? fl.avatar : "";
        push((avatarPath ? "" : "●") + ID_GAP_CHAR + fl.userName,
             stUser, fl.userColor, isOP, false, avatarPath, true);

        if (fl.replyTo) {
            var r = "回复 #" + fl.replyTo;
            if (fl.replyToUser) r += " @" + fl.replyToUser;
            push(r + "：", stReply, null, isOP);
        }

        for (var pi = 0; pi < fl.paragraphs.length; pi++) push(fl.paragraphs[pi], stBody, null, isOP);

        if (fl.quote && fl.quote.length) {
            // 前后各加一个软换行空行，作为灰底块的上下内边距；整段一个底纹
            push("\n" + fl.quote.join("\n") + "\n", stQuote, null, isOP);
        }

        // 楼层号 + 时间（左）
        var meta = label + " · " + fl.time;
        if (fl.isOP && label !== "楼主") meta += " · 楼主";
        else if (fl.role) meta += " · " + fl.role;
        push(meta, stMeta, null, isOP);

        // 点赞/评论单独一段，右对齐；图标占位符   稍后替换成 SVG
        var likeNum = (typeof fl.likes === "number") ? String(fl.likes) : "0";
        push("\uE001 " + likeNum + "    \uE002    \uE003", stActions, null, isOP, true);

        // 主楼之后不画分隔线：下一楼直接从新页开始
        if (isOP) breakNext = true;
        else push("", stSep);   // 楼层分隔：满栏浅灰细线（段落线）

        floorRanges.push({ label: label, start: fStart, end: paras.length - 1, op: isOP });
    }

    if (data.lockNotice) push("—— " + data.lockNotice + " ——", stLock);

    // ---------- 写入文本框 ----------
    var frame = doc.pages.item(0).textFrames.add({ geometricBounds: boundsOf() });
    frame.name = "论坛排版";
    var story = frame.parentStory;

    var texts = [];
    for (var i = 0; i < paras.length; i++) texts.push(paras[i].text);
    story.contents = texts.join("\r");
    log("写入文本：收集段落 " + texts.length + "，story 实际段落 " + story.paragraphs.length);
    if (story.paragraphs.length !== paras.length) {
        log("⚠ 段落数不一致：原文里可能有 \\r 换行，样式与头像会错位");
    }
    writeLog();

    // ---------- 主楼外框：段落边框 + 合并连续边框，形成整块方框 ----------
    var borderColW;
    try { borderColW = ParagraphBorderEnum.COLUMN_WIDTH; } catch (eb1) {}
    if (borderColW === undefined) { try { borderColW = RuleWidth.COLUMN_WIDTH; } catch (eb2) {} }
    if (borderColW === undefined) { try { borderColW = COLUMN_WIDTH; } catch (eb3) {} }
    function applyOpBox(p) {
        try { p.paragraphBorderOn = true; } catch (e) {}
        try { p.paragraphBorderColor = cOpBox; } catch (e) {}
        try { p.paragraphBorderTopLineWeight = 0.75; } catch (e) {}
        try { p.paragraphBorderBottomLineWeight = 0.75; } catch (e) {}
        try { p.paragraphBorderLeftLineWeight = 0.75; } catch (e) {}
        try { p.paragraphBorderRightLineWeight = 0.75; } catch (e) {}
        try { p.paragraphBorderTopOffset = OP_BOX_TOP; } catch (e) {}   // 框线上移，离用户名远一点
        try { p.paragraphBorderBottomOffset = 10; } catch (e) {}
        try { p.paragraphBorderLeftOffset = 8; } catch (e) {}
        try { p.paragraphBorderRightOffset = 8; } catch (e) {}
        if (borderColW !== undefined) { try { p.paragraphBorderWidth = borderColW; } catch (e) {} }   // 整栏宽，各段边框才能合并成一块
        try { p.mergeConsecutiveParaBorders = true; } catch (e) {}   // 关键：连续段落边框合并
        try { p.paragraphBorderDisplayIfSplits = true; } catch (e) {}
    }

    // ---------- 赞/评论 SVG 图标：写到 JSON 同级的 icons 目录，再内联放置 ----------
    var iconDir = new Folder(jsonFile.parent.fsName + "/icons");
    if (!iconDir.exists) { try { iconDir.create(); } catch (eDir) {} }
    var ICON_PT = SZ.meta;   // 图标高度 = 楼层信息字号
    function writeSvg(name, pathData) {
        try {
            var f = new File(iconDir.fsName + "/" + name);
            f.encoding = "UTF-8";
            f.open("w");
            f.write('<?xml version="1.0" encoding="UTF-8"?>\n' +
                    '<svg xmlns="http://www.w3.org/2000/svg" width="' + ICON_PT + '" height="' + ICON_PT + '" viewBox="0 0 24 24">\n' +
                    '<path fill="#808080" d="' + pathData + '"/>\n</svg>');
            f.close();
            return f;
        } catch (eW) { return null; }
    }
    var iconLike = writeSvg("icon_like.svg", "M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z");
    var iconDislike = writeSvg("icon_dislike.svg", "M15 3H6c-.83 0-1.54.5-1.84 1.22l-3.02 7.05c-.09.23-.14.47-.14.73v2c0 1.1.9 2 2 2h6.31l-.95 4.57-.03.32c0 .41.17.79.44 1.06L9.83 23l6.59-6.59c.36-.36.58-.86.58-1.41V5c0-1.1-.9-2-2-2zm4 0v12h4V3h-4z");
    var iconFav = writeSvg("icon_fav.svg", "M17 3H7c-1.1 0-1.99.9-1.99 2L5 21l7-3 7 3V5c0-1.1-.9-2-2-2z");
    var iconOK = 0, iconFail = 0;
    // 把图形缩放到目标高度：horizontalScale/verticalScale 是百分比（100 = 原尺寸）
    function fitIcon(g, target) {
        for (var pass = 0; pass < 3; pass++) {
            var vb = g.visibleBounds || g.geometricBounds;   // [上, 左, 下, 右]
            var h = vb[2] - vb[0];
            if (h <= 0.01 || Math.abs(h - target) / target < 0.05) return;
            var cur = 100;
            try { cur = g.horizontalScale; } catch (eS) {}
            var s = cur * target / h;
            try { g.horizontalScale = s; g.verticalScale = s; } catch (eR) { return; }
        }
    }
    function placeIcon(p, idx, iconFile) {
        try { p.characters.item(idx).contents = ""; } catch (e1) {}   // 清掉占位符，不保留文字版
        if (!iconFile || !iconFile.exists) { iconFail++; return false; }
        var res = null;
        try { res = p.insertionPoints.item(idx).place(iconFile); } catch (e2) { iconFail++; return false; }
        if (!res || res.length === 0) { iconFail++; return false; }
        try { fitIcon(res[0], ICON_PT); } catch (e3) {}
        iconOK++;
        return true;
    }

    // ---------- 头像：两步走 ----------
    // 第一步 place 到段首（此时大部分段落还在溢出区，量不到几何尺寸，所以先不量）；
    // 第二步等全文排开后统一量尺寸，超标就缩放，实在压不下来就删掉。
    // 头像文件本身已按 26pt 存好（crop_avatars.py 写了 dpi），正常不需要缩放。
    var avatarOK = 0, avatarFail = 0, avatarItems = [];
    function note(s) { if (logLines.length < 400) log(s); }
    function looksLikeTextFrame(o) {
        try { return (o.parentStory !== undefined) && (o.insertionPoints !== undefined); }
        catch (e) { return false; }
    }
    function measure(o) {
        try { var b = o.geometricBounds; return b[2] - b[0]; } catch (e) { return 0; }
    }
    // 依次尝试：对象本身 → 它的父对象（内联框架）→ 框架里的图形；绝不碰文本框
    function scalePlaced(item, target) {
        var cands = [];
        function add(o) {
            if (!o) return;
            try { if (!o.isValid) return; } catch (eV) { return; }
            if (looksLikeTextFrame(o)) return;
            cands.push(o);
        }
        add(item);
        try { add(item.parent); } catch (e1) {}
        try { if (item.graphics && item.graphics.length) add(item.graphics.item(0)); } catch (e2) {}
        try { if (item.parent && item.parent.graphics && item.parent.graphics.length) add(item.parent.graphics.item(0)); } catch (e3) {}

        for (var i = 0; i < cands.length; i++) {
            var o = cands[i];
            var h = measure(o);
            if (!(h > 0)) continue;
            var k = target / h * 100;
            var done = false;
            try { o.resize(k, k, AnchorPoint.CENTER_ANCHOR); done = true; } catch (eR) {}
            if (!done) { try { o.horizontalScale = k; o.verticalScale = k; done = true; } catch (eS) {} }
            if (!done) continue;
            var h2 = measure(item);
            if (h2 > 0 && h2 <= target * 1.5) return true;
            if (measure(o) > 0 && measure(o) <= target * 1.5) return true;
        }
        return false;
    }
    function placeAvatar(p, path) {
        var f = new File(path);
        if (!f.exists) { note("  头像失败：文件不存在 " + path); return null; }
        var res = null;
        try { res = p.insertionPoints.item(0).place(f); } catch (e1) {
            note("  头像失败：place 报错 " + e1.message); return null;
        }
        if (!res || res.length === 0) { note("  头像失败：place 返回空"); return null; }
        var item = res[0];
        if (looksLikeTextFrame(item)) { note("  头像失败：place 返回的是文本框"); return null; }
        return item;
    }
    function fixAvatars() {
        var okN = 0, failN = 0;
        for (var i = 0; i < avatarItems.length; i++) {
            var it = avatarItems[i];
            var h = 0, good = false;
            try {
                if (it && it.isValid) {
                    h = measure(it);
                    if (h > 0 && (h > AVATAR * 1.2 || h < AVATAR * 0.6)) { scalePlaced(it, AVATAR); h = measure(it); }
                    good = (h > 0 && h <= AVATAR * 1.5);
                }
            } catch (eF) {}
            if (good) {
                okN++;
                if (okN <= 3) note("  头像正常：高 " + h.toFixed(1) + "pt");
            } else {
                failN++;
                note("  头像异常：高 " + h.toFixed(1) + "pt，尝试删除");
                try { it.remove(); } catch (eR) { note("    删除失败，需手动处理"); }
            }
        }
        avatarOK = okN; avatarFail = failN;
        log("头像校验：正常 " + okN + "，异常 " + failN + "，共放置 " + avatarItems.length);
    }

    // ---------- 按段套样式 ----------
    var opIdx = [], opBodyIdx = [];   // 主楼段落索引 / 主楼正文段落索引（拟合行距时用）
    var userLogged = 0;
    log("段落总数=" + paras.length + "，头像开关=" + (USE_AVATAR_IMG ? "开" : "关") + "，AVATAR=" + AVATAR + "pt");
    for (var j = 0; j < paras.length; j++) {
        var p = story.paragraphs.item(j);
        p.applyParagraphStyle(paras[j].style, true);
        if (paras[j].op) {
            applyOpBox(p);
            opIdx.push(j);
            try { if (paras[j].style && paras[j].style.name === stBody.name) opBodyIdx.push(j); } catch (eCmp) {}
            // 主楼内容整体收窄（外框仍是整栏宽）
            try { p.leftIndent = p.leftIndent + OP_NARROW; } catch (eNl) {}
            try { p.rightIndent = p.rightIndent + OP_NARROW; } catch (eNr) {}
        }
        if (paras[j].brk) {
            // 主楼之后的第一个段落强制从新页开始
            try { p.startParagraph = StartParagraph.NEXT_PAGE; }
            catch (eBrk) { try { p.startParagraph = 1885500011; } catch (eBrk2) {} }
        }
        if (paras[j].user) {
            // 段首结构：[头像图片 或 圆点] + [缩小的全角空格] + [ID]
            // 注意：内联图片不计入 characters，所以没有圆点时空格在第 0 位，有圆点时在第 1 位
            try {
                // 楼主那一行的头像 + ID 整体下移一点（调 OP_USER_DROP）
                if (paras[j].op && OP_USER_DROP) {
                    try { p.spaceBefore = p.spaceBefore + OP_USER_DROP; } catch (eDrop) {}
                }
                var useDot = true;
                if (paras[j].avatar) {
                    var avItem = placeAvatar(p, paras[j].avatar);
                    if (avItem) { useDot = false; avatarItems.push(avItem); }
                    else { try { p.insertionPoints.item(0).contents = "●"; } catch (eIns) {} }
                }
                var gapIdx = useDot ? 1 : 0;
                try { p.characters.item(gapIdx).pointSize = ID_GAP_PT; } catch (eGap) {}   // 空格宽度 = 字号
                if (useDot) {
                    try {
                        var dot = p.characters.item(0);
                        dot.pointSize = AVATAR;          // 圆点 26pt：给右移留出空间，不压到 ID
                        dot.baselineShift = AVATAR_Y;
                        if (paras[j].dotColor) dot.fillColor = swatch(paras[j].dotColor);   // 只染圆点，用户名保持黑色
                    } catch (eDot) {}
                }
                // 用户名字符上移到与头像对齐的位置
                try {
                    var shiftY = useDot ? ID_Y : ID_Y_IMG;
                    for (var ci = gapIdx + 1; ci < p.characters.length; ci++) {
                        p.characters.item(ci).baselineShift = shiftY;
                    }
                } catch (eShift) {}
                if (userLogged++ < 6) {
                    var uTxt = "";
                    try { uTxt = p.contents; } catch (eTx) {}
                    note("用户行 j=" + j + "（" + (useDot ? "圆点" : "图片") + "）：" + uTxt);
                }
            } catch (eUser) {
                note("用户行处理出错 j=" + j + "：" + eUser.message);
            }
        }
        if (paras[j].actions) {
            // 倒序查找占位符并替换成图标，避免索引错位
            for (var ci2 = p.characters.length - 1; ci2 >= 0; ci2--) {
                var cch = "";
                try { cch = p.characters.item(ci2).contents; } catch (eC) {}
                if (cch === "\uE001") placeIcon(p, ci2, iconLike);
                else if (cch === "\uE002") placeIcon(p, ci2, iconDislike);
                else if (cch === "\uE003") placeIcon(p, ci2, iconFav);
            }
        }
    }
    log("套样式完成：已放置头像 " + avatarItems.length + " 个（稍后统一校验）；图标成功 " + iconOK + "，失败 " + iconFail);
    writeLog();

    // 对页文档里必须开启"页面随机排布"，否则新页不会排到正确的左右位置，会叠在旧页上
    try { doc.documentPreferences.allowPageShuffle = true; } catch (eSh) {}
    function addPageAtEnd() {
        var last = doc.pages.item(doc.pages.length - 1);
        try { return doc.pages.add(LocationOptions.AFTER, last); }   // 明确接在最后一页之后
        catch (e1) { try { return doc.pages.add(LocationOptions.AT_END); } catch (e2) { return doc.pages.add(); } }
    }
    var pageOverflow = false;   // 超过 MAX_PAGES 仍在溢出：说明有元素尺寸异常，立刻停手
    function ensureFrames() {
        var guard = 0;
        while (frame.overflows && guard++ < MAX_PAGES) {
            var page = addPageAtEnd();
            var nf = page.textFrames.add({ geometricBounds: boundsOf() });
            nf.name = "论坛排版";
            frame.nextTextFrame = nf;
            frame = nf;
        }
        if (frame.overflows) pageOverflow = true;
    }
    ensureFrames();   // 先把内容铺开，再做主楼拟合

    // 全文排开后才有几何信息：统一校验头像尺寸（超标缩放 / 压不下来就删）
    if (USE_AVATAR_IMG && avatarItems.length) {
        fixAvatars();
        ensureFrames();   // 缩放可能引起回流，再补一次页
    }

    // ---------- 主楼拟合：在合理范围内放大行距，让主楼内容尽量铺满两页 ----------
    function applyOpLead(k) {
        var lead = SZ.bodyLead * k;
        for (var oi = 0; oi < opBodyIdx.length; oi++) {
            var pb = story.paragraphs.item(opBodyIdx[oi]);
            try { pb.leading = lead; } catch (eLd) {}
            try { pb.spaceAfter = OP_SA; } catch (eSa) {}   // 段后距固定，不随行距放大
        }
    }
    // 主楼最后一个段落所在页的序号（0 起）；排不下时返回 999
    function opEndPage() {
        if (!opIdx.length) return 0;
        try {
            var pe = story.paragraphs.item(opIdx[opIdx.length - 1]);
            var nl = pe.lines.length;
            if (nl < 1) return 999;
            var tfs = pe.lines.item(nl - 1).parentTextFrames;
            if (!tfs || tfs.length < 1) return 999;
            var pg = tfs[0].parentPage;
            if (!pg || !pg.isValid) return 999;
            return pg.documentOffset;
        } catch (eOp) { return 999; }
    }

    var opFitNote = "";
    if (opBodyIdx.length && !pageOverflow) {
        // 二分：在 [1.0, OP_MAX_K] 内找"仍不超过两页"的最大行距倍数
        // 行距上限封顶，宁可主楼不满两页，也不让行距变成"隔行空一行"
        var kLo = 1.0, kHi = OP_MAX_K, kBest = 1.0;
        for (var it = 0; it < 7 && !pageOverflow; it++) {
            var kMid = (kLo + kHi) / 2;
            applyOpLead(kMid);
            ensureFrames();
            if (pageOverflow) break;
            if (opEndPage() <= OP_FIT_PAGES - 1) { kBest = kMid; kLo = kMid; }
            else { kHi = kMid; }
        }
        if (kBest > OP_MAX_K) kBest = OP_MAX_K;
        // 内容偏长时 kBest 可能小于下限：只要下限仍放得进两页，就用下限（比正文略松）
        if (kBest < OP_MIN_K && !pageOverflow) {
            applyOpLead(OP_MIN_K);
            ensureFrames();
            kBest = (opEndPage() <= OP_FIT_PAGES - 1) ? OP_MIN_K : kBest;
        }
        applyOpLead(kBest);
        if (!pageOverflow) ensureFrames();
        var opPg = opEndPage();
        opFitNote = "\n主楼：行距 " + (SZ.bodyLead * kBest).toFixed(1) + "pt（×" + kBest.toFixed(2) +
                    "），段后距 " + OP_SA + "pt，占 " + (opPg + 1) + " 页";
        if (opPg > OP_FIT_PAGES - 1) opFitNote += "（内容偏长，压不进两页）";
        else if (opPg < OP_FIT_PAGES - 1) opFitNote += "（内容偏短，行距已到上限，未铺满两页）";
    }

    // ---------- 防溢出压缩：某层只有一点点掉到下一页时，把这层收紧一点 ----------
    function pageOfLine(lineObj) {
        try {
            var tfs = lineObj.parentTextFrames;
            if (!tfs || tfs.length < 1) return -1;
            var pg = tfs[0].parentPage;
            return (pg && pg.isValid) ? pg.documentOffset : -1;
        } catch (e) { return -1; }
    }
    function firstPageOf(r) {
        for (var i = r.start; i <= r.end; i++) {
            try {
                var pe = story.paragraphs.item(i);
                if (pe.lines.length > 0) {
                    var pg = pageOfLine(pe.lines.item(0));
                    if (pg >= 0) return pg;
                }
            } catch (e) {}
        }
        return -1;
    }
    // 这层掉到"首页之后"的行数
    function overflowLines(r, firstPage) {
        var n = 0;
        for (var i = r.start; i <= r.end; i++) {
            try {
                var pe = story.paragraphs.item(i);
                for (var li = 0; li < pe.lines.length; li++) {
                    var pg = pageOfLine(pe.lines.item(li));
                    if (pg > firstPage) n++;
                }
            } catch (e) {}
        }
        return n;
    }
    function compactFloor(r, k) {
        for (var i = r.start; i <= r.end; i++) {
            var p = story.paragraphs.item(i);
            var isUser = !!paras[i].user;
            try {
                var ld = p.leading;
                if (!isUser && typeof ld === "number" && ld > 0) p.leading = ld * k;   // 用户名行不动行距，免得头像压到分割线
            } catch (e1) {}
            try { var sa = p.spaceAfter; if (typeof sa === "number") p.spaceAfter = sa * 0.5; } catch (e2) {}
            try { if (!isUser) { var sb = p.spaceBefore; if (typeof sb === "number") p.spaceBefore = sb * 0.5; } } catch (e3) {}
        }
    }
    var compacted = [];
    if (AUTO_COMPACT && !pageOverflow) {
        for (var round = 0; round < 3 && !pageOverflow; round++) {
            var changed = false;
            for (var ci3 = 0; ci3 < floorRanges.length; ci3++) {
                var fr = floorRanges[ci3];
                if (fr.op) continue;                      // 主楼已经单独拟合过
                var forced = false;
                for (var cf = 0; cf < COMPACT_FLOORS.length; cf++) {
                    if (COMPACT_FLOORS[cf] === fr.label) { forced = true; break; }
                }
                if (fr.done && !forced) continue;         // 同一轮里不重复压
                var fp = firstPageOf(fr);
                if (fp < 0) continue;
                var over = overflowLines(fr, fp);
                if (over === 0 && !forced) continue;
                if (over > COMPACT_MAX_LINES && !forced) continue;   // 掉得太多，压不回来就算了
                compactFloor(fr, COMPACT_LEAD_K);
                fr.done = true;
                changed = true;
                if (compacted.length < 40) compacted.push(fr.label + (over ? "（掉 " + over + " 行）" : "（手动指定）"));
            }
            if (!changed) break;
            ensureFrames();
        }
        if (compacted.length) log("防溢出压缩：" + compacted.join("、"));
    }

    // ---------- 分割线：去掉落在页面最下方 / 独占页顶的，以及手动点名的 ----------
    // 只关掉那一条的段落线（ruleBelow），不删段落本身，所以不会引起回流、也不会打乱段落索引
    function isLastOnPage(idx) {
        try {
            var p = story.paragraphs.item(idx);
            if (p.lines.length < 1) return false;
            var mine = pageOfLine(p.lines.item(0));
            var nx = story.paragraphs.item(idx + 1);
            if (!nx || !nx.isValid || nx.lines.length < 1) return true;   // 全文最后一段
            return pageOfLine(nx.lines.item(0)) > mine;
        } catch (e) { return false; }
    }
    function isFirstOnPage(idx) {
        try {
            var p = story.paragraphs.item(idx);
            if (p.lines.length < 1) return false;
            var mine = pageOfLine(p.lines.item(0));
            var pv = story.paragraphs.item(idx - 1);
            if (!pv || !pv.isValid || pv.lines.length < 1) return false;
            return pageOfLine(pv.lines.item(pv.lines.length - 1)) < mine;
        } catch (e) { return false; }
    }
    var dropped = [];
    function dropSep(idx, why) {
        try { story.paragraphs.item(idx).ruleBelow = false; } catch (e) { return; }
        if (dropped.length < 40) dropped.push(why);
    }
    for (var si = 0; si < floorRanges.length; si++) {
        var fr2 = floorRanges[si];
        if (fr2.op) continue;                 // 主楼后面本来就不画分割线
        var sepIdx = fr2.end;                 // 每层最后一个段落就是分割线
        var manual = false;
        for (var ns = 0; ns < NO_SEP_FLOORS.length; ns++) {
            if (NO_SEP_FLOORS[ns] === fr2.label) { manual = true; break; }
        }
        if (manual) { dropSep(sepIdx, fr2.label + "（手动）"); continue; }
        if (DROP_SEP_BOTTOM && isLastOnPage(sepIdx)) { dropSep(sepIdx, fr2.label + "（页底）"); continue; }
        if (DROP_SEP_TOP && isFirstOnPage(sepIdx)) { dropSep(sepIdx, fr2.label + "（页顶）"); }
    }
    if (dropped.length) log("去掉分割线：" + dropped.join("、"));

    // ---------- 清理末尾的空文本框 / 空页（拟合过程中可能多加了几页）----------
    function trimEmptyTail() {
        for (var g = 0; g < 60; g++) {
            var last = frame;
            if (!last || !last.isValid) break;
            var empty = false;
            try { empty = (last.lines.length === 0); } catch (eE) {}
            if (!empty) break;
            var prev = null;
            try { prev = last.previousTextFrame; } catch (eP) {}
            if (!prev || !prev.isValid) break;        // 只剩第一个框时保留
            var pg = null;
            try { pg = last.parentPage; } catch (ePg) {}
            try { prev.nextTextFrame = null; } catch (eU) {}
            try { last.remove(); } catch (eRm) { break; }
            frame = prev;
            if (pg && pg.isValid && doc.pages.length > 1) {
                var bare = false;
                try { bare = (pg.pageItems.length === 0); } catch (eB) {}
                if (bare) { try { pg.remove(); } catch (ePr) {} }
            }
        }
    }
    if (!pageOverflow) trimEmptyTail();   // 溢出异常时不动页面，避免越删越乱

    // 关闭"希腊文字"显示优化：低缩放时 InDesign 会把文字显示成灰条（仅影响屏幕显示，不影响输出）
    try { app.viewPreferences.greekText = false; } catch (eGreek) {}
    try { app.viewPreferences.greekTextBelow = 0; } catch (eGreek2) {}
    try { app.viewPreferences.greekTextInFrame = false; } catch (eGreek3) {}
    // 隐藏框架边缘：头像/图标外框的蓝框只是屏幕显示，不影响导出
    if (HIDE_FRAME_EDGES) { try { app.viewPreferences.showFrameEdges = false; } catch (eFE) {} }
    try { app.activeWindow.zoomPercentage = 100; } catch (eZoom) {}

    var msg = "排版完成：" + data.floors.length + " 楼，" + doc.pages.length + " 页（" + (small ? "A5" : "A4") + " 参数）。";
    if (opFitNote) msg += "\n" + opFitNote;
    if (USE_AVATAR_IMG) {
        msg += "\n头像：成功 " + avatarOK + " 个" + (avatarFail > 0 ? "，失败 " + avatarFail + " 个（失败处已退回彩色圆点）" : "");
    }
    if (iconFail > 0) msg += "\n\n图标：成功 " + iconOK + " 个，失败 " + iconFail + " 个（失败处已退回文字）。";
    if (compacted.length) msg += "\n防溢出压缩：" + compacted.length + " 层（" + compacted.slice(0, 8).join("、") + (compacted.length > 8 ? " …" : "") + "）";
    if (dropped.length) msg += "\n去掉分割线：" + dropped.length + " 条（" + dropped.slice(0, 8).join("、") + (dropped.length > 8 ? " …" : "") + "）";
    if (pageOverflow) {
        msg += "\n\n⚠ 已加到 " + MAX_PAGES + " 页仍在溢出，已停手。\n" +
               "多半是某个元素尺寸异常（头像图片开关当前为 " + (USE_AVATAR_IMG ? "开" : "关") + "）。\n" +
               "请关闭文档不保存，重新打开后再跑。";
    }
    log("完成：页数=" + doc.pages.length + "，溢出=" + pageOverflow);
    writeLog();
    alert(msg);
})();
