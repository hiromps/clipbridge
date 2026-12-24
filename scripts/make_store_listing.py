#!/usr/bin/env python3
"""Partner Center の「ストア登録情報のインポート」用フォルダーを作る。

    python scripts/make_store_listing.py <Partner Center からエクスポートした listingData-*.csv>

出力: packaging/msix/store-listing/（listingData.csv と images/）。このフォルダーごと
Partner Center の「ストア登録情報 › 登録情報のインポート」でアップロードする。
Partner Center では「登録情報のインポート › フォルダーのインポート」で store-listing フォルダーを選ぶ。

決まり（https://learn.microsoft.com/windows/apps/publish/publish-your-app/msix/import-and-export-store-listings）:
- Field / ID / Type の列は変えない。言語の列（ja-jp）は 1 行目の空いた列に足す。default の列だけでは
  どの言語の登録情報も作られない（まだパッケージを上げていない製品のエクスポートは default しかない）
- 画像のパスは、選んだフォルダーの名前から書く（例: store-listing/images/screenshot-1.png）
- フォルダーの中の .csv は 1 つだけにする

このインポートに入らない設定（提出のたびに Partner Center で確かめる）:
- 「プロパティ › 製品の申告」の「このアプリではユーザーが購入を行うことができますが、Microsoft Store
  コマース システムは使用されません」にチェックを入れる。説明文に Pro（Stripe 決済）の案内があるので、
  これが無いと審査で落ちる（2026-11 に「In-Product Purchase Found In: Metadata-Description」で不合格）
"""
from __future__ import annotations

import csv
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
IMAGES = ROOT / "packaging" / "msix" / "store-images"
OUT = ROOT / "packaging" / "msix" / "store-listing"
LANGUAGE = "ja-jp"
TITLE = "ClipBridge - iPhone クリップボード共有"  # Partner Center で予約した名前と同じにする

DESCRIPTION = """\
ClipBridge は、iPhone と Windows PC のあいだで、コピーした文字や画像を受け渡すアプリです。
iPhone でコピーした文字を PC で貼り付けたり、PC で撮ったスクリーンショットを iPhone に送ったりできます。

■ できること
・iPhone でコピーした文字を、PC のクリップボードへ（Ctrl+V ですぐ貼り付け）
・PC でコピーした文字や画像を、iPhone の画面に表示してコピー・保存
・iPhone の写真を PC へ送り、クリップボードに入れたり、フォルダーに保存したり
・iPhone のショートカット 1 つで、同じ Tailscale アカウントの複数の PC に届ける
・iPhone 側はブラウザー（Safari）で使えます。ホーム画面に追加すればアプリのように開けます

■ 安全のしくみ
通信は、お使いの端末どうしを直接つなぐ Tailscale のネットワークの中だけで行います。
コピーした内容が当社のサーバーを通ることはありません。PC の設定画面は、その PC 自身からしか開けません。

■ 使い始めるまで
1. PC と iPhone に Tailscale（無料プランで使えます）を入れて、同じアカウントでログイン
2. ClipBridge を起動すると、PC の画面が Tailscale の設定を確認します
3. iPhone のカメラで QR コードを読み取れば、接続は完了です

■ 料金
基本機能（文字と画像の受け渡し、PC 2 台までの切り替え）は無料です。
ClipBridge Pro（月額 500 円 / 年額 5,000 円、税込、14 日間無料）では、3 台目以降の PC、クリップボードの履歴（直近 100 件の検索・再送・ピン留め）、画像の保存ルール、PC のホットキー、優先サポートが使えます。
Pro のお申し込みと解約は、アプリ内のリンクから当社のサイト（決済は Stripe）で行います。Microsoft Store の決済は使いません。

■ 動作環境
・Windows 10（バージョン 1903 以降）/ Windows 11
・iPhone（iOS の Safari）
・PC と iPhone の両方に Tailscale

Tailscale は Tailscale Inc. の商標です。ClipBridge は同社とは無関係です。
iPhone は Apple Inc. の商標です。
"""

SHORT_DESCRIPTION = "iPhone と Windows PC のあいだで、コピーした文字や画像を受け渡すアプリ。Tailscale のネットワークで端末どうしが直接つながり、内容は当社のサーバーを通りません。"

RELEASE_NOTES = """\
・iPhone の画面から QR コードを読み取り、PC を追加できるようになりました。カメラの切り替えにも対応しています。
・ホーム画面から起動すると、最後に使った PC に自動で再接続します。
・接続診断と PC 一覧の状態表示を追加し、表示名・アイコン・お気に入りを設定できるようになりました。
・PC から新しいペアリングを個別に解除できるようになりました。
・Pro の履歴に自動削除の設定を追加しました。ピン留めした履歴は残ります。
"""

FEATURES = [
    "iPhone でコピーした文字を PC のクリップボードへ。Ctrl+V ですぐ貼り付け",
    "PC でコピーした文字や画像を iPhone に表示。そのままコピーや写真への保存ができます",
    "iPhone の写真を PC へ送り、クリップボードに入れたりフォルダーに保存したり",
    "QR コードを読むだけで iPhone と接続",
    "iPhone のショートカット 1 つで、同じ Tailscale アカウントの複数の PC に届ける",
    "通信は Tailscale のネットワーク内だけ。コピーした内容は当社のサーバーを通りません",
    "Pro: クリップボードの履歴（直近 100 件の検索・再送・ピン留め）",
    "Pro: 3 台目以降の PC、画像の保存ルール、PC のホットキー",
]

