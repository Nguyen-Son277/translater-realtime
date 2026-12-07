"""Exercise the language cutover with a real, populated Alembic-era SQLite DB.

Run after cargo build: .venv/bin/python -m pytest rust/server/tests/test_upgrade.py
"""
from datetime import datetime, timedelta
import hashlib
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import time
import urllib.error
import urllib.request
import json

from alembic import command
from alembic.config import Config
from argon2 import PasswordHasher
from cryptography.fernet import Fernet
from sqlalchemy import create_engine

ROOT = Path(__file__).resolve().parents[3]


def test_cutover(tmp_path, monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / 'backend'))
    db_path = tmp_path / 'old.db'
    db_url = f'sqlite:///{db_path}'
    cfg = Config(str(ROOT / 'backend/alembic.ini'))
    cfg.set_main_option('script_location', str(ROOT/'backend/migrations'))
    engine = create_engine(db_url)
    with engine.begin() as conn:
        cfg.attributes['connection'] = conn
        command.upgrade(cfg, '0007')
    engine.dispose()
    stamp = datetime.now().isoformat(' ')
    fkey = Fernet.generate_key()
    with sqlite3.connect(db_path) as db:
        db.execute('INSERT INTO users (id,username,name,password_hash,created_at,is_admin) VALUES(?,?,?,?,?,1)',
                   ('a','legacyadmin','Admin',PasswordHasher().hash('old-password'),stamp))
        db.execute('INSERT INTO sessions VALUES (?,?,?)', (hashlib.sha256(b'legacy-cookie').hexdigest(),'a',(datetime.now()+timedelta(days=2)).isoformat(' ')))
        db.execute('INSERT INTO translation_settings VALUES (1,?,?,?,7)', ('https://gateway.invalid','fixture',Fernet(fkey).encrypt(b'test-only-key').decode()))
        db.execute('INSERT INTO rooms (id,owner_id,title,mode,language_a,language_b,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)',('r','a','Existing room','shared','en','vi',stamp,stamp))
        db.execute('INSERT INTO memberships VALUES (?,?,?,?)',('m','r','a','A'))
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0)); port = sock.getsockname()[1]
    proc=subprocess.Popen([ROOT/'rust/server/target/debug/transqora-server'], cwd=tmp_path,
                          env=dict(os.environ,DATABASE_URL=db_url,SETTINGS_ENCRYPTION_KEY=fkey.decode(),
                                   SPEECH_ENABLED='false',TRANSQORA_BIND=f'127.0.0.1:{port}'))
    def request(path, data=None, method=None, cookie=True):
        headers={'Content-Type':'application/json'}
        if cookie: headers['Cookie']='songngu_session=legacy-cookie'
        req=urllib.request.Request(f'http://127.0.0.1:{port}'+path, None if data is None else json.dumps(data).encode(),headers,method=method)
        try:
            with urllib.request.urlopen(req,timeout=15) as r: return r.status,json.load(r)
        except urllib.error.HTTPError as error: return error.code,json.load(error)
    try:
        for _ in range(100):
            assert proc.poll() is None
            try:
                request('/health/live');break
            except urllib.error.URLError: time.sleep(0.05)
        assert request('/api/auth/me')[1]['id']=='a'
        assert request('/api/auth/login',{'username':'legacyadmin','password':'old-password'},cookie=False)[0]==200
        assert request('/api/rooms/r')[1]['title']=='Existing room'
        settings='/api/admin/settings/translation'
        assert request(settings)[1]=={'base_url':'https://gateway.invalid','model':'fixture','configured':True,'api_key_configured':True,'revision':7}
        assert request(settings, cookie=False)[0]==401
        assert request(settings,{'revision':6,'model':'stale'},'PATCH')[0]==409
        assert request(settings,{'revision':7,'api_key':'replacement-test-key'},'PATCH')[0]==200
        with sqlite3.connect(db_path) as db:
            assert db.execute('SELECT version_num FROM alembic_version').fetchone()==('0008',)
            encrypted=db.execute('SELECT api_key_encrypted FROM translation_settings').fetchone()[0]
            assert Fernet(fkey).decrypt(encrypted)==b'replacement-test-key'
    finally:
        proc.terminate();proc.wait(timeout=5)
