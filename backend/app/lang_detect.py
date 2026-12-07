"""Lightweight, pair-constrained language identification for shared-room ASR.

Nemotron 3.5 ASR emits `<xx-XX>` language tags near the end of an utterance and
occasionally omits them on partials, short phrases, or mid-sentence cuts. This
module uses Unicode script evidence and compact Latin lexical/diacritic cues to
discriminate strictly within a room's allowed language pair without external
dependencies or latency.
"""

from __future__ import annotations

import re
import unicodedata

# Characters unique to Vietnamese among the 8 app languages
# (vi, en, ja, ko, zh, fr, de, es).
VI_UNIQUE_CHARS = frozenset(
    "ăâđêôơưĂÂĐÊÔƠƯ"
    "ằắẳẵặầấẩẫậềếểễệồốổỗộờớởỡợừứửữựỳỷỹỵ"
    "ẰẮẲẴẶẦẤẨẪẬỀẾỂỄỆỒỐỔỖỘỜỚỞỠỢỪỨỬỮỰỲỶỸỴ"
    "ảãạẻẽẹỉĩịỏõọủũụ"
    "ẢÃẠẺẼẸỈĨỊỎÕỌỦŨỤ"
)
# Accented vowels used in Vietnamese (also shared with French/Spanish, never English/German/CJK).
VI_GENERAL_ACCENTS = frozenset("àáèéìíòóùúýÀÁÈÉÌÍÒÓÙÚÝ")
DE_UNIQUE_CHARS = frozenset("ßäöüÄÖÜ")
FR_UNIQUE_CHARS = frozenset("çœæÇŒÆêëîïûùÊËÎÏÛÙàèÀÈ")
ES_UNIQUE_CHARS = frozenset("ñÑ¿¡")

WORD_RE = re.compile(r"[^\W\d_]+", re.UNICODE)
EN_CONTRACTION_RE = re.compile(
    r"\b(?:i'm|don't|can't|won't|it's|that's|we're|you're|isn't|aren't|haven't|didn't|wouldn't|couldn't)\b"
)

# High-frequency ASCII-folded function words / conversational tokens per Latin language.
# Intentionally excludes international tokens ("ok", "no", "hi", "hotel", "taxi").
STOPWORDS: dict[str, frozenset[str]] = {
    "en": frozenset({
        "the", "and", "that", "this", "with", "for", "you", "your", "are", "was",
        "were", "have", "has", "had", "not", "but", "from", "they", "their", "what",
        "when", "where", "which", "who", "how", "why", "will", "would", "could",
        "should", "can", "hello", "thanks", "thank", "please", "sorry", "yes",
        "good", "morning", "evening", "today", "tomorrow", "want", "need", "like",
        "know", "think", "here", "there", "about", "just", "very", "much", "more",
        "some", "time", "going", "come", "help", "my", "we", "our", "it",
        "is", "am", "do", "does", "did", "goodbye", "excuse", "welcome",
    }),
    "vi": frozenset({
        "xin", "chao", "cam", "on", "khong", "vang", "duoc", "toi", "ban", "anh",
        "chi", "em", "chung", "minh", "cua", "nhung", "nhu", "the", "nao", "sao",
        "roi", "chua", "dang", "se", "da", "nay", "kia", "day", "dau", "gi",
        "nguoi", "nhieu", "rat", "lam", "nhe", "nha", "voi", "cho", "den", "tu",
        "trong", "ngoai", "sau", "truoc", "biet", "muon", "can", "giup",
        "hoi", "noi", "nghe", "hieu", "alo", "vui", "long", "bao",
        "tien", "gio", "hom", "ngay", "mai", "qua", "lai", "xong", "nua",
    }),
    "fr": frozenset({
        "bonjour", "bonsoir", "merci", "oui", "non", "salut", "excusez", "pardon",
        "vous", "nous", "ils", "elles", "avec", "pour", "dans", "sur", "sous",
        "mais", "donc", "alors", "aussi", "tres", "bien", "tout", "tous", "plus",
        "pas", "que", "qui", "quoi", "quand", "comment", "pourquoi", "suis",
        "etes", "sommes", "sont", "avez", "avons", "veux", "voudrais", "peux",
        "pouvez", "chez", "ici", "demain", "plait", "les",
        "des", "une", "est", "je", "tu", "elle",
    }),
    "de": frozenset({
        "hallo", "danke", "bitte", "guten", "morgen", "abend", "tag", "ja", "nein",
        "ich", "du", "wir", "ihr", "sie", "und", "oder", "aber", "nicht", "kein",
        "keine", "mit", "fur", "von", "aus", "bei", "nach", "vor", "uber", "unter",
        "das", "der", "die", "den", "dem", "ein", "eine", "einen", "ist", "sind",
        "war", "haben", "habe", "kann", "konnen", "mochte", "wollen", "wie", "was",
        "wer", "wo", "wann", "warum", "hier", "dort", "heute", "sehr",
        "gut", "auch", "noch", "schon", "jetzt", "entschuldigung",
    }),
    "es": frozenset({
        "hola", "gracias", "por", "favor", "buenos", "dias", "tardes", "noches",
        "si", "pero", "porque", "como", "cuando", "donde", "quien", "que", "cual",
        "para", "con", "sin", "sobre", "entre", "desde", "hasta", "los", "las",
        "unos", "unas", "una", "del", "este", "esta", "esto", "ese", "esa",
        "yo", "tu", "nosotros", "ustedes", "ellos", "ellas", "soy", "eres", "somos",
        "estoy", "estan", "tengo", "tienes", "tiene", "quiero", "puedo",
        "puede", "muy", "mucho", "bien", "aqui", "alli", "hoy", "manana", "ahora",
        "disculpe", "perdon", "adios", "claro", "todo", "tambien",
    }),
}

