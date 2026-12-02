"""Pure text helpers shared by the automation modules (same rules as the C# helper)."""
import unicodedata

REPORTED_VALUE_LIMIT = 300


def clean(value, limit):
    if not value:
        return ""
    text = str(value).replace("\r", " ").replace("\n", " ").replace('"', "'").strip()
    return text[:limit] + "…" if len(text) > limit else text


def normalize_name(value):
    if not value:
        return ""
    decomposed = unicodedata.normalize("NFD", str(value).replace("&", ""))
    stripped = "".join(char for char in decomposed if unicodedata.category(char) != "Mn")
    return unicodedata.normalize("NFC", stripped).lower().strip().rstrip(":").rstrip()


def name_tier(query, *names):
    """1 = some name equals the normalized query, 2 = contains it, 0 = no match."""
    best = 0
    for raw in names:
        name = normalize_name(raw)
        if not name:
            continue
        if name == query:
            return 1
        if query in name:
            best = 2
    return best


def quote(value, limit):
    compact = " ".join(part for part in str(value or "").replace("￼", " ").split(" ") if part)
    return '"' + clean(compact, limit) + '"'


def normalize_fill_value(value):
    return value.replace("\r\n", "\n").replace("\r", "\n").rstrip("\n")


def fill_matches(found, expected):
    return found is not None and normalize_fill_value(found) == normalize_fill_value(expected)


def truncate(value):
    text = normalize_fill_value(value).replace("\n", "\\n")
    return text[:REPORTED_VALUE_LIMIT] + "…" if len(text) > REPORTED_VALUE_LIMIT else text
