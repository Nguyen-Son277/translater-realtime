"""Transient state for one spoken turn; drafts never enter message history."""
import asyncio
import logging
import time

logger = logging.getLogger(__name__)


class LiveTurn:
    def __init__(self, turn_id, room, user_id, hub, drafts):
        self.id, self.room, self.user_id = turn_id, room, user_id
        self.hub, self.drafts = hub, drafts
        self.parts = []
        self.sides = set()
        self.text, self.translation, self.speaker = "", "", None
        self.version = 0
        self.request = None
        self.task = None
        self.closed = False

    async def publish(self, phase):
        self.version += 1
        await self.hub.broadcast(self.room.id, {
            "type": "transcript.partial", "segment_id": self.id, "turn_id": self.id,
            "version": self.version, "phase": phase, "text": self.text,
            "translation": self.translation, "speaker": self.speaker, "user_id": self.user_id,
        })

    async def update(self, text, side, *, commit, final):
        sides = self.sides | ({side} if text else set())
        speaker = next(iter(sides)) if len(sides) == 1 else None
        direction_changed = speaker != self.speaker
        self.speaker = speaker
        lang = self.room.language_a if speaker == 'A' else self.room.language_b if speaker == 'B' else None
        separator = '' if lang in {'zh', 'ja'} else ' '
        source = separator.join([*self.parts, text] if text else self.parts)
        changed = self.text != source
        if changed or direction_changed:
            self.translation = ""
            self.request = None
        self.text = source
        if commit and text:
            self.parts.append(text)
            self.sides.add(side)
        if final:
            self.cancel()
        if self.text:
            await self.publish('finalizing' if final else 'listening')
        if (not self.closed and self.drafts and self.speaker and (changed or direction_changed)
                and 0 < len(source) <= 4000):
            target = self.room.language_b if speaker == 'A' else self.room.language_a
            self.request = (source, lang, target, speaker)
            if not self.task or self.task.done():
                self.task = asyncio.create_task(self.run_drafts())

    async def run_drafts(self):
        while self.request and not self.closed:
            request, self.request = self.request, None
            text, source, target, speaker = request
            started = time.monotonic()
            try:
                result = await self.drafts(self.room.id, text, source, target)
                if result and not self.closed and self.speaker == speaker and self.text == text:
                    self.translation = result
                    await self.publish('listening')
            except Exception:
                logger.info('Draft unavailable for turn_id=%s', self.id)
            await asyncio.sleep(max(0, 1.0 - (time.monotonic() - started)))

    def cancel(self):
        self.closed = True
        self.request = None
        if self.task and not self.task.done():
            self.task.cancel()

    async def close(self, clear):
        self.cancel()
        if self.task:
            await asyncio.gather(self.task, return_exceptions=True)
        if clear:
            self.text = self.translation = ''
            await self.publish('closed')
