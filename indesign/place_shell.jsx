// place_shell.jsx — 把「浏览器壳」从另一个 indd 导入到当前文档的主页。
//
// 为什么不用 import_forum.jsx 里那个自带功能：
//   1) 自带功能只读壳文档「第 1 页」的 pageItems —— 壳放在壳文档的主页上时，一个都复制不到（提示 0 个）。
//   2) 目标主页固定取 masterSpreads.item(0)，未必是文档实际套用的主页。
//   3) 会把同一批元素按相同坐标复制到主页跨页的每一页，对页文档的右页会多出一份错位的壳。
//   4) 不处理链接：壳里的 svg 丢链时，复制过来还是丢链（预览正常、导出白底/空白）。
// 这个脚本先报告壳在哪，再让你选源和目标，复制后自动修链接。
//
// 用法：窗口 > 实用程序 > 脚本 → 双击 place_shell.jsx
//       （先打开要排版的文档，再运行）

#target indesign

(function () {
    var doc = app.activeDocument;
    if (!doc) { alert("请先打开要排版的文档。"); return; }

    var shellFile = File.openDialog("选择浏览器壳 .indd", "*.indd");
    if (!shellFile) return;

    var shellDoc = null;
    try {
        shellDoc = app.open(shellFile);
    } catch (eOpen) {
        alert("打不开壳文件：" + eOpen.message);
        return;
    }

    // ---------- 1. 统计壳在哪 ----------
    var srcPageItems = null, srcMasterItems = null;
    var report = [], i, j;

    try {
        if (shellDoc.pages.length > 0) {
            srcPageItems = shellDoc.pages.item(0).pageItems;
            report.push("壳文档第 1 页元素：" + srcPageItems.length + " 个");
        } else {
            report.push("壳文档没有页面");
        }
    } catch (eP) { report.push("读壳文档页面失败：" + eP.message); }

    var masterTotal = 0;
    try {
        for (i = 0; i < shellDoc.masterSpreads.length; i++) {
            var ms = shellDoc.masterSpreads.item(i);
            var cnt = 0;
            for (j = 0; j < ms.pages.length; j++) {
                cnt += ms.pages.item(j).pageItems.length;
            }
            masterTotal += cnt;
            var nm = "";
            try { nm = ms.name; } catch (eN) {}
            report.push("壳文档主页「" + nm + "」元素：" + cnt + " 个");
        }
    } catch (eM) { report.push("读壳文档主页失败：" + eM.message); }

    // 尺寸对比
    try {
        var sw = Number(shellDoc.documentPreferences.pageWidth);
        var sh = Number(shellDoc.documentPreferences.pageHeight);
        var dw = Number(doc.documentPreferences.pageWidth);
        var dh = Number(doc.documentPreferences.pageHeight);
        if (Math.abs(sw - dw) > 1 || Math.abs(sh - dh) > 1) {
            report.push("⚠ 页面尺寸不同：壳 " + sw.toFixed(1) + "×" + sh.toFixed(1) +
                        " pt，当前文档 " + dw.toFixed(1) + "×" + dh.toFixed(1) + " pt，位置可能对不上");
        }
    } catch (eSize) {}

    alert("壳文件：" + shellFile.name + "\n\n" + report.join("\n"));

    // ---------- 2. 选源 ----------
    var pageCount = srcPageItems ? srcPageItems.length : 0;
    var src = null, srcLabel = "";
    if (pageCount > 0 && masterTotal > 0) {
        var a = prompt("壳在页面和主页上都有元素，用哪个？\n\n1 = 第 1 页的元素\n2 = 主页的元素\n3 = 两者都要",
                       "1");
        if (a === null) { shellDoc.close(SaveOptions.NO); return; }
        a = String(a).replace(/\s/g, "");
        if (a === "2") { src = collectMasterItems(shellDoc); srcLabel = "主页"; }
        else if (a === "3") { src = collectMasterItems(shellDoc).concat(toArray(srcPageItems)); srcLabel = "页面+主页"; }
        else { src = toArray(srcPageItems); srcLabel = "第 1 页"; }
    } else if (pageCount > 0) {
        src = toArray(srcPageItems); srcLabel = "第 1 页";
    } else if (masterTotal > 0) {
        src = collectMasterItems(shellDoc); srcLabel = "主页";
    } else {
        shellDoc.close(SaveOptions.NO);
        alert("壳文档里既没有页面元素，也没有主页元素，没什么可导入的。");
        return;
    }

    // ---------- 3. 选目标主页 ----------
    if (doc.masterSpreads.length === 0) { doc.masterSpreads.add(); }
    var lines = [], defIdx = 1, appliedName = "";
    try {
        if (doc.pages.length > 0) {
            var am = doc.pages.item(0).appliedMaster;
            if (am && am.isValid) { appliedName = am.name; }
        }
    } catch (eA) {}
    for (i = 0; i < doc.masterSpreads.length; i++) {
        var m2 = doc.masterSpreads.item(i);
        var n2 = "";
        try { n2 = m2.name; } catch (eN2) {}
        lines.push((i + 1) + " = " + n2 + "（" + m2.pages.length + " 页）" +
                   (n2 === appliedName ? "  ← 当前文档第 1 页套用的主页" : ""));
        if (n2 === appliedName) { defIdx = i + 1; }
    }
    var pick = prompt("导入到哪个主页？\n\n" + lines.join("\n"), String(defIdx));
    if (pick === null) { shellDoc.close(SaveOptions.NO); return; }
    var tIdx = parseInt(String(pick), 10);
    if (isNaN(tIdx) || tIdx < 1 || tIdx > doc.masterSpreads.length) tIdx = defIdx;
    var targetMaster = doc.masterSpreads.item(tIdx - 1);

    // ---------- 4. 选目标页（对页文档别默认铺满，否则右页会错位） ----------
    var targetPages = [];
    if (targetMaster.pages.length <= 1) {
        targetPages.push(targetMaster.pages.item(0));
    } else {
        var p2 = prompt("目标主页有 " + targetMaster.pages.length + " 页。\n\n" +
                        "1 = 只放到第 1 页（推荐）\n2 = 每一页都放（坐标相同，对页会错位）", "1");
        if (p2 === null) { shellDoc.close(SaveOptions.NO); return; }
        if (String(p2).replace(/\s/g, "") === "2") {
            for (i = 0; i < targetMaster.pages.length; i++) targetPages.push(targetMaster.pages.item(i));
        } else {
            targetPages.push(targetMaster.pages.item(0));
        }
    }

    // ---------- 5. 复制 ----------
    var newItems = [], copied = 0, failed = 0;
    for (var tp = 0; tp < targetPages.length; tp++) {
        for (i = 0; i < src.length; i++) {
            try {
                var ni = src[i].duplicate(targetPages[tp]);
                if (ni) { newItems.push(ni); copied++; }
            } catch (eDup) { failed++; }
        }
    }

    // ---------- 6. 修链接 ----------
    var fixed = 0, stillMissing = [], missingNames = {};
    var wantFix = confirm("已复制 " + copied + " 个元素（来自" + srcLabel + "）" +
                          (failed ? "，失败 " + failed + " 个" : "") +
                          "\n\n要检查并修复图标链接吗？\n（会到指定文件夹里找同名文件重新链接）");
    if (wantFix) {
        var linkDir = Folder.selectDialog("选择图标素材文件夹（取消 = 用壳 indd 所在文件夹）");
        if (!linkDir) {
            try { linkDir = shellFile.parent; } catch (eL) { linkDir = null; }
        }
        for (i = 0; i < newItems.length; i++) {
            var links = linksOf(newItems[i]);
            for (j = 0; j < links.length; j++) {
                var lk = links[j];
                var st;
                try { st = lk.status; } catch (eSt) { continue; }
                if (st === LinkStatus.NORMAL || st === LinkStatus.LINK_EMBEDDED) continue;
                var fname = "";
                try { fname = lk.name; } catch (eNm) {}
                if (!fname) continue;
                var cand = null;
                if (linkDir) {
                    var f = new File(linkDir.fsName + "/" + fname);
                    if (f.exists) cand = f;
                }
                if (cand) {
                    try { lk.relink(cand); fixed++; } catch (eRl) { missingNames[fname] = 1; }
                } else {
                    missingNames[fname] = 1;
                }
            }
        }
        for (var k in missingNames) stillMissing.push(k);
    }

    try { shellDoc.close(SaveOptions.NO); } catch (eClose) {}

    var msg = "导入完成\n\n来源：" + srcLabel +
              "\n目标主页：" + (function () { try { return targetMaster.name; } catch (e) { return "?"; } })() +
              "\n复制元素：" + copied + " 个" + (failed ? "（失败 " + failed + " 个）" : "");
    if (wantFix) {
        msg += "\n修复链接：" + fixed + " 个";
        if (stillMissing.length) {
            msg += "\n\n仍然缺失 " + stillMissing.length + " 个：\n" + stillMissing.slice(0, 12).join("\n") +
                   (stillMissing.length > 12 ? "\n…" : "") +
                   "\n\n处理：窗口 > 链接 → 选中 → 重新链接，指向素材文件夹里的同名文件。";
        } else {
            msg += "\n链接全部正常。";
        }
    }
    alert(msg);

    // ---------- 工具函数 ----------
    function toArray(coll) {
        var out = [];
        try { for (var x = 0; x < coll.length; x++) out.push(coll.item(x)); } catch (e) {}
        return out;
    }
    function collectMasterItems(d) {
        var out = [];
        try {
            for (var a1 = 0; a1 < d.masterSpreads.length; a1++) {
                var s = d.masterSpreads.item(a1);
                for (var b1 = 0; b1 < s.pages.length; b1++) {
                    var pi = s.pages.item(b1).pageItems;
                    for (var c1 = 0; c1 < pi.length; c1++) out.push(pi.item(c1));
                }
            }
        } catch (e) {}
        return out;
    }
    function linksOf(it) {
        var out = [];
        try { if (it.itemLink && it.itemLink.isValid) out.push(it.itemLink); } catch (e1) {}
        try {
            var ag = it.allGraphics;
            for (var g1 = 0; g1 < ag.length; g1++) {
                try {
                    var gg = ag.item(g1);
                    if (gg.itemLink && gg.itemLink.isValid) out.push(gg.itemLink);
                } catch (e2) {}
            }
        } catch (e3) {}
        return out;
    }
})();
