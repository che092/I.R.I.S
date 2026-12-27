# I.R.I.S

《鳴潮》個人養成決策工具。

## 開啟

```
python3 -m http.server 8080
```

然後以瀏覽器開啟 http://localhost:8080 。不能直接雙擊 `index.html`，瀏覽器會擋下資料載入。

## 結構

| 位置 | 內容 |
|---|---|
| `data/` | 遊戲資料。`events.json`（活動、主線）與 `drops.json`（掉落統計）手動維護，其餘由腳本產生 |
| `js/core/` | 計算核心，純函式，網頁與 Node 共用。`calc.js` 單一目標，`plan.js` 多目標分配與排程，`state.js` 資料格式與遷移 |
| `js/ui/`、`js/app.js`、`js/store.js` | 介面、操作、保存與檔案同步 |
| `bin/iris.mjs` | 命令列／AI 入口 |
| `tools/build_data.py` | 下載並產生遊戲資料與縮圖 |
| `tests/` | 計算與資料格式測試 |

## 給 AI 使用

在個人頁建立同步檔案後，任何能讀到該檔案的程式都能使用同一份帳號資料與公式（需要 Node 20 以上）：

```
node bin/iris.mjs plan account/iris-account.json 安娜
node bin/iris.mjs json account/iris-account.json
node bin/iris.mjs calendar account/iris-account.json
```

直接修改帳號檔案時，要把 `updatedAt` 改成目前的毫秒時間戳，網頁重新取得焦點後才會採用。

## 資料格式

目前是 `schema: 2`。`state.js` 的 `sanitize` 會把 `schema: 1` 的資料補上個人資料、優先序與週本填寫時間；升級前的原檔另存在瀏覽器的 `iris.state.v1.schema1`。改格式時要保留舊版的讀取並補測試。

- `order`：養成目標優先序，庫存與波片都依此分配。
- `wallet.weeklyLeft`＋`weeklyAt`：本週週本剩餘次數與填寫時間。養成頁、個人頁與日曆都透過 `weeklyInfo()` 讀取，過了週一 04:00 自動回到 3 次。

## 分類依據

- 背包頁籤（武器／資源／素材）：遊戲資料表 `BinData/bag/itemmaintype`，名稱取自 `MultiText` 的 `ItemMainType_*_Name`；頁籤內的類型是遊戲標示的物品類型。貝幣在遊戲中不屬於任何頁籤，獨立顯示。
- 用途分區：共鳴者等級／突破、武器、技能升級（含固有技能與屬性節點）。經驗素材與貝幣歸在獨立的「經驗與貨幣」。
- 取得方式：依素材類型與遊戲內的取得途徑說明，由 `tools/build_data.py` 產生。

## 新版本更新

1. `python3 tools/build_data.py --version 4.1 --refresh`（版本號對應 WutheringWaves_Data 的分支）。資料格式若有變動，腳本會中止並指出哪一筆。
2. 依官方繁中公告更新 `data/events.json`（含 `mainline` 主線章節）。只有第三方來源的時間標 `"trust": "third"`。
3. `npm test`

## 計算假設

- 貝幣：角色經驗 ×0.35、武器經驗 ×0.4，取自遊戲資料表。
- 合成為 3 合 1，只使用扣掉自身需求後的剩餘。
- 每場掉落預設用社群抽樣統計（來源與樣本數在 `data/drops.json`），依聯覺等級選擇索拉等階；使用者填了自己的平均就改用該數字。
- 庫存依優先序扣給前面的目標；場數取「前幾個目標合併」的差額，多刷出來的會留給下一個目標。
- 完成日為逐場模擬：波片每 6 分鐘回復 1 點、隨到隨用；每週的週本次數優先打掉，其餘依優先序。野外採集與敵人掉落不計時間。
- 經驗瓶由大到小使用，餘數用最小的剩餘瓶補上。
- 不計副本同時掉落的其他素材。

## 來源與版權

資料與縮圖來自 [encore.moe](https://encore.moe/) 與 [WutheringWaves_Data](https://github.com/Arikatsu/WutheringWaves_Data)，部分新版本縮圖來自 [WutheringWaves_OverSea_StaticAssets](https://github.com/MoonShadow1976/WutheringWaves_OverSea_StaticAssets)。封面的像素人偶由 `js/ui/sprite.js` 逐部位繪製，造型參考遊戲中的 I.R.I.S.；網站圖示由 `tools/build_icon.py` 產生。遊戲圖像、名稱與相關內容版權屬庫洛遊戲。本專案為非官方的玩家自用工具。
