"""Hiển thị cấu hình trước khi áp dụng hồ sơ độ trễ thấp cho một DB đã khởi tạo."""
import argparse
import json

from app.config import Settings
from app.db import Database
from app.schemas import SpeechSettingsPatch
from app.speech_settings import SpeechSettingsStore


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--revision', type=int, help='Revision vừa đọc; không truyền để chỉ xem.')
    args = parser.parse_args()
    settings = Settings()
    db = Database(settings.database_url)
    try:
        store = SpeechSettingsStore(db, settings)
        before = store.snapshot()
        print(json.dumps({'before': before.public()}), flush=True)
        if args.revision is None:
            return
        patch = SpeechSettingsPatch(revision=args.revision, silence_ms=900,
                                    max_segment_ms=6000, preview_ms=1800)
        saved = store.patch(patch)
        print(json.dumps({'saved': saved.public(), 'current': store.snapshot().public()}))
    finally:
        db.engine.dispose()


if __name__ == '__main__':
    main()
