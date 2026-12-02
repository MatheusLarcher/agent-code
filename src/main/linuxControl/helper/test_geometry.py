import unittest

import geometry


class GeometryTest(unittest.TestCase):
    def test_round_rect_keeps_edges(self):
        self.assertEqual(geometry.round_rect({"x": 10.4, "y": 0.6, "width": 100.2, "height": 50.0}),
                         {"x": 10, "y": 1, "width": 101, "height": 50})

    def test_to_screen_point(self):
        bounds = {"x": 100, "y": 50, "width": 200, "height": 100}
        self.assertEqual(geometry.to_screen_point(bounds, 10.4, 20.6), (110, 71))
        with self.assertRaisesRegex(ValueError, "fora da janela"):
            geometry.to_screen_point(bounds, 200, 10)

    def test_scroll_steps(self):
        self.assertEqual(geometry.scroll_steps(0), 0)
        self.assertEqual(geometry.scroll_steps(1), 1)
        self.assertEqual(geometry.scroll_steps(-360), -3)
        self.assertEqual(geometry.scroll_steps(50000), 10)

    def test_drag_path_ends_on_target(self):
        path = geometry.drag_path((0, 0), (16, -32))
        self.assertEqual(len(path), 16)
        self.assertEqual(path[0], (1, -2))
        self.assertEqual(path[-1], (16, -32))

    def test_normalize_title(self):
        self.assertEqual(geometry.normalize_title("  Sem  título — Kate <2>"), "Sem título — Kate")

    def test_capture_plan_scaled_desktop(self):
        screens = [{"geometry": {"x": 0, "y": 0, "width": 2048, "height": 1152}},
                   {"geometry": {"x": 2048, "y": 0, "width": 2048, "height": 1152}}]
        extent = geometry.desktop_extent(screens)
        self.assertEqual(extent, (0, 0, 4096, 1152))
        bounds = {"x": 2000, "y": 100, "width": 400, "height": 300}
        plan = geometry.capture_plan(bounds, extent, (5120, 1440), 200)
        self.assertEqual(plan, (2500, 125, 500, 375, 0, 0, 1.25, 200, 150))

    def test_capture_plan_clips_offscreen_part(self):
        plan = geometry.capture_plan({"x": -100, "y": 0, "width": 300, "height": 100}, (0, 0, 1000, 500),
                                     (1000, 500), 1600)
        self.assertEqual(plan[:6], (0, 0, 200, 100, 100, 0))
        self.assertEqual(plan[7:], (300, 100))


if __name__ == "__main__":
    unittest.main()
