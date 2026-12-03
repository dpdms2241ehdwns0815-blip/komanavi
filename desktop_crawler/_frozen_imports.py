"""
KomaNavi Crawler Studio — PyInstaller Frozen Hidden-Import Anchor (`desktop_crawler/_frozen_imports.py`)
========================================================================================================
Ensures all runtime dependencies used dynamically by `runpy.run_path()` child crawlers under
`KomaNaviCrawler.exe --worker <script.py>` are discovered and bundled by PyInstaller.
"""

from __future__ import annotations

# Core crawler & HTTP / HTML / PDF / AI / Supabase dependencies
import bs4  # noqa: F401
import dotenv  # noqa: F401
import google.genai  # noqa: F401
import lxml  # noqa: F401
import lxml.etree  # noqa: F401
import lxml.html  # noqa: F401
import playwright.async_api  # noqa: F401
import playwright.sync_api  # noqa: F401
import pypdf  # noqa: F401
import requests  # noqa: F401
import soupsieve  # noqa: F401
import supabase  # noqa: F401

# Desktop GUI & image dependencies
import customtkinter  # noqa: F401
import PIL  # noqa: F401
import PIL.Image  # noqa: F401

# Studio internal modules
import desktop_crawler.ai_healer  # noqa: F401
import desktop_crawler.config_store  # noqa: F401
import desktop_crawler.crawl_orchestrator  # noqa: F401
import desktop_crawler.db_ops_service  # noqa: F401
import desktop_crawler.error_classifier  # noqa: F401
import desktop_crawler.paths  # noqa: F401
import desktop_crawler.playwright_bootstrap  # noqa: F401
import desktop_crawler.process_guard  # noqa: F401
import desktop_crawler.report_exporter  # noqa: F401
import desktop_crawler.supabase_monitor  # noqa: F401
import desktop_crawler.ui.app_window  # noqa: F401
import desktop_crawler.ui.dashboard_tab  # noqa: F401
import desktop_crawler.ui.db_ops_tab  # noqa: F401
import desktop_crawler.ui.error_report_tab  # noqa: F401
import desktop_crawler.ui.monitor_tab  # noqa: F401
import desktop_crawler.ui.settings_modal  # noqa: F401
import desktop_crawler.ui.summary_modal  # noqa: F401
import desktop_crawler.ui.theme  # noqa: F401
import desktop_crawler.windows_power  # noqa: F401
