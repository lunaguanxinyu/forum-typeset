// update_cast.jsx — 只替换现有排版里的「头像 + ID」，不重建版式。
// 适用场景：文档已经手工调好间距/位置，之后只想换人（改 make_cast.py → build_forum.py），
// 跑这个脚本即可：不动文本框、不动段落样式、不动任何间距。
//
// 用法：窗口 > 实用程序 > 脚本 → 双击 update_cast.jsx → 选 output/forum_data.json
//
// 注意：
// - 楼层按「用户名段落」出现的先后顺序与 JSON 对应，所以请不要再增删用户名行。
// - 只改 ID 文字和头像链接；赞数、间距、分割线等一律不动。

#target indesign

(function () {
    var jsonFile = File.openDialog("选择 forum_data.json", "*.json");
    if (!jsonFile) return;
    jsonFile.encoding = "UTF-8";
    jsonFile.open("r");
    var raw = jsonFile.read();
    jsonFile.close();
    var data = eval("(" + raw + ")");   // ExtendScript 无原生 JSON，文件内容可信

    var doc = app.activeDocument;
    if (!doc) { alert("请先打开已经排好版的文档。"); return; }

    // ---------- 运行日志 ----------
    var logLines = [], logPath = "";
    try { logPath = jsonFile.parent.fsName + "/forum_update.log"; } catch (eLp) { logPath = ""; }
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

    // ---------- 找到「论坛排版」文本框链的第一框 ----------
    var frame = null;
    for (var i = 0; i < doc.textFrames.length; i++) {
        var tf = doc.textFrames.item(i);
        var nm = "";
        try { nm = tf.name; } catch (eN) {}
        if (nm !== "论坛排版") continue;
        var prev = null;
        try { prev = tf.previousTextFrame; } catch (eP) {}
        if (!prev || !prev.isValid) { frame = tf; break; }
    }
    if (!frame) {
        alert("找不到名为「论坛排版」的文本框。\n请确认打开的是排好版的文档。");
        return;
    }
    var story = frame.parentStory;

    // ---------- 收集用户名段落（按出现顺序 = 楼层顺序） ----------
    var userParas = [];
    for (var j = 0; j < story.paragraphs.length; j++) {
        var p = story.paragraphs.item(j);
        var sn = "";
        try { sn = p.appliedParagraphStyle.name; } catch (eS) {}
        if (sn === "论坛-用户名") userParas.push(j);
    }
    log("用户名段落 " + userParas.length + " 个，JSON 楼层 " + data.floors.length + " 层");
    if (userParas.length !== data.floors.length) {
        log("⚠ 数量不一致：按顺序对应，多出来的楼层会被跳过");
    }

    function looksLikeTextFrame(o) {
        try { return (o.parentStory !== undefined) && (o.insertionPoints !== undefined); }
        catch (e) { return false; }
    }

    // ---------- 换 ID：只替换全角空格之后的那段文字，保留头像/圆点和原有格式 ----------
    function replaceId(p, newId) {
        var txt = "";
        try { txt = p.contents; } catch (e0) { return "读不到段落内容"; }
        if (!txt) return "段落为空";
        var gi = txt.indexOf("\u3000");
        var idStart = (gi >= 0) ? gi + 1 : 0;
        var idEnd = txt.length - 1;                 // 去掉段落结束符
        if (idEnd < idStart) idEnd = idStart;
        var oldId = txt.substring(idStart, idEnd);
        if (oldId === newId) return "";             // 没变，跳过
        var sampleShift = 0, sampleSize = 0;
        try { sampleShift = p.characters.item(idStart).baselineShift; } catch (e1) {}
        try { sampleSize = p.characters.item(idStart).pointSize; } catch (e2) {}
        try {
            if (idEnd - 1 >= idStart) {
                p.characters.itemByRange(idStart, idEnd - 1).contents = newId;
            } else {
                p.insertionPoints.item(idStart).contents = newId;
            }
        } catch (e3) { return "写入失败：" + e3.message; }
        // 新文字重新套上原来的基线偏移和字号（不动其它格式）
        for (var ci = idStart; ci < p.characters.length - 1; ci++) {
            try { p.characters.item(ci).baselineShift = sampleShift; } catch (e4) {}
            try { if (sampleSize) p.characters.item(ci).pointSize = sampleSize; } catch (e5) {}
        }
        return "";
    }

    // ---------- 换头像：重新链接图片，尺寸对齐回原来的高度，版式不变 ----------
    function graphicsOf(p) {
        try { var ag = p.allGraphics; if (ag && ag.length) return ag; } catch (e1) {}
        try { var ap = p.allPageItems; if (ap && ap.length) return ap; } catch (e2) {}
        try { var rc = p.rectangles; if (rc && rc.length) return rc; } catch (e3) {}
        return null;
    }
    function replaceAvatar(p, path) {
        var f = new File(path);
        if (!f.exists) return "头像文件不存在：" + path;
        var gs = graphicsOf(p);
        if (!gs || gs.length < 1) return "这一行没有头像图片（保持原样）";
        var g = gs[0];
        var box = null;
        try { box = g.parent; } catch (e1) {}
        if (box && looksLikeTextFrame(box)) box = null;      // 绝不碰文本框
        var oldH = 0;
        if (box) { try { var b = box.geometricBounds; oldH = b[2] - b[0]; } catch (e2) {} }
        var linked = false;
        try { g.itemLink.relink(f); linked = true; } catch (e3) {}
        if (!linked && box) {
            try { box.place(f); linked = true; } catch (e4) {}
        }
        if (!linked) return "替换失败（链接与框架都写不进去）";
        if (box && oldH > 0) {
            var newH = 0;
            try { var b2 = box.geometricBounds; newH = b2[2] - b2[0]; } catch (e5) {}
            if (newH > 0 && Math.abs(newH - oldH) > 0.5) {
                var k = oldH / newH * 100;
                try { box.resize(k, k, AnchorPoint.CENTER_ANCHOR); } catch (e6) {}
            }
        }
        return "";
    }

    // ---------- 逐层替换 ----------
    var idChanged = 0, avatarChanged = 0, skipped = [];
    for (var k = 0; k < data.floors.length; k++) {
        if (k >= userParas.length) {
            skipped.push(data.floors[k].label + "（文档里没有对应用户名行）");
            continue;
        }
        var fl = data.floors[k];
        var para = story.paragraphs.item(userParas[k]);
        var msg1 = replaceId(para, fl.userName);
        if (msg1) { skipped.push(fl.label + " ID：" + msg1); } else { idChanged++; }

        if (fl.avatar) {
            var msg2 = replaceAvatar(para, fl.avatar);
            if (msg2) { skipped.push(fl.label + " 头像：" + msg2); } else { avatarChanged++; }
        }
    }

    log("ID 已更新 " + idChanged + " 个，头像已更新 " + avatarChanged + " 个");
    for (var s = 0; s < skipped.length && s < 60; s++) log("  跳过 " + skipped[s]);
    writeLog();

    var msg = "替换完成（版式未动）\n\nID 更新 " + idChanged + " 个\n头像更新 " + avatarChanged + " 个";
    if (skipped.length) msg += "\n\n跳过 " + skipped.length + " 处：\n" + skipped.slice(0, 8).join("\n") +
                              (skipped.length > 8 ? "\n…（详见 forum_update.log）" : "");
    alert(msg);
})();
