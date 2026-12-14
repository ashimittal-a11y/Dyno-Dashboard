import os
import sys
import tempfile
import unittest
import urllib.parse

os.environ["DYNO_ISOLATED_MODE"] = "1"
os.environ["DYNO_ALLOW_PROD_WRITES"] = "0"
os.environ["DYNO_AUTH_STORE"] = "sqlite"

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import auth_store


class FakeReadOnlySupabaseStore:
    """Simulates production Supabase REST API and fails if any non-GET write is attempted."""

    def __init__(self):
        self.write_attempts = 0
        self.users = [
            {
                "id": "prod-editor-1",
                "full_name": "Ashi Mittal",
                "email": "ashi.mittal@purpleunited.com",
                "password_hash": auth_store.hash_password("ExistingPass123"),
                "role": "editor",
                "status": "active",
                "must_change_password": False,
                "created_by": "manannegi17@gmail.com",
                "created_at": "2026-12-02T09:56:35+00:00",
                "updated_at": "2026-12-02T09:56:35+00:00",
                "last_login_at": "2026-12-14T08:00:00+00:00",
            },
            {
                "id": "prod-reader-1",
                "full_name": "Ayush Gupta",
                "email": "ayush.gupta@purpleunited.com",
                "password_hash": auth_store.hash_password("ReaderPass456"),
                "role": "reader",
                "status": "active",
                "must_change_password": False,
                "created_by": "manannegi17@gmail.com",
                "created_at": "2026-12-01T13:47:34+00:00",
                "updated_at": "2026-12-01T13:47:34+00:00",
                "last_login_at": "2026-12-08T12:34:42+00:00",
            },
        ]
        self.perms = [
            {"user_id": "prod-editor-1", "section_key": s} for s in auth_store.VALID_SECTIONS
        ] + [
            {"user_id": "prod-reader-1", "section_key": "dashboard"},
            {"user_id": "prod-reader-1", "section_key": "finance"},
        ]
        self.audits = [
            {
                "id": "prod-audit-1",
                "admin_email": "manannegi17@gmail.com",
                "target_user_id": "prod-editor-1",
                "target_user_email": "ashi.mittal@purpleunited.com",
                "action": "USER_CREATED",
                "details": {"role": "editor"},
                "created_at": "2026-12-02T09:56:35+00:00",
            }
        ]

    def _rest(self, path, method="GET", payload=None, prefer=None):
        if method.upper() != "GET":
            self.write_attempts += 1
            raise AssertionError(f"PRODUCTION WRITE ATTEMPTED: {method} {path}")
        if path.startswith("dashboard_users?select=*"):
            return list(self.users)
        if path.startswith("dashboard_users?id=eq."):
            uid = path.split("id=eq.")[1].split("&")[0]
            return [u for u in self.users if u["id"] == uid]
        if path.startswith("dashboard_users?email=eq."):
            em = urllib.parse.unquote(path.split("email=eq.")[1].split("&")[0])
            return [u for u in self.users if u["email"].lower() == em.lower()]
        if path.startswith("user_section_permissions?select="):
            return list(self.perms)
        if path.startswith("user_section_permissions?user_id=eq."):
            uid = path.split("user_id=eq.")[1].split("&")[0]
            return [p for p in self.perms if p["user_id"] == uid]
        raise AssertionError(f"Unhandled GET path: {path}")

    def list_audit_logs(self, limit=100):
        return list(self.audits)[:limit]


class TestSupabaseReadIsolatedWriteAuthStore(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.tmp.name, "overlay.db")
        self.fake_remote = FakeReadOnlySupabaseStore()
        self.store = auth_store.SupabaseReadIsolatedWriteAuthStore(self.db_path, remote_store=self.fake_remote)

    def tearDown(self):
        self.tmp.cleanup()

    def test_lists_existing_users_and_audit_logs_and_filters(self):
        users = self.store.list_users()
        self.assertEqual(len(users), 2)
        self.assertEqual(len(self.store.list_users(role_filter="editor")), 1)
        self.assertEqual(len(self.store.list_users(role_filter="reader")), 1)
        self.assertEqual(len(self.store.list_users(status_filter="active")), 2)
        self.assertEqual(len(self.store.list_users(status_filter="inactive")), 0)
        self.assertEqual(len(self.store.list_users(search_query="ashi")), 1)
        logs = self.store.list_audit_logs(limit=50)
        self.assertEqual(len(logs), 1)
        self.assertEqual(self.fake_remote.write_attempts, 0)

    def test_existing_user_login_and_session_validation_zero_prod_writes(self):
        res, err, status = self.store.authenticate_reader_login("ashi.mittal@purpleunited.com", "ExistingPass123")
        self.assertEqual(status, 200)
        self.assertIsNone(err)
        self.assertTrue(res["token"].startswith("dyno_r_"))
        self.assertEqual(res["user"]["role"], "editor")
        self.assertEqual(len(res["user"]["permissions"]), 11)

        bad, _, bad_st = self.store.authenticate_reader_login("ashi.mittal@purpleunited.com", "WrongPass999")
        self.assertIsNone(bad)
        self.assertEqual(bad_st, 401)

        user, verr, vst = self.store.validate_reader_session(res["token"])
        self.assertEqual(vst, 200)
        self.assertIsNone(verr)
        self.assertEqual(user["email"], "ashi.mittal@purpleunited.com")

        self.store.revoke_session_token(res["token"])
        user2, _, vst2 = self.store.validate_reader_session(res["token"])
        self.assertIsNone(user2)
        self.assertEqual(vst2, 401)
        self.assertEqual(self.fake_remote.write_attempts, 0)

    def test_isolated_test_user_lifecycle_and_duplicate_protection(self):
        with self.assertRaises(FileExistsError):
            self.store.create_user("Dup", "ashi.mittal@purpleunited.com", "TestPass123", "active", ["dashboard"], "manannegi17@gmail.com")

        with self.assertRaises(PermissionError):
            self.store.delete_user("prod-editor-1", "manannegi17@gmail.com")

        created = self.store.create_user("QA Test User", "qa.isolated@purpleunited.com", "TestPass123", "active", ["dashboard"], "manannegi17@gmail.com", role="reader")
        self.assertEqual(len(self.store.list_users()), 3)

        login_res, _, st = self.store.authenticate_reader_login("qa.isolated@purpleunited.com", "TestPass123")
        self.assertEqual(st, 200)
        tok = login_res["token"]

        self.store.set_permissions(created["id"], ["dashboard", "finance"], "manannegi17@gmail.com")
        self.store.set_status(created["id"], "inactive", "manannegi17@gmail.com")
        u_after, _, st_after = self.store.validate_reader_session(tok)
        self.assertIsNone(u_after)
        self.assertEqual(st_after, 401)

        self.store.set_status(created["id"], "active", "manannegi17@gmail.com")
        self.store.reset_password(created["id"], "NewTestPass456", "manannegi17@gmail.com")
        self.store.revoke_access(created["id"], "manannegi17@gmail.com", deactivate=True)
        self.store.delete_user(created["id"], "manannegi17@gmail.com")
        self.assertEqual(len(self.store.list_users()), 2)
        self.assertEqual(self.fake_remote.write_attempts, 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
