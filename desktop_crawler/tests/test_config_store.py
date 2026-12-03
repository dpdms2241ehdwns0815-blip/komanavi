from pathlib import Path
import tempfile
import unittest

from desktop_crawler.config_store import (
    ConfigStore,
    dpapi_decrypt,
    dpapi_encrypt,
    mask_secrets_text,
    sync_secrets_to_dotenv,
)
from desktop_crawler.paths import resolve_studio_paths


class TestConfigStore(unittest.TestCase):
    def test_dpapi_roundtrip_and_secret_masking(self) -> None:
        fake_sb = "sb_secret_" + "TestKeyValue998877"
        fake_r2 = "dummy_r2_secret_00001111"
        raw = ('{"SUPABASE_SERVICE_ROLE_KEY":"' + fake_sb + '"}').encode("utf-8")
        enc = dpapi_encrypt(raw)
        self.assertNotEqual(enc, raw)
        self.assertEqual(dpapi_decrypt(enc), raw)

        masked = mask_secrets_text(
            f"Err key={fake_sb} r2={fake_r2}",
            {"R2_SECRET_ACCESS_KEY": fake_r2},
        )
        self.assertNotIn(fake_sb, masked)
        self.assertNotIn(fake_r2, masked)

    def test_zero_typing_seed_auto_import_and_corrupt_recovery(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            home = Path(td)
            seed = home / "studio_seed.env"
            seed.write_text(
                "SUPABASE_URL=https://demo.supabase.co\n"
                + "SUPABASE_SERVICE_ROLE_KEY=" + "sb_secret_" + "SeedAutoImport12345\n"
                + "GEMINI_API_KEY=" + "AIza" + "SySeedAutoImport123456789012345\n"
                + "R2_ACCOUNT_ID=acc_seed_001\n",
                encoding="utf-8",
            )
            paths = resolve_studio_paths(studio_home_override=home)
            store = ConfigStore(paths)
            loaded = store.load_secrets(auto_bootstrap_seed=True)
            self.assertTrue(store.has_required_keys(loaded))
            self.assertEqual(loaded["R2_ACCOUNT_ID"], "acc_seed_001")
            self.assertTrue(paths.secrets_file.exists())

            # Corrupt secrets.enc (e.g. copied from another PC) -> must recover cleanly via seed without crashing
            paths.secrets_file.write_bytes(b"INVALID_DPAPI_BLOB_FROM_OTHER_PC")
            recovered = store.load_secrets(auto_bootstrap_seed=True)
            self.assertEqual(recovered["SUPABASE_URL"], "https://demo.supabase.co")

            # Without seed + corrupt secrets.enc -> empty dict, no crash
            seed.unlink()
            paths.secrets_file.write_bytes(b"INVALID_DPAPI_BLOB_2")
            empty = store.load_secrets(auto_bootstrap_seed=True)
            self.assertEqual(empty, {})
            self.assertTrue(store.last_decrypt_failed)

    def test_seed_rotation_updates_and_preserves_manual_edits_when_unchanged(self) -> None:
        import os

        with tempfile.TemporaryDirectory() as td:
            home = Path(td)
            seed = home / "studio_seed.env"
            seed.write_text(
                "SUPABASE_URL=https://v1.supabase.co\n"
                + "SUPABASE_SERVICE_ROLE_KEY=" + "sb_secret_" + "VersionOne123456\n"
                + "GEMINI_API_KEY=" + "AIza" + "SyVersionOne123456789012345678\n",
                encoding="utf-8",
            )
            paths = resolve_studio_paths(studio_home_override=home)
            store = ConfigStore(paths)
            prev_gemini = os.environ.get("GEMINI_API_KEY")
            try:
                loaded1 = store.load_secrets(auto_bootstrap_seed=True)
                self.assertEqual(loaded1["SUPABASE_URL"], "https://v1.supabase.co")
                self.assertEqual(os.environ.get("GEMINI_API_KEY"), loaded1["GEMINI_API_KEY"])

                # User manually edits SUPABASE_URL in Settings; SAME studio_seed.env must NOT clobber it!
                loaded1["SUPABASE_URL"] = "https://manual-override.supabase.co"
                store.save_secrets(loaded1)
                loaded2 = store.load_secrets(auto_bootstrap_seed=True)
                self.assertEqual(loaded2["SUPABASE_URL"], "https://manual-override.supabase.co")

                # New deployment replaces studio_seed.env (new SHA-256) -> MUST auto-refresh keys!
                seed.write_text(
                    "SUPABASE_URL=https://v2-prod.supabase.co\n"
                    + "SUPABASE_SERVICE_ROLE_KEY=" + "sb_secret_" + "VersionTwo987654\n"
                    + "GEMINI_API_KEY=" + "AIza" + "SyVersionTwo987654321098765432\n"
                    + "R2_BUCKET_CATALOG=komanavi-catalog\n",
                    encoding="utf-8",
                )
                loaded3 = store.load_secrets(auto_bootstrap_seed=True)
                self.assertEqual(loaded3["SUPABASE_URL"], "https://v2-prod.supabase.co")
                self.assertEqual(loaded3["R2_BUCKET_CATALOG"], "komanavi-catalog")
            finally:
                if prev_gemini is None:
                    os.environ.pop("GEMINI_API_KEY", None)
                else:
                    os.environ["GEMINI_API_KEY"] = prev_gemini

    def test_dotenv_sync_preserves_comments_and_creates_bak(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            env_p = Path(td) / ".env"
            env_p.write_text(
                "# Keep this comment\n"
                "CUSTOM_OTHER_KEY=stay_here\n"
                "SUPABASE_URL=https://old.supabase.co\n",
                encoding="utf-8",
            )
            sync_secrets_to_dotenv(
                env_p,
                {
                    "SUPABASE_URL": "https://new.supabase.co",
                    "R2_BUCKET_RAW": "komanavi-raw-syllabi",
                },
            )
            bak = Path(td) / ".env.bak"
            self.assertTrue(bak.exists())
            self.assertIn("https://old.supabase.co", bak.read_text(encoding="utf-8"))

            final_txt = env_p.read_text(encoding="utf-8")
            self.assertIn("# Keep this comment", final_txt)
            self.assertIn("CUSTOM_OTHER_KEY=stay_here", final_txt)
            self.assertIn("SUPABASE_URL=https://new.supabase.co", final_txt)
            self.assertIn("R2_BUCKET_RAW=komanavi-raw-syllabi", final_txt)


if __name__ == "__main__":
    unittest.main()
