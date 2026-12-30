"""Backups to Google Drive, with Google's answers and pg_dump replaced by fakes."""

import json
import os
import sys
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import pytest

from app.extensions import db
from app.models.audit import AuditLog
from app.models.backup import BackupLink, BackupRun
from app.services import backups, google_drive

SECRET = "refresh-secret"
CALLBACK = "/backups/google/callback"


class FakeGoogle:
    """Answers like Google and remembers what is in the Drive."""

    def __init__(self):
        self.files, self.deleted, self.scope, self.refuse = {}, [], google_drive.SCOPE, {}
        self.count = 0

    def add(self, **file):
        self.count += 1
        self.files[f"id{self.count}"] = file
        return f"id{self.count}"

    def request(self, method, url, *, headers, timeout, params=None, data=None, json=None):
        for part, (status, text) in self.refuse.items():
            if part in url:
                return self.reply(status, text)
        if url == google_drive.TOKEN_URL:
            return self.reply(200, {"access_token": "access", "refresh_token": SECRET, "scope": self.scope})
        if url == google_drive.REVOKE_URL:
            assert data == {"token": SECRET}
            return self.reply(200, {})
        if url == "https://upload.example/1":
            content = data.read()
            self.pending["content"] = content
            return self.reply(200, {"id": self.add(**self.pending), "size": str(len(content))})
        assert headers["Authorization"] == "Bearer access"
        if url.endswith("/about"):
            return self.reply(200, {"user": {"emailAddress": "owner@example.com"}})
        if url == google_drive.UPLOAD_URL:
            self.pending = {"name": json["name"], "folder": json["parents"][0]}
            return self.reply(200, {}, {"Location": "https://upload.example/1"})
        if url.endswith("/files"):
            if method == "POST":
                return self.reply(200, {"id": self.add(name=json["name"])})
            found = [id for id, file in self.files.items() if file["name"] == google_drive.FOLDER_NAME]
            return self.reply(200, {"files": [{"id": id} for id in found]})
        file_id = url.rsplit("/", 1)[1]
        if file_id not in self.files:
            return self.reply(404, "notFound")
        if method == "DELETE":
            self.deleted.append(file_id)
            del self.files[file_id]
        return self.reply(200, {"trashed": False})

    @staticmethod
    def reply(status, body, headers=None):
        text = body if isinstance(body, str) else json.dumps(body)
        return SimpleNamespace(ok=status < 400, status_code=status, text=text, json=lambda: body, headers=headers or {})

    def backups(self):
        return [file for file in self.files.values() if "content" in file]


@pytest.fixture()
def google(api_app, monkeypatch, tmp_path):
    fake = FakeGoogle()
    monkeypatch.setattr(google_drive.requests, "request", fake.request)
    monkeypatch.setattr(backups.tempfile, "tempdir", str(tmp_path))
    monkeypatch.setattr(backups, "dump_database", lambda path: open(path, "wb").write(b"PGDMP data"))
    api_app.config.update(GOOGLE_CLIENT_ID="client", GOOGLE_CLIENT_SECRET="s", PUBLIC_URL="https://shop.example.com")
    return fake


def start(owner):
    return parse_qs(urlsplit(owner.send("/backups/google/start", status=200)["url"]).query)


def come_back(client, query):
    response = client.call("GET", f"{CALLBACK}?{query}")
    assert response.status_code == 302
    return response.headers["Location"]


@pytest.fixture()
def linked(owner, google):
    assert come_back(owner, f"code=c&state={start(owner)['state'][0]}") == "/settings?drive=connected"
    return owner


@pytest.fixture()
def context(api_app, linked):
    with api_app.app_context():
        yield


# ---- linking ---------------------------------------------------------------------------------------------------


