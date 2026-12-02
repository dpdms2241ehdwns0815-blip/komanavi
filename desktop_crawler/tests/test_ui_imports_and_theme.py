import unittest

from desktop_crawler.supabase_monitor import UniversitySnapshot
from desktop_crawler.ui.dashboard_tab import _classify_row_status
from desktop_crawler.ui.theme import PALETTES, get_palette, resolve_jp_font_family


class TestUiModulesAndTheme(unittest.TestCase):
    def test_dark_and_light_palettes_have_matching_keys(self) -> None:
        self.assertEqual(set(PALETTES["dark"].keys()), set(PALETTES["light"].keys()))
        self.assertNotEqual(get_palette("dark")["tree_bg"], get_palette("light")["tree_bg"])
        self.assertNotEqual(get_palette("dark")["tree_fg"], get_palette("light")["tree_fg"])

    def test_dashboard_status_classification(self) -> None:
        u_zero = UniversitySnapshot("u1", "u1", "A大学", "A", "e", True, False, False, 0, "-", 100)
        u_low = UniversitySnapshot("u2", "u2", "B大学", "A", "e", True, False, False, 42, "-", 100)
        u_ok = UniversitySnapshot("u3", "u3", "C大学", "A", "e", True, False, False, 100, "-", 100)
        self.assertEqual(_classify_row_status(u_zero), "0건")
        self.assertEqual(_classify_row_status(u_low), "임계치 미만")
        self.assertEqual(_classify_row_status(u_ok), "완료")

    def test_all_ui_modules_importable(self) -> None:
        import desktop_crawler.ui.app_window as app_window
        import desktop_crawler.ui.dashboard_tab as dashboard_tab
        import desktop_crawler.ui.error_report_tab as error_report_tab
        import desktop_crawler.ui.monitor_tab as monitor_tab
        import desktop_crawler.ui.settings_modal as settings_modal
        import desktop_crawler.ui.summary_modal as summary_modal

        self.assertTrue(callable(app_window.launch_studio_app))
        self.assertTrue(hasattr(dashboard_tab, "DashboardTab"))
        self.assertTrue(hasattr(monitor_tab, "MonitorTab"))
        self.assertTrue(hasattr(error_report_tab, "ErrorReportTab"))
        self.assertTrue(hasattr(settings_modal, "SettingsModal"))
        self.assertTrue(hasattr(summary_modal, "SummaryModal"))
        self.assertTrue(len(resolve_jp_font_family()) > 0)


if __name__ == "__main__":
    unittest.main()
