"""Key names and text to X keysyms, with the same accepted names as InputController.cs."""

CONTROL = 0xFFE3   # Control_L
SHIFT = 0xFFE1     # Shift_L
ALT = 0xFFE9       # Alt_L
SUPER = 0xFFEB     # Super_L
RETURN = 0xFF0D
TAB = 0xFF09
DELETE = 0xFFFF
END = 0xFF57

NAMED_KEYS = {
    "ctrl": CONTROL, "control": CONTROL, "control_l": CONTROL,
    "shift": SHIFT, "shift_l": SHIFT,
    "alt": ALT, "alt_l": ALT,
    "win": SUPER, "windows": SUPER, "meta": SUPER,
    "return": RETURN, "enter": RETURN, "tab": TAB,
    "escape": 0xFF1B, "esc": 0xFF1B, "space": 0x20,
    "backspace": 0xFF08, "delete": DELETE, "insert": 0xFF63,
    "left": 0xFF51, "up": 0xFF52, "right": 0xFF53, "down": 0xFF54,
    "home": 0xFF50, "end": END, "pageup": 0xFF55, "pagedown": 0xFF56,
    "period": 0x2E, "comma": 0x2C, "slash": 0x2F,
    "minus": 0x2D, "equal": 0x3D,
}

MAX_CHORD_KEYS = 8


def char_keysym(char):
    """Keysym that produces this character: Latin-1 keysyms equal the code point,
    everything else uses the Unicode keysym range (0x01000000 + code point)."""
    code = ord(char)
    if 0x20 <= code <= 0x7E or 0xA0 <= code <= 0xFF:
        return code
    return 0x01000000 + code


def parse_key(raw):
    named = NAMED_KEYS.get(raw.lower())
    if named is not None:
        return named
    if len(raw) == 1:
        if raw.isspace() or ord(raw) < 0x20 or ord(raw) == 0x7F:
            raise ValueError(f"Tecla não reconhecida: {raw}")
        # Windows maps a character to its key without modifiers (VkKeyScan & 0xFF), so
        # "ctrl+A" is ctrl+a: letters are sent lowercase.
        return char_keysym(raw.lower() if raw.isalpha() else raw)
    lower = raw.lower()
    if 2 <= len(raw) <= 3 and lower.startswith("f") and raw[1:].isdigit():
        number = int(raw[1:])
        if 1 <= number <= 24:
            return 0xFFBE + number - 1  # F1..F24
    if lower.startswith("kp_") and raw[3:].isdigit() and len(raw) == 4:
        return 0xFFB0 + int(raw[3:])  # KP_0..KP_9
    raise ValueError(f"Tecla não reconhecida: {raw}")


def parse_chord(chord):
    """'ctrl+shift+t' -> [keysym, ...] in press order."""
    tokens = [token.strip() for token in chord.split("+")]
    tokens = [token for token in tokens if token]
    if not 1 <= len(tokens) <= MAX_CHORD_KEYS:
        raise ValueError("Atalho de teclado inválido.")
    return [parse_key(token) for token in tokens]


def chord_events(keysyms):
    """Press in order, release in reverse: [(keysym, pressed), ...]."""
    return [(key, True) for key in keysyms] + [(key, False) for key in reversed(keysyms)]


def text_keysyms(text):
    """One keysym per character; CR, LF and CRLF become Return, TAB becomes Tab."""
    result = []
    index = 0
    while index < len(text):
        char = text[index]
        if char == "\r":
            result.append(RETURN)
            if index + 1 < len(text) and text[index + 1] == "\n":
                index += 1
        elif char == "\n":
            result.append(RETURN)
        elif char == "\t":
            result.append(TAB)
        elif ord(char) < 0x20 or ord(char) == 0x7F:
            pass  # other control characters have no key
        else:
            result.append(char_keysym(char))
        index += 1
    return result
