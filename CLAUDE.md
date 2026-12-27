# I.R.I.S

《鳴潮》養成決策工具。純靜態網頁（原生 ES module，無建置步驟、無相依套件），結構與更新流程見 README.md。

## 環境

- Node 不在系統 PATH 上，要用 conda 的 `iris` 環境：
  - 單次執行：`conda run -n iris npm test`、`conda run -n iris node bin/iris.mjs …`
  - 互動式終端機：`conda activate iris`
- `tools/*.py` 只用 Python 標準函式庫，系統的 `python3` 即可；`iris` 環境沒有自己的 `python3`。
- 本機預覽：`python3 -m http.server 8080`，開 http://localhost:8080 。
