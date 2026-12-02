import unittest

import keys


class KeysTest(unittest.TestCase):
    def test_chords(self):
        self.assertEqual(keys.parse_chord("ctrl+shift+T"), [keys.CONTROL, keys.SHIFT, ord("t")])
        self.assertEqual(keys.parse_chord("Enter"), [keys.RETURN])
        self.assertEqual(keys.parse_chord("alt+F4"), [keys.ALT, 0xFFC1])
        self.assertEqual(keys.parse_chord("KP_5"), [0xFFB5])
        self.assertEqual(keys.parse_chord("ctrl++"), [keys.CONTROL])  # empty tokens are dropped, like C#

    def test_bad_chords(self):
        for chord in ("", "+", "ctrl+bogus", "F25", "a+b+c+d+e+f+g+h+i"):
            with self.assertRaises(ValueError):
                keys.parse_chord(chord)

    def test_text_keysyms_cover_accents(self):
        text = "Olá, ação! çãé"
        self.assertEqual(keys.text_keysyms(text), [ord(char) for char in text])

    def test_text_keysyms_outside_latin1_and_controls(self):
        self.assertEqual(keys.text_keysyms("€"), [0x010020AC])
        self.assertEqual(keys.text_keysyms("a\r\nb\tc\x07"), [ord("a"), keys.RETURN, ord("b"), keys.TAB, ord("c")])

    def test_chord_events_release_in_reverse(self):
        self.assertEqual(keys.chord_events([1, 2]), [(1, True), (2, True), (2, False), (1, False)])


if __name__ == "__main__":
    unittest.main()
