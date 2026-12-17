// add_bg.jsx — 垫一层满版底色，导出时不再出现白底。
//
// 为什么会白底：壳（浏览器外框）是带透明通道的 SVG，透明处在 InDesign 里会露出下面的东西
// （主页/粘贴板），但导出 PDF / 图片时透明区域会被压平成白纸色。
// 所以在"壳所在的同一层"（主页或文档页）垫一个满版矩形，置于最底即可。
//
// 脚本会自动找壳（.svg 链接）在主页还是文档页，并报告链接有没有丢失。
//
// 用法：窗口 > 实用程序 > 脚本 → 双击 add_bg.jsx
// 改颜色：改 BG_HEX；想撤掉：ADD_BG 改成 false 再跑一次。

#target indesign

(function () {
    var BG_HEX = "#1F2430";   // 背景色
    var ADD_BG = true;        // true=添加/更新；false=移除已有背景
    var WITH_BLEED = true;    // 铺到出血线（避免裁切露白）
    var NAME = "论坛背景";

    var doc = app.activeDocument;
    if (!doc) { alert("请先打开文档。"); return; }
    try { app.scriptPreferences.measurementUnit = MeasurementUnits.POINTS; } catch (eMU) {}

    // ---------- 找壳：页面里有没有链接到 .svg 的图形 ----------
    function svgItemOnPage(pg) {
        for (var i = 0; i < pg.pageItems.length; i++) {
            var it = pg.pageItems.item(i);
            var nm = "";
            try { if (it.itemLink && it.itemLink.isValid) nm = it.itemLink.name; } catch (e1) {}
            try {
                if (!nm && it.graphics && it.graphics.length) {
                    var g = it.graphics.item(0);
                    if (g.itemLink && g.itemLink.isValid) nm = g.itemLink.name;
                }
            } catch (e2) {}
            if (nm && nm.toLowerCase().indexOf(".svg") >= 0) return it;
        }
        return null;
    }
    function linkMissing(it) {
        try {
            var st = it.itemLink.status;
            return st === LinkStatus.LINK_MISSING || st === LinkStatus.LINK_OUT_OF_DATE;
        } catch (e) { return false; }
    }

    var shellOnMaster = false, shellOnPages = false, missing = 0, found = 0;
    var m, p, it;
    for (m = 0; m < doc.masterSpreads.length; m++) {
        var ms = doc.masterSpreads.item(m);
        for (p = 0; p < ms.pages.length; p++) {
            it = svgItemOnPage(ms.pages.item(p));
            if (it) { shellOnMaster = true; found++; if (linkMissing(it)) missing++; }
        }
    }
    for (p = 0; p < doc.pages.length; p++) {
        it = svgItemOnPage(doc.pages.item(p));
        if (it) { shellOnPages = true; found++; if (linkMissing(it)) missing++; }
    }

    // ---------- 目标页面：壳在哪就垫哪 ----------
    var targets = [];
    var i2, pg;
    if (shellOnPages) {
        for (i2 = 0; i2 < doc.pages.length; i2++) targets.push(doc.pages.item(i2));
    } else {
        var ms2 = null;
        for (i2 = 0; i2 < doc.masterSpreads.length; i2++) {
            var nm2 = "";
            try { nm2 = doc.masterSpreads.item(i2).name; } catch (eN) {}
            if (nm2 === "A-主页" || nm2 === "A-Master" || nm2 === "A") { ms2 = doc.masterSpreads.item(i2); break; }
        }
        if (!ms2) ms2 = doc.masterSpreads.item(0);
        if (ms2 && ms2.isValid) {
            for (i2 = 0; i2 < ms2.pages.length; i2++) targets.push(ms2.pages.item(i2));
        }
    }

    // ---------- 先清掉旧的 ----------
    var removed = 0;
    function clearPage(pg) {
        for (var k = pg.pageItems.length - 1; k >= 0; k--) {
            var item = pg.pageItems.item(k);
            var n = "";
            try { n = item.name; } catch (eIt) {}
            if (n === NAME) { try { item.remove(); removed++; } catch (eR) {} }
        }
    }
    for (m = 0; m < doc.masterSpreads.length; m++) {
        for (p = 0; p < doc.masterSpreads.item(m).pages.length; p++) clearPage(doc.masterSpreads.item(m).pages.item(p));
    }
    for (p = 0; p < doc.pages.length; p++) clearPage(doc.pages.item(p));

    var where = shellOnPages ? "文档页" : "主页";
    var warn = "";
    if (found === 0) warn = "\n\n⚠ 没找到任何 .svg 图形，已按默认垫在主页。\n如果壳不是 SVG，请告诉我它是什么格式。";
    if (missing > 0) warn += "\n\n⚠ 有 " + missing + " 个 SVG 链接丢失/过期：\n预览看起来正常，但导出可能空白或出白底。\n请在 窗口 > 链接 里重新链接。";

    if (!ADD_BG) {
        alert((removed ? "已移除背景（" + removed + " 个）。" : "没有找到可移除的背景。") + warn);
        return;
    }

    // ---------- 颜色 ----------
    function hexToRgb(hex) {
        hex = hex.replace("#", "");
        return [parseInt(hex.substr(0, 2), 16), parseInt(hex.substr(2, 2), 16), parseInt(hex.substr(4, 2), 16)];
    }
    var swName = "论坛背景色_" + BG_HEX;
    var sw = doc.colors.itemByName(swName);
    if (!sw.isValid) {
        sw = doc.colors.add({
            name: swName, model: ColorModel.PROCESS,
            space: ColorSpace.RGB, colorValue: hexToRgb(BG_HEX)
        });
    }

    // ---------- 出血 ----------
    var bl = 0, bt = 0, br = 0, bb = 0;
    if (WITH_BLEED) {
        try { bt = doc.documentPreferences.documentBleedTopOffset; } catch (e1) {}
        try { bl = doc.documentPreferences.documentBleedInsideOffset; } catch (e2) {}
        try { br = doc.documentPreferences.documentBleedOutsideOffset; } catch (e3) {}
        try { bb = doc.documentPreferences.documentBleedBottomOffset; } catch (e4) {}
    }

    // ---------- 加矩形，置于最底 ----------
    var added = 0;
    for (i2 = 0; i2 < targets.length; i2++) {
        pg = targets[i2];
        var b = pg.bounds;                      // [上, 左, 下, 右]
        var rect = null;
        try {
            rect = pg.rectangles.add({ geometricBounds: [b[0] - bt, b[1] - bl, b[2] + bb, b[3] + br] });
        } catch (eAdd) { continue; }
        try { rect.name = NAME; } catch (eName) {}
        try { rect.fillColor = sw; } catch (eFill) {}
        try { rect.strokeWeight = 0; } catch (eStroke) {}
        try { if (pg.pageItems.length > 1) rect.itemLayer = pg.pageItems.item(0).itemLayer; } catch (eLayer) {}
        try { rect.sendToBack(); } catch (eBack) {}
        added++;
    }

    alert("背景已添加：" + added + " 页（" + where + "），颜色 " + BG_HEX +
          (removed ? "\n（替换掉旧背景 " + removed + " 个）" : "") + warn);
})();
