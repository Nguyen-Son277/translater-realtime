"""Launch the real Rust service against disposable SQLite and two local fixtures."""
import json
import os
import signal
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]


class Gateway(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        text = body['messages'][-1]['content']
        target = 'vi' if 'to Vietnamese' in body['messages'][0]['content'] else 'en'
        answer = {'Xin chào': 'Hello', 'Hello': 'Xin chào', 'How are you?': 'Bạn khỏe không?'}.get(text, f'[{target}] {text}')
        payload = json.dumps({'choices': [{'message': {'content': answer}}]}).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


def main():
    with ThreadingHTTPServer(('127.0.0.1', 0), Gateway) as gateway, tempfile.TemporaryDirectory() as work:
        threading.Thread(target=gateway.serve_forever, daemon=True).start()
        environment = dict(os.environ, DATABASE_URL=f'sqlite:///{work}/test.db', ADMIN_USERNAME='admin',
                           ADMIN_PASSWORD='correct-password', SETTINGS_ENCRYPTION_KEY='MDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDA=',
                           TRANSLATION_BASE_URL=f'http://127.0.0.1:{gateway.server_port}', TRANSLATION_API_KEY='',
                           TRANSLATION_MODEL='fixture', TRANSLATION_STREAMING='false', LIVE_TRANSLATION_DRAFTS='true',
                           TRANSQORA_BIND='127.0.0.1:8019', TRANSQORA_PYTHON=sys.executable,
                           TRANSQORA_PYTHONPATH=str(HERE/'fake-asr'), SPEECH_ENABLED='true', AUTH_RATE_LIMIT='2000')
        binary = ROOT/'rust/server/target/debug/transqora-server'
        proc = subprocess.Popen([binary], env=environment, cwd=work)
        signal.signal(signal.SIGTERM, lambda *_: proc.terminate())
        try:
            return proc.wait()
        finally:
            proc.terminate()
            proc.wait()


if __name__ == '__main__':
    sys.exit(main())