SEARCH_TERMS = ["クリップボード共有", "iPhone", "コピー", "貼り付け", "Tailscale", "clipboard", "画像転送"]

SCREENSHOTS = [  # (ファイル名, キャプション)
    ("screenshot-1-home.png", "iPhone でコピー、PC で貼り付け。文字も画像も直接やり取りします"),
    ("screenshot-2-connect.png", "QR コードを読むだけで接続。Tailscale の確認も画面の案内どおりに"),
    ("screenshot-3-images.png", "iPhone の写真を、そのまま PC のクリップボードへ"),
    ("screenshot-4-history.png", "Pro: 履歴から何度でも呼び出せる（直近 100 件）"),
    ("screenshot-5-settings.png", "ショートカット 1 つで、同じアカウントのすべての PC に"),
]

LOGOS = {  # 項目名: ファイル名
    "StoreLogo720x1080": "poster-1440x2160.png",
    "StoreLogo1080x1080": "boxart-1080x1080.png",
    "StoreLogo300x300": "app-tile-icon-300x300.png",
}

MIN_HARDWARE = []  # 特別な要件はない（OS の版は manifest で決まる）

VALUES: dict[str, str] = {
    "Title": TITLE,
    "ShortTitle": "ClipBridge",
    "SortTitle": "ClipBridge",
    "VoiceTitle": "クリップブリッジ",
    "Description": DESCRIPTION.strip(),
    "ShortDescription": SHORT_DESCRIPTION,
    "ReleaseNotes": RELEASE_NOTES.strip(),
    "DevStudio": "ミノル化学工業株式会社",
    "CopyrightTrademarkInformation": "© 2026 ミノル化学工業株式会社",
    **{f"Feature{i}": text for i, text in enumerate(FEATURES, 1)},
    **{f"SearchTerm{i}": text for i, text in enumerate(SEARCH_TERMS, 1)},
    **{f"DesktopScreenshot{i}": f"{OUT.name}/images/{name}" for i, (name, _) in enumerate(SCREENSHOTS, 1)},
    **{f"DesktopScreenshotCaption{i}": caption for i, (_, caption) in enumerate(SCREENSHOTS, 1)},
    **{key: f"{OUT.name}/images/{name}" for key, name in LOGOS.items()},
}

# Partner Center の上限（文字数）
LIMITS = {"Description": 10000, "ShortDescription": 1000, "ReleaseNotes": 1500, "ShortTitle": 50,
          "CopyrightTrademarkInformation": 200, "DevStudio": 255}


def check() -> None:
    for key, limit in LIMITS.items():
        if len(VALUES.get(key, "")) > limit:
            raise ValueError(f"{key} が {limit} 文字を超えています（{len(VALUES[key])}）")
    for key, value in VALUES.items():
        if key.startswith("Feature") and len(value) > 200:
            raise ValueError(f"{key} が 200 文字を超えています")
        if key.startswith("DesktopScreenshotCaption") and len(value) > 200:
            raise ValueError(f"{key} が 200 文字を超えています")
        if key.startswith("SearchTerm") and len(value) > 30:
            raise ValueError(f"{key} が 30 文字を超えています")
    if len(FEATURES) > 20 or len(SEARCH_TERMS) > 7 or len(SCREENSHOTS) > 10:
        raise ValueError("項目の数が上限を超えています")
    if sum(len(term.split()) for term in SEARCH_TERMS) > 21:
        raise ValueError("検索語の単語数が 21 を超えています")


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print(__doc__)
        return 2
    check()
    template = Path(argv[0])
    with template.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.reader(f))
    header = rows[0]
    if header[:4] != ["Field", "ID", "Type (種類)", "default"] and header[:2] != ["Field", "ID"]:
        raise ValueError(f"エクスポートした CSV の形ではありません: {header}")
    if LANGUAGE not in header:
        header.append(LANGUAGE)  # 日本語の登録情報を作る
    value_col = header.index(LANGUAGE)
    width = len(header)
    rows = [header] + [row + [""] * (width - len(row)) for row in rows[1:]]
    names = {row[0] for row in rows[1:] if row}
    missing = set(VALUES) - names
    if missing:
        raise ValueError(f"テンプレートに無い項目です: {sorted(missing)}")
    for row in rows[1:]:
        if row and row[0] in VALUES:
            row[value_col] = VALUES[row[0]]

    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "images").mkdir(parents=True)
    for name in [n for n, _ in SCREENSHOTS] + list(LOGOS.values()):
        shutil.copy2(IMAGES / name, OUT / "images" / name)
    # エクスポートと同じ形（UTF-8 の BOM、CRLF、最後の行に改行なし）で書く
    import io

    buffer = io.StringIO()
    csv.writer(buffer, lineterminator="\r\n").writerows(rows)
    text = buffer.getvalue()
    if text.endswith("\r\n"):
        text = text[:-2]
    (OUT / "listingData.csv").write_text(text, encoding="utf-8-sig", newline="")
    print(f"作成しました: {OUT}")
    print(f"  埋めた項目 {len(VALUES)} 個、画像 {len(SCREENSHOTS) + len(LOGOS)} 枚")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
