"""scripts/build_msix.py（Microsoft Store 版の MSIX を作るスクリプト）のテスト。"""
from __future__ import annotations

import importlib.util
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("build_msix", ROOT / "scripts" / "build_msix.py")
build_msix = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build_msix)
NS = {"m": build_msix.NS, "d": "http://schemas.microsoft.com/appx/manifest/desktop/windows10"}


def test_msix_version_uses_zero_revision():
    assert build_msix.msix_version("2.8.0") == "2.8.0.0"
    with pytest.raises(ValueError):
        build_msix.msix_version("2.8")


def test_stamp_manifest_sets_identity_without_touching_the_source(tmp_path):
    source = build_msix.PACKAGING / "Package.appxmanifest"
    before = source.read_text(encoding="utf-8")
    target = tmp_path / "Package.appxmanifest"
    identity = build_msix.stamp_manifest(
        source, target, version="2.8.0.0", name="12345Example.ClipBridge",
        publisher="CN=00000000-1111-2222-3333-444444444444", publisher_display_name="A & B",
    )
    assert identity["Name"] == "12345Example.ClipBridge" and identity["Version"] == "2.8.0.0"
    assert identity["Publisher"] == "CN=00000000-1111-2222-3333-444444444444"
    root = ET.parse(target).getroot()
    assert root.find("m:Properties/m:PublisherDisplayName", NS).text == "A & B"
    assert source.read_text(encoding="utf-8") == before


def test_manifest_starts_the_autostart_exe_without_arguments():
    root = ET.parse(build_msix.PACKAGING / "Package.appxmanifest").getroot()
    app = root.find("m:Applications/m:Application", NS)
    assert app.get("Executable") == "ClipBridge.exe"
    startup = app.find("m:Extensions/d:Extension[@Category='windows.startupTask']", NS)
    assert startup.get("Executable") == build_msix.server.AUTOSTART_EXE_NAME
    assert startup.find("d:StartupTask", NS).get("TaskId") == build_msix.server.STARTUP_TASK_ID
    assert [c.get("Name") for c in root.find("m:Capabilities", NS)] == ["runFullTrust"]


def test_display_name_matches_the_reserved_store_name(tmp_path):
    source = build_msix.PACKAGING / "Package.appxmanifest"
    root = ET.parse(source).getroot()
    uap = {"u": "http://schemas.microsoft.com/appx/manifest/uap/windows10"}
    reserved = "ClipBridge - iPhone クリップボード共有"
    assert root.find("m:Properties/m:DisplayName", NS).text == reserved
    assert root.find("m:Applications/m:Application/u:VisualElements", {**NS, **uap}).get("DisplayName") == reserved
    target = tmp_path / "Package.appxmanifest"
    build_msix.stamp_manifest(source, target, version="2.8.0.0", name=None, publisher=None,
                              publisher_display_name=None, display_name='別の "名前"')
    stamped = ET.parse(target).getroot()
    assert stamped.find("m:Properties/m:DisplayName", NS).text == '別の "名前"'
    assert stamped.find("m:Applications/m:Application/u:VisualElements", {**NS, **uap}).get("DisplayName") == '別の "名前"'
