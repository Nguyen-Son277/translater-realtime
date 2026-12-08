"""Exercise Rust HTTP/WS with a private DB and a local deterministic gateway.

From the repo root, after cargo build --manifest-path rust/server/Cargo.toml:
    .venv/bin/python rust/server/tests/realtime_smoke.py
    .venv/bin/python rust/server/tests/realtime_smoke.py --real-model

The optional second run needs cached Nemotron weights, espeak-ng and ffmpeg.
"""

import argparse
import base64
import json
import os
import secrets
import socket
import subprocess
import tempfile
import threading
import time
from http.cookiejar import CookieJar
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener, urlopen

from websockets.sync.client import connect

ROOT = Path(__file__).resolve().parents[3]


class Gateway(BaseHTTPRequestHandler):
    def do_POST(self):
        assert self.path == "/v1/chat/completions"
        payload = json.loads(self.rfile.read(int(self.headers["content-length"])))
        source = payload["messages"][1]["content"]
        chunk = {
            "choices": [
                {"delta": {"content": "Đã dịch: " + source}, "finish_reason": "stop"}
            ]
        }
        self.send_response(200)
        self.send_header("content-type", "text/event-stream")
        self.end_headers()
        self.wfile.write(
            f"data: {json.dumps(chunk)}\r\n\r\ndata: [DONE]\r\n\r\n".encode()
        )

    def log_message(self, *_):
        pass


