# 動機女排｜球員個人能力分析系統

純前端工具（React + TypeScript + Tailwind CSS）。資料只存在使用者自己的瀏覽器 LocalStorage，不會上傳；換裝置或清除瀏覽資料前，請先到「比賽紀錄」下載完整備份（JSON，含所有比賽的數據與評語；還原時不變動評分設定）。CSV 只包含單場的球員數據。

「全隊總覽」與「個人分析卡」可切換單場比賽或所有比賽。所有比賽的能力分數為各場平均（舉球用全部場次的到位率；接發、防守有記「到位」的場次合併計算比率，再與沒有到位紀錄的舊場次依場數平均）；不把次數加總後再套公式，否則幾場之後分數都會頂到上下限。

「數據輸入」可讀取用平板書寫的記分表 PDF（目前版本為 `public/score-sheet.pdf`，也相容「到位」排在最後的 v3 與沒有接發／防守「到位」欄的 v2，依表頭自動分辨）：在瀏覽器內依筆畫位置數「正」字（一劃一次），核對後填入；檔案不會上傳，原檔存於 IndexedDB。掃描檔與照片只能保存，無法自動讀取。更改記分表版面時需同步更新 `src/lib/tally.ts` 的 `LAYOUTS`。

接發與防守：同一場比賽只要有任何「到位」紀錄，該項就以（到位 × 100 ＋ 未到位 × 折算分）÷ 總次數計分；完全沒有的比賽沿用基準分扣失誤的舊公式。

未舉球者預設不計入舉球（可在「評分設定」關閉）。接發、防守、舉球不到 5 次時標示「次數少」，只提醒、不改變分數；沒有到位紀錄的場次無從得知總次數，不標示。

## 開發

需要 Node.js 22 以上。

```bash
npm install
npm run dev      # 本機預覽
npm test         # 計分與 CSV 測試
npm run build    # 產出 dist/
```

## 部署

- **GitHub Pages**：推送到 `main` 分支，並在 repo 的 Settings → Pages 將 Source 設為 GitHub Actions，`.github/workflows/deploy.yml` 會自動部署。
- **Vercel**：匯入 repo，Framework 選 Vite，其餘用預設值。

## 程式位置

- `src/lib/scoring.ts`：六維分數與綜合評分公式
- `src/lib/season.ts`：所有比賽的彙整評分
- `src/lib/insights.ts`：自動評語的文字與規則
- `src/lib/csv.ts`：CSV 範本、解析、同球員加總
- `src/components/PlayerCard.tsx`：1200×675 個人分析卡
