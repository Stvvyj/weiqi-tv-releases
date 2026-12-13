# weiqi-tv-releases

電視圍棋的熱更新發布處。電視上的 App 會讀取這裡的 `manifest.json`，再下載 `bundles/<版本>/` 裡的檔案。

這個 repo 必須是**公開**的，電視才能下載。內容由主程式 repo 的 `tools/publish.py` 產生，請不要手動修改。
