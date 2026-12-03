import unittest

import textutil


class TextutilTest(unittest.TestCase):
    def test_clean(self):
        self.assertEqual(textutil.clean('a\n"b"', 10), "a 'b'")
        self.assertEqual(textutil.clean("abcdef", 3), "abc…")
        self.assertEqual(textutil.clean(None, 3), "")

    def test_names(self):
        query = textutil.normalize_name("Ação:")
        self.assertEqual(query, "acao")
        self.assertEqual(textutil.name_tier(query, "&Ação"), 1)
        self.assertEqual(textutil.name_tier(query, "Outra", "Minha ação"), 2)
        self.assertEqual(textutil.name_tier(query, "Salvar"), 0)

    def test_quote(self):
        self.assertEqual(textutil.quote("a   b￼c", 10), '"a b c"')

    def test_fill_matches(self):
        self.assertTrue(textutil.fill_matches("a\r\nb\n", "a\nb"))
        self.assertFalse(textutil.fill_matches(None, ""))
        self.assertFalse(textutil.fill_matches("a", "b"))
        self.assertEqual(textutil.truncate("x\ny"), "x\\ny")
        self.assertEqual(len(textutil.truncate("z" * 400)), 301)


if __name__ == "__main__":
    unittest.main()