LATIN_LANGUAGES = frozenset({"vi", "en", "fr", "de", "es"})


def _fold_ascii(word: str) -> str:
    decomposed = unicodedata.normalize("NFD", word.replace("đ", "d").replace("Đ", "d"))
    return "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn").casefold()


def _script_counts(text: str) -> dict[str, int]:
    kana = hangul = han = vi_unique = vi_general = de_unique = fr_unique = es_unique = latin = 0
    for ch in text:
        code = ord(ch)
        if 0x3040 <= code <= 0x30FF or 0xFF66 <= code <= 0xFF9F:
            kana += 1
        elif 0xAC00 <= code <= 0xD7AF or 0x1100 <= code <= 0x11FF or 0x3130 <= code <= 0x318F:
            hangul += 1
        elif 0x4E00 <= code <= 0x9FFF or 0x3400 <= code <= 0x4DBF:
            han += 1
        elif ch.isalpha():
            latin += 1
            if ch in VI_UNIQUE_CHARS:
                vi_unique += 1
            if ch in VI_GENERAL_ACCENTS:
                vi_general += 1
            if ch in DE_UNIQUE_CHARS:
                de_unique += 1
            if ch in FR_UNIQUE_CHARS:
                fr_unique += 1
            if ch in ES_UNIQUE_CHARS:
                es_unique += 1
    return {
        "kana": kana,
        "hangul": hangul,
        "han": han,
        "vi_unique": vi_unique,
        "vi_general": vi_general,
        "de_unique": de_unique,
        "fr_unique": fr_unique,
        "es_unique": es_unique,
        "latin": latin,
    }


