"""Benchmark configured translation on fixed synthetic text, never stored conversations."""
import argparse
import asyncio
import json
import math
import statistics
import time

from app.config import Settings
from app.db import Database
from app.gateway_settings import GatewaySettingsStore
from app.translation import GatewayTranslator, TranslationError

SAMPLES = [
    ("vi", "en", "Xin chào, bạn có thể giúp tôi tìm nhà ga gần nhất không?"),
    ("en", "vi", "The meeting starts at 9:30 tomorrow morning in room 204."),
    ("vi", "en", "Tôi muốn đặt một bàn cho hai người lúc bảy giờ tối."),
    ("en", "vi", "Please send the updated document to Linh before Friday."),
    ("vi", "en", "Hôm nay trời mưa nên chúng tôi sẽ đi bằng taxi."),
    ("en", "vi", "Thank you for waiting. Your order will be ready in five minutes."),
]
OTHER_SAMPLES = [
    ("ja", "vi", "最寄りの駅はどこですか？"),
    ("ko", "vi", "가장 가까운 역은 어디인가요?"),
    ("zh", "vi", "最近的车站在哪里？"),
    ("fr", "vi", "Où est la gare la plus proche ?"),
    ("de", "vi", "Wo ist der nächste Bahnhof?"),
    ("es", "vi", "¿Dónde está la estación más cercana?"),
    *[("vi", language, "Cảm ơn bạn đã giúp đỡ tôi.") for language in ("ja", "ko", "zh", "fr", "de", "es")],
]


async def benchmark(args):
    settings = Settings()
    database = Database(settings.database_url)
    database.migrate()
    store = GatewaySettingsStore(database, settings)
    store.initialize()
    translator = GatewayTranslator(settings, store)
    metrics = {k: [] for k in ("queue_ms", "gateway_ms", "first_text_ms", "final_ms")}
    failures = []
    slots = asyncio.Semaphore(settings.translation_concurrency)

    async def measure(iteration, sample, queued):
        source, target, text = sample
        async with slots:
            started = time.perf_counter()
            first = None

            def progress(prefix):
                nonlocal first
                if first is None and prefix.strip():
                    first = time.perf_counter()

            try:
                await translator.translate_with_progress(text, source, target, progress)
            except TranslationError as exc:
                failures.append(exc.code)
                print(json.dumps({"source": source, "target": target, "error": exc.code}), flush=True)
                return
            end = time.perf_counter()
        row = {"queue_ms": started - queued, "gateway_ms": end - started,
               "first_text_ms": (first or end) - queued, "final_ms": end - queued}
        for k, seconds in row.items():
            metrics[k].append(seconds * 1000)
        print(json.dumps({"iteration": iteration, "source": source, "target": target,
                          **{k: round(v * 1000, 1) for k, v in row.items()}}), flush=True)

    try:
        started = time.perf_counter()
        await translator.translate("Xin chào.", "vi", "en")
        warmup_ms = round((time.perf_counter() - started) * 1000, 1)
        print(json.dumps({"warmup_ms": warmup_ms, "backend": "openai",
                          "model": store.snapshot().model}), flush=True)
        samples = SAMPLES + (OTHER_SAMPLES if args.all_languages else [])
        for iteration in range(args.repeat):
            for offset in range(0, len(samples), args.clients):
                queued = time.perf_counter()
                await asyncio.gather(*(measure(iteration + 1, sample, queued)
                                       for sample in samples[offset:offset + args.clients]))
        summary = {"successes": len(metrics["final_ms"]), "failures": failures, "clients": args.clients}
        for key, values in metrics.items():
            ordered = sorted(values)
            summary[key] = {"median": round(statistics.median(ordered), 1) if ordered else None,
                            "p95": round(ordered[math.ceil(.95 * len(ordered)) - 1], 1) if ordered else None}
        print(json.dumps({"summary": summary}), flush=True)
        return bool(failures)
    finally:
        await translator.close()
        database.engine.dispose()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repeat", type=int, default=3)
    parser.add_argument("--clients", type=int, choices=(1, 2), default=1)
    parser.add_argument("--all-languages", action="store_true")
    args = parser.parse_args()
    if args.repeat < 1:
        parser.error("repeat must be positive")
    try:
        raise SystemExit(int(asyncio.run(benchmark(args))))
    except TranslationError as exc:
        parser.exit(1, f"Warm-up failed: {exc.code}\n")


if __name__ == "__main__":
    main()
