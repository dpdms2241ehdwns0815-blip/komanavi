// =============================================================================
// KomaNavi v6 BYOD Chrome Extension Content Script (Feature #5)
// 規約遵守: サーバー側自動スクレイピングは一切行わず、在学生本人が開いている
//           個人時間割テーブルのDOMだけをローカルで抽出しJSONダウンロードします。
// =============================================================================

(function () {
  const BUTTON_ID = "komanavi-byod-export-btn";
  if (document.getElementById(BUTTON_ID)) return;

  const btn = document.createElement("button");
  btn.id = BUTTON_ID;
  btn.textContent = "KomaNaviへ個人時間割を書き出す (JSON)";
  Object.assign(btn.style, {
    position: "fixed",
    right: "20px",
    bottom: "20px",
    zIndex: "99999",
    padding: "10px 16px",
    backgroundColor: "#111827",
    color: "#ffffff",
    border: "none",
    borderRadius: "10px",
    fontSize: "13px",
    fontWeight: "600",
    cursor: "pointer",
    boxShadow: "0 4px 14px rgba(0,0,0,0.25)",
  });

  btn.addEventListener("click", () => {
    const rows = Array.from(document.querySelectorAll("table tr"));
    const extracted = [];
    rows.forEach((tr, idx) => {
      const cells = Array.from(tr.querySelectorAll("td")).map((td) =>
        td.innerText.replace(/\s+/g, " ").trim()
      );
      if (cells.length >= 2 && cells.some((c) => c.length > 0)) {
        extracted.push({
          rowIndex: idx,
          sourceHost: window.location.hostname,
          capturedAt: new Date().toISOString(),
          cells,
        });
      }
    });

    const blob = new Blob(
      [JSON.stringify({ source: window.location.href, count: extracted.length, rows: extracted }, null, 2)],
      { type: "application/json;charset=utf-8" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `komanavi_byod_${window.location.hostname}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  document.body.appendChild(btn);
})();
