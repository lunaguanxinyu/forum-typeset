// check_links.jsx — 只读体检：列出文档里所有「丢失 / 过期 / 嵌入」之外的异常链接。
// 不改任何排版、不改任何对象，纯报告。
//
// 为什么需要它：InDesign 预览会用缓存的缩略图，链接丢了也「看起来正常」，
// 但导出 PDF / 图片时丢链的图会变成空白或白底。所以导出白底先查这里。
//
// 用法：窗口 > 实用程序 > 脚本 → 双击 check_links.jsx
// 结果会弹窗汇总，并写到与文档同目录的 links_report.txt（未保存则写到桌面）。

#target indesign

(function () {
    var doc = app.activeDocument;
    if (!doc) { alert("请先打开文档。"); return; }

    var STATUS_NAME = {};
    try {
        STATUS_NAME[LinkStatus.NORMAL] = "正常";
        STATUS_NAME[LinkStatus.LINK_MISSING] = "丢失";
        STATUS_NAME[LinkStatus.LINK_OUT_OF_DATE] = "过期";
        STATUS_NAME[LinkStatus.LINK_EMBEDDED] = "已嵌入";
        STATUS_NAME[LinkStatus.LINK_INACCESSIBLE] = "无法访问";
    } catch (eS) {}

    function kindOf(path) {
        var s = String(path || "");
        if (s.indexOf("头像_方") >= 0) return "头像";
        if (s.toLowerCase().indexOf(".svg") >= 0) return "图标/壳(SVG)";
        if (s.toLowerCase().indexOf(".png") >= 0) return "PNG";
        if (s.toLowerCase().indexOf(".jpg") >= 0 || s.toLowerCase().indexOf(".jpeg") >= 0) return "JPG";
        return "其他";
    }

    function pageOf(link) {
        try {
            var it = link.parent;                 // graphic
            var box = it.parent;                  // rectangle / polygon
            var pg = box.parentPage;
            if (pg && pg.isValid) {
                try { return "主页 " + pg.appliedMaster.name; } catch (eM) {}
                return "第 " + pg.name + " 页";
            }
        } catch (e1) {}
        try {
            var b2 = link.parent.parent;
            if (b2 && b2.parentPage && b2.parentPage.isValid) return "第 " + b2.parentPage.name + " 页";
        } catch (e2) {}
        return "位置未知";
    }

    var total = 0, bad = [], byKind = {};
    for (var i = 0; i < doc.links.length; i++) {
        var lk = doc.links.item(i);
        total++;
        var st, stName = "";
        try { st = lk.status; } catch (eSt) { st = null; }
        stName = STATUS_NAME[st] !== undefined ? STATUS_NAME[st] : String(st);
        var path = "";
        try { path = lk.filePath ? lk.filePath.fsName : ""; } catch (eP) { path = ""; }
        var k = kindOf(path);
        byKind[k] = (byKind[k] || 0) + 1;
        if (st !== LinkStatus.NORMAL && st !== LinkStatus.LINK_EMBEDDED) {
            var nm = "";
            try { nm = lk.name; } catch (eN) {}
            bad.push("[" + stName + "] " + nm + "  (" + k + ", " + pageOf(lk) + ")\n    " + (path || "无路径"));
        }
    }

    // ---------- 页面底色情况（顺带看一眼有没有垫背景） ----------
    var bgNote = "";
    try {
        var hasBg = 0;
        for (var p = 0; p < doc.pages.length; p++) {
            var pg2 = doc.pages.item(p);
            for (var q = 0; q < pg2.pageItems.length; q++) {
                var n = "";
                try { n = pg2.pageItems.item(q).name; } catch (eQ) {}
                if (n === "论坛背景") hasBg++;
            }
        }
        bgNote = "文档页上的「论坛背景」矩形：" + hasBg + " 个";
    } catch (eBg) { bgNote = "读取背景矩形失败"; }

    var lines = [];
    lines.push("链接总数：" + total);
    for (var key in byKind) lines.push("  " + key + "：" + byKind[key]);
    lines.push(bgNote);
    lines.push("");
    if (bad.length === 0) {
        lines.push("没有丢失或过期的链接。");
    } else {
        lines.push("异常链接 " + bad.length + " 个：");
        for (var b = 0; b < bad.length; b++) lines.push(bad[b]);
        lines.push("");
        lines.push("处理：窗口 > 链接，选中异常项 → 重新链接；");
        lines.push("头像可指向 头像_方 目录里同名的 png。");
    }

    var outPath = "";
    try {
        if (doc.saved && doc.filePath) outPath = doc.filePath.parent.fsName + "/links_report.txt";
    } catch (eD) {}
    if (!outPath) { try { outPath = Folder.desktop.fsName + "/links_report.txt"; } catch (eF) {} }
    if (outPath) {
        try {
            var f = new File(outPath);
            f.encoding = "UTF-8";
            f.open("w");
            f.write(lines.join("\r"));
            f.close();
        } catch (eW) {}
    }

    alert(lines.join("\n") + (outPath ? "\n\n报告已写到：\n" + outPath : ""));
})();
