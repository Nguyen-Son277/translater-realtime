"""Check every supported historical revision against the owning Alembic migrations."""
from pathlib import Path
import sqlite3

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine

ROOT = Path(__file__).resolve().parents[3]
SRC = ROOT / 'rust/server/src'


def schema(db):
    return dict(db.execute("SELECT name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'"))


@pytest.mark.parametrize('revision', range(1,9))
def test_upgrade_scripts(revision, tmp_path, monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT/'backend'))
    old = tmp_path / 'old.db'
    engine = create_engine(f'sqlite:///{old}')
    cfg = Config(str(ROOT/'backend/alembic.ini'))
    cfg.set_main_option('script_location', str(ROOT/'backend/migrations'))
    with engine.begin() as conn:
        cfg.attributes['connection'] = conn
        command.upgrade(cfg, f'{revision:04d}')
    engine.dispose()
    with sqlite3.connect(old) as migrated, sqlite3.connect(':memory:') as fresh:
        for step in range(revision+1, 9):
            migrated.executescript((SRC / 'migrations' / f'{step:04d}.sql').read_text())
        fresh.executescript((SRC/'schema.sql').read_text())
        assert migrated.execute('SELECT version_num FROM alembic_version').fetchall()==[('0008',)]
        assert schema(migrated)==schema(fresh)
