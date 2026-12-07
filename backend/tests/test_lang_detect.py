import pytest

from app.lang_detect import detect_allowed_language


@pytest.mark.parametrize(("text", "allowed", "expected_lang", "expected_strong"), [
    # Vietnamese <-> Chinese (the most frequent shared-room failure mode)
    ("你好", ("vi", "zh"), "zh", True),
    ("你好，请问这个多少钱？", ("vi", "zh"), "zh", True),
    ("100块", ("vi", "zh"), "zh", True),
    ("Xin chào bạn", ("vi", "zh"), "vi", True),
    ("Tôi muốn đặt bàn tối nay", ("vi", "zh"), "vi", True),
    ("Cảm ơn", ("vi", "zh"), "vi", True),
    ("Xin chao anh", ("vi", "zh"), "vi", False),
    # Vietnamese <-> English
    ("Xin chào", ("vi", "en"), "vi", True),
    ("Hôm nay trời rất đẹp", ("vi", "en"), "vi", True),
    ("Hello.", ("vi", "en"), "en", False),
    ("Hello, how are you today?", ("vi", "en"), "en", False),
    ("I'm going to the station", ("vi", "en"), "en", False),
    # Japanese & Korean
    ("こんにちは、元気ですか", ("vi", "ja"), "ja", True),
    ("コーヒーをください", ("en", "ja"), "ja", True),
    ("안녕하세요 반갑습니다", ("vi", "ko"), "ko", True),
    ("Xin chào", ("vi", "ja"), "vi", True),
    # European Latin pairs
    ("Bonjour, comment allez-vous aujourd'hui?", ("en", "fr"), "fr", False),
    ("Guten Morgen, wie geht es Ihnen?", ("en", "de"), "de", False),
    ("Hola, muchas gracias por su ayuda", ("en", "es"), "es", False),
    ("Please help me find the train station", ("en", "fr"), "en", False),
    # Ambiguous or out-of-room text must NOT guess
    ("12345", ("vi", "zh"), "", False),
    ("OK", ("vi", "en"), "", False),
    ("...", ("vi", "zh"), "", False),
    ("Bonjour merci beaucoup", ("vi", "en"), "", False),
    ("Bonjour merci beaucoup", ("vi", "zh"), "", False),
    # Pure Kanji in zh<->ja stays ambiguous so ASR tag decides
    ("日本東京", ("zh", "ja"), "", False),
    ("東京に行きます", ("zh", "ja"), "ja", True),
])
def test_detect_allowed_language(text, allowed, expected_lang, expected_strong):
    lang, strong = detect_allowed_language(text, allowed)
    assert (lang, strong) == (expected_lang, expected_strong)
