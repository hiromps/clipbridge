#!/usr/bin/env python3
"""ClipBridge の Microsoft Store（MSIX）版を作る。先に scripts/build_windows.py で exe を作っておく。

    # Store に提出する（署名なし。Partner Center が署名する）。Identity は packaging/msix/Package.appxmanifest に入っている
    python scripts/build_msix.py

    # この PC に入れて試す（開発用の証明書で署名する。証明書を信頼させるには管理者権限が要る）
    python scripts/build_msix.py --dev-cert

Identity は Partner Center の「製品 ID の表示」の値を manifest に入れてある。別の値で作るときは
--identity-name / --publisher / --publisher-display-name（環境変数 MSIX_IDENTITY_NAME ほか）で上書きできる。

レイアウト:
    ClipBridge.exe            スタートメニューから起動（PC 画面をブラウザーで開く）
    ClipBridgeAutostart.exe   同じ exe の別名。サインイン時の自動起動（startupTask）から起動され、
                              ブラウザーを開かない（startupTask には引数を渡せないため）
"""
from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app"))

import server  # noqa: E402

PACKAGING = ROOT / "packaging" / "msix"
EXE = ROOT / "build" / "windows" / "ClipBridge.exe"
LAYOUT = ROOT / "build" / "msix-layout"
STAGE = ROOT / "build" / "msix-manifest"  # 版と Identity を入れた manifest と画像（パッケージの外に置く）
OUT_DIR = ROOT / "build" / "msix"
DEV_CERT = ROOT / "build" / "msix-devcert.pfx"
DEV_PUBLISHER = "CN=ClipBridge Dev"
NS = "http://schemas.microsoft.com/appx/manifest/foundation/windows10"


def msix_version(version: str) -> str:
    """MSIX の版は 4 つの数字。Store では最後（Revision）を 0 にする決まりがある。"""
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError(f"バージョンの形式が違います: {version}")
    return f"{version}.0"


def stamp_manifest(source: Path, target: Path, *, version: str, name: str | None,
                   publisher: str | None, publisher_display_name: str | None,
                   display_name: str | None = None) -> dict:
    """manifest の版と Identity を書き換えた写しを作る。元のファイルは変えない。"""
    text = source.read_text(encoding="utf-8")

    def replace_attr(tag: str, attr: str, value: str) -> None:
        nonlocal text
        pattern = re.compile(rf'(<{tag}\b[^>]*?\s{attr}=")[^"]*(")', re.S)
        text, count = pattern.subn(lambda m: m.group(1) + value + m.group(2), text, count=1)
        if count != 1:
            raise ValueError(f"manifest に {tag} の {attr} が見つかりません")

    replace_attr("Identity", "Version", version)
    if name:
        replace_attr("Identity", "Name", name)
    if publisher:
        replace_attr("Identity", "Publisher", publisher)
    if publisher_display_name:
        escaped = publisher_display_name.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        text, count = re.subn(r"<PublisherDisplayName>[^<]*</PublisherDisplayName>",
                              f"<PublisherDisplayName>{escaped}</PublisherDisplayName>", text, count=1)
        if count != 1:
            raise ValueError("manifest に PublisherDisplayName が見つかりません")
    if display_name:
        # Store の名前（予約名）。Properties とスタートメニューの表示名の両方を変える
        escaped = display_name.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")
        text, count = re.subn(r"<DisplayName>[^<]*</DisplayName>", f"<DisplayName>{escaped}</DisplayName>", text, count=1)
        text, count2 = re.subn(r'(<uap:VisualElements\b[^>]*?\sDisplayName=")[^"]*(")',
                               lambda m: m.group(1) + escaped + m.group(2), text, count=1, flags=re.S)
        if count != 1 or count2 != 1:
            raise ValueError("manifest に DisplayName が見つかりません")
    target.write_text(text, encoding="utf-8")
    identity = ET.parse(target).getroot().find(f"{{{NS}}}Identity")
    return dict(identity.attrib)


def prepare_layout(exe: Path = EXE, layout: Path = LAYOUT) -> Path:
    if not exe.exists():
        raise FileNotFoundError(f"{exe} がありません。先に python scripts/build_windows.py を実行してください")
    if layout.exists():
        shutil.rmtree(layout)
    layout.mkdir(parents=True)
    shutil.copy2(exe, layout / "ClipBridge.exe")
    shutil.copy2(exe, layout / server.AUTOSTART_EXE_NAME)
    if STAGE.exists():
        shutil.rmtree(STAGE)
    shutil.copytree(PACKAGING / "Assets", STAGE / "Assets")
    return layout


def winapp(*args: str) -> None:
    env = {**os.environ, "WINAPP_CLI_TELEMETRY_OPTOUT": "1"}
    exe = shutil.which("winapp")
    if not exe:
        raise FileNotFoundError("winapp が見つかりません。winget install Microsoft.winappcli --source winget で入れてください")
    subprocess.run([exe, *args], check=True, env=env)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--identity-name", default=os.environ.get("MSIX_IDENTITY_NAME"))
    parser.add_argument("--publisher", default=os.environ.get("MSIX_PUBLISHER"))
    parser.add_argument("--publisher-display-name", default=os.environ.get("MSIX_PUBLISHER_DISPLAY_NAME"))
    parser.add_argument("--display-name", default=os.environ.get("MSIX_DISPLAY_NAME"),
                        help="Partner Center で予約したアプリ名（manifest の既定と違うときだけ）")
    parser.add_argument("--dev-cert", action="store_true", help="開発用の証明書で署名する（この PC で試す用）")
    args = parser.parse_args(argv)

    version = msix_version(server.__version__)
    if args.dev_cert and args.publisher and args.publisher != DEV_PUBLISHER:
        parser.error("--dev-cert のときは --publisher を指定しないでください（開発用の証明書の名前と合わなくなります）")
    layout = prepare_layout()
    manifest = STAGE / "Package.appxmanifest"
    identity = stamp_manifest(
        PACKAGING / "Package.appxmanifest", manifest, version=version,
        name=args.identity_name, publisher=DEV_PUBLISHER if args.dev_cert else args.publisher,
        publisher_display_name=args.publisher_display_name, display_name=args.display_name,
    )
    store_ready = not args.dev_cert and identity["Publisher"] != DEV_PUBLISHER
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    output = OUT_DIR / f"{identity['Name']}_{version}_x64.msix"
    package_args = ["package", str(layout), "--manifest", str(manifest), "--output", str(output), "--skip-pri"]
    if args.dev_cert:
        if not DEV_CERT.exists():
            winapp("cert", "generate", "--publisher", DEV_PUBLISHER, "--output", str(DEV_CERT), "--if-exists", "skip")
        package_args += ["--cert", str(DEV_CERT)]
    else:
        package_args.append("--no-sign")
    winapp(*package_args)
    print(f"\nMSIX: {output}")
    print(f"Identity: {identity['Name']} / {identity['Publisher']} / {identity['Version']}")
    if args.dev_cert:
        print("試し方: 管理者の PowerShell で winapp cert install build\\msix-devcert.pfx を 1 回実行し、"
              f"Add-AppxPackage {output} で入れる")
    elif not store_ready:
        print("注意: Identity が開発用のままです。Store に出すときは --identity-name と --publisher を指定してください")
    return 0


if __name__ == "__main__":
    sys.exit(main())
