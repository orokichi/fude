# Fude — HTML / CSS / JS プレイグラウンド

<img src="public/icon.svg" width="72" align="right" alt="">

CodePen のように HTML・CSS・JavaScript をブラウザで書いて、そのまま公開できるオープンソースの Web アプリです。

## 主な機能
- **3ペインエディター**（CodeMirror 6）: シンタックスハイライト、Emmet、補完、折りたたみ、Vim キーバインドなど
- **凝ったプレビュー**: デバイス枠（スマホ・タブレット・デスクトップ）、回転、ズーム、幅ドラッグ、背景切替、全画面、コンソール（ログ・エラー・JS 実行）
- **公開**: コードを URL に圧縮して共有（サーバー不要）。公開ページ / エディターで開くリンク / 埋め込みコード / HTML ダウンロード
- **ライト・ダーク・自動**テーマ、5種類のエディター配色、アクセントカラー
- **設定 39 項目**（検索付き）
- **Codepilot**（左サイドバー）: 選択コードをコンテキストに添付して質問、AI がエディターをリアルタイムで自動編集、元に戻す
- **Trace Mode**: 作りたいサイトを入力 → お手本コードを左に生成 → 右で真似して書く。**Ghost** でお手本を重ねて違う行をマーク、Codepilot が間違いを提案、自分で直す / AI に直してもらう

## AI について
設定 → AI・Codepilot で [Groq Console](https://console.groq.com/keys) の API キーを登録します。キーはブラウザの localStorage にだけ保存され、Groq API に直接送信されます（つながらない場合は `/api/groq` の中継のみ）。
モデル: GPT OSS 120B / GPT OSS 20B / Qwen3.8 27B / Llama 3.3 70B Versatile / Llama 3.1 8B Instant / MiniMax M2.7 など（キーで使えるモデルを自動取得）。

## 開発
```bash
npm install
npm run dev
npm run build
```
Vercel にそのままデプロイできます（Vite + `api/groq.js` Edge Function）。

## ライセンス
MIT
