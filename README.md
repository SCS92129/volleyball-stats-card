# 動機女排｜球員個人能力分析系統

純前端工具（React + TypeScript + Tailwind CSS）。資料只存在使用者自己的瀏覽器 LocalStorage，不會上傳；換裝置或清除瀏覽資料前，請先到「比賽紀錄」下載完整備份（JSON，含所有比賽的數據與評語；還原時不變動評分設定）。CSV 只包含單場的球員數據。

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
- `src/lib/insights.ts`：自動評語的文字與規則
- `src/lib/csv.ts`：CSV 範本、解析、同球員加總
- `src/components/PlayerCard.tsx`：1200×675 個人分析卡
