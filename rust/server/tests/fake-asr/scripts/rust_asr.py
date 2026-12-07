"""Deterministic stdio fixture; selected only by the browser test launcher."""
import json
import sys

print(json.dumps({"ready": True}), flush=True)
for line in sys.stdin:
    json.loads(line)
    print(json.dumps({"text": "Xin chào", "language": "vi", "confidence": 0.99}), flush=True)