def test_linking_asks_for_little_and_never_shows_the_token(owner, google):
    asked = start(owner)
    assert asked["scope"] == ["https://www.googleapis.com/auth/drive.file"]
    assert asked["redirect_uri"] == ["https://shop.example.com/api/v1/backups/google/callback"]
    assert come_back(owner, f"code=c&state={asked['state'][0]}").endswith("connected")
    status = owner.read("/backups")
    assert status["link"]["account_email"] == "owner@example.com"
    assert SECRET not in json.dumps(status)


def test_only_an_answer_to_our_own_question_links_a_drive(api_app, owner, google):
    assert come_back(owner, "code=c&state=").endswith("failed")
    state = start(owner)["state"][0]
    assert come_back(owner, "code=c&state=forged%C3%A9").endswith("failed")
    assert come_back(owner, f"code=c&state={state}").endswith("failed"), "a state works once"
    state = start(owner)["state"][0]
    assert come_back(owner, f"error=access_denied&state={state}").endswith("denied")
    google.scope = "openid"
    assert come_back(owner, f"code=c&state={start(owner)['state'][0]}").endswith("failed")
    assert owner.read("/backups")["link"] is None


def test_without_a_google_client_nothing_can_be_linked(owner):
    assert owner.read("/backups")["configured"] is False
    assert owner.call("POST", "/backups/google/start").status_code == 400
    assert owner.call("POST", "/backups/run").status_code == 400


def test_disconnecting_forgets_the_token_even_if_google_does_not_answer(api_app, linked, google):
    google.refuse["revoke"] = (500, "down")
    assert linked.send("/backups/disconnect", status=200)["link"] is None
    with api_app.app_context():
        assert BackupLink.query.count() == 0
        actions = {row.action for row in AuditLog.query.filter_by(entity_type="backup")}
    assert actions == {"connect_backup", "disconnect_backup"}


# ---- when ------------------------------------------------------------------------------------------------------


def colombo(day, hour, minute=0):
    return datetime(2027, 1, day, hour, minute, tzinfo=backups.COLOMBO).astimezone(timezone.utc)


def add_run(status, at, **more):
    run = BackupRun(trigger="nightly", status=status, created_at=at, finished_at=at, **more)
    db.session.add(run)
    db.session.commit()
    return run


def test_a_backup_is_due_each_night_in_shop_time(context):
    link = db.session.get(BackupLink, 1)
    link.connected_at = colombo(1, 9)
    db.session.commit()
    assert backups.is_due(link, colombo(1, 9, 1)), "the first one does not wait for the night"
    add_run("done", colombo(1, 9, 1))
    assert not backups.is_due(link, colombo(1, 21, 59))
    assert backups.is_due(link, colombo(1, 22))
    assert backups.is_due(link, colombo(3, 8)), "missed nights are caught up"
    add_run("failed", colombo(3, 8))
    assert not backups.is_due(link, colombo(3, 8, 59))
    assert backups.is_due(link, colombo(3, 9))
    add_run("done", colombo(3, 9))
    assert not backups.is_due(link, colombo(3, 21))
    link.connected_at = colombo(3, 10)
    assert backups.is_due(link, colombo(3, 10)), "a new link gets its own first backup"


def test_overdue_after_two_days(context):
    now = datetime.now(timezone.utc)
    assert not backups.get_status(now)["overdue"]
    assert backups.get_status(now + timedelta(hours=49))["overdue"]


# ---- making them -----------------------------------------------------------------------------------------------


def test_asking_twice_makes_one_backup(api_app, linked, google, tmp_path):
    for _ in range(2):
        assert linked.send("/backups/run", status=200)["in_progress"]
    with api_app.app_context():
        assert backups.tick(colombo(1, 22, 5)).status == "done"
        assert backups.tick() is None or BackupRun.query.count() == 1
    files = google.backups()
    assert [(file["name"], file["content"]) for file in files] == [("toolledger-2027-01-01-2205.dump", b"PGDMP data")]
    status = linked.read("/backups")
    assert status["last_success"]["size_bytes"] == 10 and not status["in_progress"]
    assert list(tmp_path.glob("*.dump")) == []


