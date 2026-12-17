// fix_opbox.jsx — 只重新套用「主楼外框」，不动任何排版和内容。
// 适用：主楼的灰框只剩用户名那一行（合并断开了），或者被手工改乱了。
// 原理：主楼 = 第一个"论坛-用户名"段落 → 下一个"论坛-用户名"段落之前的所有段落，
//       统一开启段落边框并勾选"合并连续段落边框"，就会重新合成一整块方框。

#target indesign

(function () {
    var OP_BOX_TOP = 18;        // 框线离段落顶部的距离（pt），调大 = 框线往上移
    var OP_BOX_BOTTOM = 10;
    var OP_BOX_SIDE = 8;
    var LINE_W = 0.75;

    var doc = app.activeDocument;
    if (!doc) { alert("请先打开文档。"); return; }
    try { app.scriptPreferences.measurementUnit = MeasurementUnits.POINTS; } catch (eMU) {}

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
    if (!frame) { alert("找不到名为「论坛排版」的文本框。"); return; }
    var story = frame.parentStory;

    // ---------- 主楼范围 ----------
    var first = -1, second = -1;
    for (var j = 0; j < story.paragraphs.length; j++) {
        var sn = "";
        try { sn = story.paragraphs.item(j).appliedParagraphStyle.name; } catch (eS) {}
        if (sn === "论坛-用户名") {
            if (first < 0) first = j;
            else if (second < 0) { second = j; break; }
        }
    }
    if (first < 0) { alert("找不到「论坛-用户名」段落。"); return; }
    var end = (second < 0) ? story.paragraphs.length - 1 : second - 1;

    var borderColW;
    try { borderColW = ParagraphBorderEnum.COLUMN_WIDTH; } catch (e1) {}
    if (borderColW === undefined) { try { borderColW = RuleWidth.COLUMN_WIDTH; } catch (e2) {} }
    if (borderColW === undefined) { try { borderColW = COLUMN_WIDTH; } catch (e3) {} }

    var cOpBox = doc.colors.itemByName("论坛主楼框");

    var n = 0;
    for (var k = first; k <= end; k++) {
        var p = story.paragraphs.item(k);
        try { p.paragraphBorderOn = true; } catch (e) {}
        if (cOpBox.isValid) { try { p.paragraphBorderColor = cOpBox; } catch (e) {} }
        try { p.paragraphBorderTopLineWeight = LINE_W; } catch (e) {}
        try { p.paragraphBorderBottomLineWeight = LINE_W; } catch (e) {}
        try { p.paragraphBorderLeftLineWeight = LINE_W; } catch (e) {}
        try { p.paragraphBorderRightLineWeight = LINE_W; } catch (e) {}
        try { p.paragraphBorderTopOffset = OP_BOX_TOP; } catch (e) {}
        try { p.paragraphBorderBottomOffset = OP_BOX_BOTTOM; } catch (e) {}
        try { p.paragraphBorderLeftOffset = OP_BOX_SIDE; } catch (e) {}
        try { p.paragraphBorderRightOffset = OP_BOX_SIDE; } catch (e) {}
        if (borderColW !== undefined) { try { p.paragraphBorderWidth = borderColW; } catch (e) {} }
        try { p.mergeConsecutiveParaBorders = true; } catch (e) {}
        try { p.paragraphBorderDisplayIfSplits = true; } catch (e) {}
        n++;
    }

    alert("主楼外框已重新套用：" + n + " 段（第 " + (first + 1) + "–" + (end + 1) + " 段）。\n\n" +
          "如果框还是合不成一整块，说明中间有段落被手工改过边框，\n请把那一段也选中、勾选「合并连续段落边框」。");
})();