def run(tmp, binary, real_model):
    gateway = ThreadingHTTPServer(("127.0.0.1", 0), Gateway)
    thread = threading.Thread(target=gateway.serve_forever, daemon=True)
    thread.start()
    with socket.socket() as available:
        available.bind(("127.0.0.1", 0))
        port = available.getsockname()[1]
    host = f"127.0.0.1:{port}"
    env = dict(
        os.environ,
        TRANSQORA_BIND=host,
        DATABASE_URL=f"sqlite:///{tmp}/test.db",
        SETTINGS_ENCRYPTION_KEY=base64.urlsafe_b64encode(
            secrets.token_bytes(32)
        ).decode(),
        TRANSLATION_BASE_URL=f"http://127.0.0.1:{gateway.server_port}",
        TRANSLATION_MODEL="local-test",
        TRANSLATION_API_KEY="",
        COOKIE_SECURE="false",
        SPEECH_ENABLED=str(real_model).lower(),
        SPEECH_DOWNLOAD_ROOT=str(ROOT / "models"),
        TRANSQORA_PYTHON=str(ROOT / ".venv/bin/python"),
        TRANSQORA_PYTHONPATH=str(ROOT / "backend"),
        HF_HUB_OFFLINE="1",
        BOOTSTRAP_ADMIN_USERNAME="smoke-admin",
        BOOTSTRAP_ADMIN_PASSWORD="temporary-smoke-password",
        ADMIN_USERNAME="",
        ADMIN_PASSWORD="",
    )
    proc = subprocess.Popen([binary], cwd=tmp, env=env)
    jar = CookieJar()
    http = build_opener(HTTPCookieProcessor(jar))

    def api(path, body=None):
        data = None if body is None else json.dumps(body).encode()
        req = Request(
            "http://" + host + path,
            data=data,
            headers={"content-type": "application/json"},
        )
        with http.open(req, timeout=5) as response:
            return json.load(response)

    try:
        end = time.monotonic() + 120
        while time.monotonic() < end:
            assert proc.poll() is None, "server exited during startup"
            try:
                if api("/health/ready")["status"] == "ready":
                    break
            except OSError:
                pass
            time.sleep(0.15)
        else:
            raise TimeoutError("server never ready")
        api(
            "/api/auth/register",
            {
                "name": "Socket Test",
                "username": "sockettest",
                "email": "socket@example.com",
                "password": "test-password",
                "password_confirmation": "test-password",
            },
        )
        room = api(
            "/api/rooms", {"mode": "remote", "language_a": "en", "language_b": "vi"}
        )["id"]
        cookie = "; ".join(f"{c.name}={c.value}" for c in jar)
        with connect(
            f"ws://{host}/ws/rooms/{room}",
            additional_headers={"Cookie": cookie},
            origin="http://" + host,
        ) as ws:

            def next_event(predicate, timeout=30):
                deadline = time.monotonic() + timeout
                while time.monotonic() < deadline:
                    event = json.loads(ws.recv(timeout=deadline - time.monotonic()))
                    if event["type"] == "ping":
                        ws.send(json.dumps({"type": "pong"}))
                    elif predicate(event):
                        return event
                    elif event["type"] == "error":
                        raise AssertionError(event)
                raise TimeoutError("missing event")

            assert next_event(lambda e: e["type"] == "room.snapshot")["presence"][0][
                "online"
            ]
            v = {
                "type": "text.submit",
                "client_message_id": "unique-text-001",
                "text": "A test",
            }
            ws.send(json.dumps(v))
            translated = next_event(
                lambda e: (
                    e["type"] == "message.upsert"
                    and e["message"]["status"] == "translated"
                )
            )["message"]
            assert (
                translated["speaker"] == "A"
                and translated["translation"] == "Đã dịch: A test"
            )
            assert api(f"/api/rooms/{room}/messages", v)["id"] == translated["id"]
            cid = "test-microphone"
            ws.send(json.dumps({"type": "audio.start", "capture_id": cid}))
            if real_model:
                assert next_event(lambda e: e["type"] == "audio.state")["recording"]
                wav = subprocess.check_output(
                    [
                        "espeak-ng",
                        "-v",
                        "en-us",
                        "-s",
                        "145",
                        "--stdout",
                        "Good morning. Welcome to the meeting.",
                    ]
                )
                pcm = subprocess.check_output(
                    [
                        "ffmpeg",
                        "-hide_banner",
                        "-loglevel",
                        "error",
                        "-i",
                        "pipe:0",
                        "-ar",
                        "16000",
                        "-ac",
                        "1",
                        "-f",
                        "s16le",
                        "pipe:1",
                    ],
                    input=wav,
                )
                for i in range(0, len(pcm), 3200):
                    ws.send(pcm[i : i + 3200])
                    time.sleep(0.08)
                ws.send(json.dumps({"type": "audio.stop", "capture_id": cid}))
                voice = next_event(
                    lambda e: (
                        e["type"] == "message.upsert"
                        and e["message"]["source"] == "voice"
                        and e["message"]["status"] == "translated"
                    ),
                    90,
                )["message"]
                assert (
                    voice["text"].strip()
                    and voice["translation"] == "Đã dịch: " + voice["text"]
                )
                print("Real ASR transcript:", voice["text"])
            else:
                assert (
                    next_event(lambda e: e["type"] == "error")["code"]
                    == "speech_unavailable"
                )
            history = api(f"/api/rooms/{room}/messages")["messages"]
            assert len(history) == (2 if real_model else 1)

        # Verify mobile Bearer auth flow (no cookies, no Origin header).
        def bearer_api(path, body=None, token=None, auth_mode=None):
            data = None if body is None else json.dumps(body).encode()
            headers = {"content-type": "application/json"}
            if token:
                headers["authorization"] = f"Bearer {token}"
            if auth_mode:
                headers["x-auth-mode"] = auth_mode
            req = Request("http://" + host + path, data=data, headers=headers)
            with urlopen(req, timeout=5) as response:
                raw = response.read()
                return response.status, response.headers, (json.loads(raw) if raw else None)

        status, hdrs, owner_reg = bearer_api(
            "/api/auth/register",
            {
                "name": "Mobile Owner",
                "username": "mobileowner",
                "email": "mobileowner@example.com",
                "password": "mobile-password",
                "password_confirmation": "mobile-password",
            },
            auth_mode="bearer",
        )
        assert status == 201 and "set-cookie" not in hdrs
        owner_token = owner_reg["session_token"]
        assert owner_token and owner_reg["session_expires_at"]

        _, _, m_room = bearer_api(
            "/api/rooms",
            {"mode": "remote", "language_a": "vi", "language_b": "en"},
            token=owner_token,
        )
        m_rid = m_room["id"]
        _, _, inv = bearer_api(f"/api/rooms/{m_rid}/invite", {}, token=owner_token)
        status, hdrs, guest_join = bearer_api(
            "/api/rooms/join",
            {"token": inv["token"]},
            auth_mode="bearer",
        )
        assert status == 200 and "set-cookie" not in hdrs
        guest_token = guest_join["session_token"]
        assert guest_join["side"] == "B" and guest_token

        def next_ws_event(ws_conn, predicate, timeout=30):
            deadline = time.monotonic() + timeout
            while time.monotonic() < deadline:
                event = json.loads(ws_conn.recv(timeout=deadline - time.monotonic()))
                if event["type"] == "ping":
                    ws_conn.send(json.dumps({"type": "pong"}))
                elif predicate(event):
                    return event
                elif event["type"] == "error":
                    raise AssertionError(event)
            raise TimeoutError("missing ws event")

        with (
            connect(
                f"ws://{host}/ws/rooms/{m_rid}",
                additional_headers={"Authorization": f"Bearer {owner_token}"},
            ) as owner_ws,
            connect(
                f"ws://{host}/ws/rooms/{m_rid}",
                additional_headers={"Authorization": f"Bearer {guest_token}"},
            ) as guest_ws,
        ):
            assert next_ws_event(owner_ws, lambda e: e["type"] == "room.snapshot")[
                "room"
            ]["side"] == "A"
            assert next_ws_event(guest_ws, lambda e: e["type"] == "room.snapshot")[
                "room"
            ]["side"] == "B"
            guest_ws.send(
                json.dumps(
                    {
                        "type": "text.submit",
                        "client_message_id": "mobile-guest-msg-001",
                        "text": "Hello from mobile",
                    }
                )
            )
            owner_msg = next_ws_event(
                owner_ws,
                lambda e: (
                    e["type"] == "message.upsert"
                    and e["message"]["status"] == "translated"
                ),
            )["message"]
            assert (
                owner_msg["speaker"] == "B"
                and owner_msg["translation"] == "Đã dịch: Hello from mobile"
            )

        status, hdrs, _ = bearer_api(
            "/api/auth/logout", {}, token=owner_token, auth_mode="bearer"
        )
        assert status == 204 and "set-cookie" not in hdrs
        try:
            bearer_api("/api/auth/me", token=owner_token)
            raise AssertionError("revoked bearer token should be rejected")
        except HTTPError as exc:
            assert exc.code == 401
        print("Rust realtime smoke passed")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=8)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
        gateway.shutdown()
        gateway.server_close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--binary",
        type=Path,
        default=ROOT / "rust/server/target/debug/transqora-server",
    )
    parser.add_argument("--real-model", action="store_true")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="transqora-rust-smoke-") as tmp:
        run(tmp, args.binary.resolve(), args.real_model)
