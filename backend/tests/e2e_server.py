"""Explicitly test-only app; never imported by the production entrypoint."""
import tempfile
from pathlib import Path

from app.config import Settings
from app.main import create_app
from tests.fakes import FakeRecognizer, FakeTranslator

directory = tempfile.TemporaryDirectory(prefix="transqora-e2e-")
app = create_app(
    Settings(_env_file=None, database_url=f"sqlite:///{Path(directory.name) / 'app.db'}",
             speech_enabled=False, live_translation_drafts=True, auth_rate_limit=500,
             settings_encryption_key="MDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDA=",
             bootstrap_admin_username="admin", bootstrap_admin_password="correct-password"),
    recognizer=FakeRecognizer(), translator=FakeTranslator(),
)