def detect_allowed_language(text: str, allowed: tuple[str, ...]) -> tuple[str, bool]:
    """Identify which language in `allowed` matches `text`.

    Returns `(language, strong_script)` where `strong_script=True` indicates
    unambiguous script/diacritic evidence that should override missing or
    contradictory ASR language tags. Returns `("", False)` when uncertain.
    """
    if not text or len(allowed) < 2:
        return "", False

    allowed_set = set(allowed)
    counts = _script_counts(text)
    kana = counts["kana"]
    hangul = counts["hangul"]
    han = counts["han"]
    latin = counts["latin"]
    non_latin = kana + hangul + han

    # 1. Strong non-Latin script signals.
    if "ja" in allowed_set and kana >= 1 and (kana + han) >= latin:
        return "ja", True
    if "ko" in allowed_set and hangul >= 1 and hangul >= latin:
        return "ko", True
    if han >= 1 and kana == 0:
        if "zh" in allowed_set and "ja" not in allowed_set and han * 2 >= max(1, latin):
            return "zh", True
        if "ja" in allowed_set and "zh" not in allowed_set and han * 2 >= max(1, latin):
            return "ja", True

    # 2. Strong Vietnamese diacritic signal.
    if "vi" in allowed_set and latin >= non_latin:
        if counts["vi_unique"] >= 1:
            return "vi", True
        # General acute/grave accents are exclusive to Vietnamese when paired with
        # non-Romance languages (en, de, zh, ja, ko), as long as no out-of-room
        # Romance stopword dominates.
        if counts["vi_general"] >= 1 and not (allowed_set & {"fr", "es"}):
            folded = [_fold_ascii(w) for w in WORD_RE.findall(text)]
            romance_hits = max(
                sum(1 for w in folded if w in STOPWORDS["fr"]),
                sum(1 for w in folded if w in STOPWORDS["es"]),
            )
            vi_hits = sum(1 for w in folded if w in STOPWORDS["vi"])
            if vi_hits >= romance_hits:
                return "vi", True

    # 3. Latin-vs-non-Latin pair where text is purely Latin (e.g. vi<->zh or en<->ja).
    latin_allowed = [lang for lang in allowed if lang in LATIN_LANGUAGES]
    if len(latin_allowed) == 1 and non_latin == 0 and latin >= 2:
        target = latin_allowed[0]
        folded = [_fold_ascii(w) for w in WORD_RE.findall(text)]
        if folded:
            target_hits = sum(1 for w in folded if w in STOPWORDS.get(target, ()))
            other_hits = max(
                (sum(1 for w in folded if w in STOPWORDS[other])
                 for other in LATIN_LANGUAGES if other != target),
                default=0,
            )
            if other_hits >= 2 and target_hits == 0:
                return "", False
        return target, False

    # 4. Pair of two Latin languages (e.g. vi<->en, en<->fr, en<->de, en<->es).
    if len(latin_allowed) >= 2 and non_latin == 0 and latin >= 2:
        folded = [_fold_ascii(w) for w in WORD_RE.findall(text)]
        if not folded:
            return "", False

        scores: dict[str, float] = {lang: 0.0 for lang in latin_allowed}
        if "de" in scores and counts["de_unique"] >= 1:
            scores["de"] += 2.5 * counts["de_unique"]
        if "es" in scores and counts["es_unique"] >= 1:
            scores["es"] += 2.5 * counts["es_unique"]
        if "fr" in scores and counts["fr_unique"] >= 1:
            scores["fr"] += 2.0 * counts["fr_unique"]

        all_hits = {
            lang: sum(1 for w in folded if w in STOPWORDS[lang])
            for lang in LATIN_LANGUAGES
        }
        for lang in latin_allowed:
            scores[lang] += float(all_hits[lang])
            if lang == "en" and EN_CONTRACTION_RE.search(text.casefold()):
                scores["en"] += 2.0

        out_of_room_best = max(
            (hits for lang, hits in all_hits.items() if lang not in allowed_set),
            default=0,
        )
        ranked = sorted(scores.items(), key=lambda item: item[1], reverse=True)
        best_lang, best_score = ranked[0]
        second_score = ranked[1][1] if len(ranked) > 1 else 0.0

        if out_of_room_best > best_score and out_of_room_best >= 1:
            return "", False

        if best_score >= 2.0 and best_score >= second_score * 1.5 and best_score - second_score >= 1.0:
            return best_lang, False
        if (
            len(folded) <= 3
            and best_score >= 1.0
            and second_score == 0.0
            and out_of_room_best == 0
            and ("vi" in allowed_set and best_lang != "vi")
        ):
            return best_lang, False

    return "", False
