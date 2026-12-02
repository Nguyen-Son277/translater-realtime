import httpx
import pytest

from app.config import Settings
from app.gateway_settings import GatewaySnapshot
from app.translation import GatewayTranslator, TranslationError


class Store:
    def __init__(self, base_url="", model="", api_key=""):
        self.value = GatewaySnapshot(base_url, model, api_key)

    def snapshot(self):
        return self.value


@pytest.mark.parametrize("base", ["http://local-model:8001", "http://local-model:8001/v1/"])
async def test_openai_compatible_contract_and_key_stays_server_side(base):
    def respond(request):
        assert str(request.url) == "http://local-model:8001/v1/chat/completions"
        assert request.headers["authorization"] == "Bearer local-secret"
        import json
        payload = json.loads(request.content)
        assert payload["stream"] is False
        assert payload["model"] == "my-model"
        assert "Vietnamese" in payload["messages"][0]["content"]
        assert "English" in payload["messages"][0]["content"]
        assert payload["messages"][1] == {"role": "user", "content": "Xin chào"}
        return httpx.Response(200, json={"choices": [{"message": {"content": "Hello"}}]})
    settings = Settings(_env_file=None, translation_streaming=False)
    translator = GatewayTranslator(settings, Store(base, "my-model", "local-secret"),
                                 transport=httpx.MockTransport(respond))
    assert await translator.translate("Xin chào", "vi", "en") == "Hello"
    await translator.close()


@pytest.mark.parametrize(("status", "payload", "code"), [
    (401, {}, "upstream_auth"), (429, {}, "rate_limited"), (500, {}, "unavailable"),
    (200, {"choices": []}, "invalid_response"),
    (200, {"choices": [{"message": {"content": ""}}]}, "invalid_response"),
])
async def test_upstream_failures_are_safe(status, payload, code):
    translator = GatewayTranslator(Settings(_env_file=None), Store("http://model/v1", "local"),
                                 transport=httpx.MockTransport(lambda _: httpx.Response(status, json=payload)))
    with pytest.raises(TranslationError) as error:
        await translator.translate("secret text", "vi", "en")
    assert error.value.code == code and "secret" not in str(error.value)
    await translator.close()


async def test_unconfigured_model_never_fabricates_a_translation():
    translator = GatewayTranslator(Settings(_env_file=None), Store())
    with pytest.raises(TranslationError, match="not_configured"):
        await translator.translate("Xin chào", "vi", "en")
    await translator.close()


class Packets(httpx.AsyncByteStream):
    def __init__(self, data, timeout=False):
        self.data = data.encode()
        self.timeout = timeout

    async def __aiter__(self):
        for i in range(0, len(self.data), 2):
            yield self.data[i:i + 2]
        if self.timeout:
            raise httpx.ReadTimeout('simulated')


def delta(content, reason=None):
    import json
    packet = {"choices": [{"delta": {"content": content}, "finish_reason": reason}]}
    return 'data: ' + json.dumps(packet, ensure_ascii=False) + '\r\n\r\n'


@pytest.mark.parametrize(('ending', 'timeout', 'error'), [
    ('data: [DONE]\r\n\r\n', False, None), ('', False, 'invalid_response'),
    (delta('', 'length'), False, 'invalid_response'), ('', True, 'timeout'),
])
async def test_fragmented_stream_completion(ending, timeout, error):
    calls, prefixes = [], []

    def respond(request):
        calls.append(request)
        data = ': ping\r\n\r\n' + delta('Chào') + delta(' 世界\u2028好') + ending
        return httpx.Response(200, headers={'content-type': 'text/event-stream'}, stream=Packets(data, timeout))

    translator = GatewayTranslator(Settings(_env_file=None), Store('http://mock', 'm'), httpx.MockTransport(respond))
    try:
        pending = translator.translate_with_progress('hello', 'en', 'vi', prefixes.append)
        if error:
            with pytest.raises(TranslationError, match=error):
                await pending
        else:
            assert await pending == 'Chào 世界\u2028好'
        assert prefixes == ['Chào', 'Chào 世界\u2028好'] and len(calls) == 1
    finally:
        await translator.close()


@pytest.mark.parametrize(('status', 'accepted'), [(400, True), (422, True), (403, False), (429, False), (500, False)])
async def test_fallback_only_for_unsupported_stream(status, accepted):
    import json
    modes = []

    def respond(request):
        modes.append(json.loads(request.content)['stream'])
        return httpx.Response(status, json={'error': {'message': 'Streaming not supported'}})

    translator = GatewayTranslator(Settings(_env_file=None), Store('http://mock', 'm'), httpx.MockTransport(respond))
    try:
        with pytest.raises(TranslationError):
            await translator.translate('hello', 'en', 'vi')
        assert modes == ([True, False] if accepted else [True])
    finally:
        await translator.close()


@pytest.mark.parametrize('interrupt', [False, True])
async def test_job_prefixes_are_transient_until_terminal_state(system, actor, interrupt):
    import asyncio
    from unittest.mock import AsyncMock

    from sqlalchemy import select

    from app.models import Message
    from app.translation import TranslationJobs

    _, app, *_ = system
    owner = actor('alice')
    room_id = owner.post('/api/rooms', json={'mode': 'shared', 'title': 'Test'}).json()['id']
    with app.state.database.session() as db:
        msg = Message(room_id=room_id, author_id=owner.user['id'], client_message_id='stream-test',
                      source='text', speaker='A', source_language='vi', target_language='en', text='Xin chào')
        db.add(msg)
        db.commit()
        mid, version = msg.id, msg.version

    first, second = asyncio.Event(), asyncio.Event()
    hub, translator = AsyncMock(), AsyncMock()
    events = []

    async def broadcast(room, event):
        assert room == room_id
        events.append(event)
        if event['type'] == 'translation.progress':
            (first if event['seq'] == 1 else second).set()

    async def translate(text, source, target, progress):
        progress('H')
        await first.wait()
        for prefix in ('He', 'Hel', 'Hell', 'Hello'):
            progress(prefix)
        await second.wait()
        if interrupt:
            await asyncio.Event().wait()
        return 'Hello'

    hub.broadcast.side_effect = broadcast
    translator.translate_with_progress.side_effect = translate
    jobs = TranslationJobs(app.state.database, hub, translator, app.state.settings)
    await jobs.enqueue(mid, version)
    task = jobs.tasks[mid, version]
    try:
        await asyncio.wait_for(first.wait(), timeout=3)
        with app.state.database.session() as db:
            pending = db.scalar(select(Message).where(Message.id == mid))
            assert (pending.version, pending.translation, pending.status) == (version, None, 'pending')
        await asyncio.wait_for(second.wait(), timeout=3)
        if not interrupt:
            await asyncio.wait_for(task, timeout=3)
    finally:
        await jobs.close()
    fields = dict(type='translation.progress', room_id=room_id, message_id=mid, version=version)
    assert events[:-1] == [dict(fields, seq=1, translation='H'), dict(fields, seq=2, translation='Hello')]
    assert events[-1]['type'] == 'message.upsert'
    final = events[-1]['message']
    assert (final['version'], final['translation'], final['error_code']) == (
        version + 1, None if interrupt else 'Hello', 'interrupted' if interrupt else None)