def test_a_deleted_folder_is_made_again(context, google):
    old = db.session.get(BackupLink, 1).folder_id
    del google.files[old]
    assert backups.tick().status == "done"
    new = db.session.get(BackupLink, 1).folder_id
    assert new != old and google.backups()[0]["folder"] == new


def test_lost_access_stops_backups_until_linked_again(context, google, tmp_path):
    google.refuse["token"] = (400, '{"error": "invalid_grant"}')
    run = backups.tick()
    assert run.status == "failed" and "Connect it again" in run.error
    assert db.session.get(BackupLink, 1).needs_reconnect
    assert backups.tick(datetime.now(timezone.utc) + timedelta(days=3)) is None
    assert list(tmp_path.glob("*.dump")) == []
    with pytest.raises(ValueError, match="Connect it again"):
        backups.request_run(created_by_id=1)


def test_a_failed_upload_removes_nothing(context, google):
    add_run("done", colombo(1, 22) - timedelta(days=500), file_id=google.add(name="old"))
    google.refuse["upload.example"] = (403, "storageQuotaExceeded")
    assert "full" in backups.tick().error
    assert google.deleted == []


def test_a_cut_off_backup_is_marked_failed(context):
    run = add_run("running", colombo(1, 22))
    backups.fail_interrupted()
    assert run.status == "failed"


def test_old_backups_are_thinned_to_one_a_month(context, google):
    stranger = google.add(name="holiday.jpg")
    newest = colombo(31, 22)
    for days in range(500, 0, -1):
        db.session.add(
            BackupRun(trigger="nightly", status="done", created_at=newest - timedelta(days=days), file_id=google.add(name=f"b{days}"))
        )
    db.session.commit()
    link = db.session.get(BackupLink, 1)
    link.connected_at = newest - timedelta(days=500)
    db.session.commit()
    assert backups.tick(newest).status == "done"
    left = BackupRun.query.filter_by(removed_at=None).order_by(BackupRun.created_at.desc()).all()
    days = [backups.as_utc(run.created_at).astimezone(backups.COLOMBO).date() for run in left]
    # 30 nights from 2 to 31 January, then the first of January and of the eleven months before it.
    assert len(days) == 42 and all(day.day == 1 for day in days[30:])
    assert (days[-1].year, days[-1].month) == (2026, 2)
    assert stranger in google.files and len(google.deleted) == 501 - 42


# ---- pg_dump ---------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("script, works", [("print('PGDMP')", True), ("print('PGDMP'); exit(1)", False), ("", False)])
def test_only_a_complete_dump_counts(api_app, tmp_path, script, works):
    fake = tmp_path / "pg_dump.py"
    fake.write_text(script)
    path = tmp_path / "x.dump"
    api_app.config["PG_DUMP"] = f'"{sys.executable}" "{fake}"'.replace(os.sep, "/")
    api_app.config["SQLALCHEMY_DATABASE_URI"] = "postgresql+psycopg2://u:p@localhost/d"
    with api_app.app_context():
        if works:
            backups.dump_database(path)
        else:
            with pytest.raises(backups.DumpError):
                backups.dump_database(path)


def test_the_password_and_private_tables_stay_out(api_app, tmp_path, monkeypatch):
    seen = {}

    def run(command, *, stdout, env, **_):
        seen.update(command=command, password=env["PGPASSWORD"])
        stdout.write(b"PGDMP")
        return SimpleNamespace(returncode=0, stderr=b"")

    monkeypatch.setattr(backups.subprocess, "run", run)
    api_app.config["SQLALCHEMY_DATABASE_URI"] = "postgresql+psycopg2://u:hid%40den@localhost/d"
    with api_app.app_context():
        backups.dump_database(tmp_path / "x.dump")
    assert seen["password"] == "hid@den" and "hid" not in " ".join(seen["command"])
    for table in ("backup_link", "user_sessions", "login_attempts"):
        assert f"--exclude-table-data=public.{table}" in seen["command"]
