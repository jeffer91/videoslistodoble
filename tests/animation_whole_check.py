"""Videos largos: ningún efecto agranda, gira ni recorta la foto. En Shorts el zoom sigue igual."""
import sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "animation"))
import efectos  # noqa: E402
import movimiento  # noqa: E402

img = np.zeros((900, 1600, 3), np.uint8)
img[:] = (224, 64, 32)          # marco azul (BGR)
img[60:840, 60:1540] = (32, 32, 208)  # centro rojo
size = movimiento.output_size(img)

efectos.WHOLE["on"] = False
assert not np.array_equal(efectos.zoom(img, 1.2), img), "Shorts: el zoom sigue funcionando"
shorts = movimiento.camera(img, size, 1.22, 0.3, 0.3, angle=2)

efectos.WHOLE["on"] = True
assert np.array_equal(efectos.zoom(img, 1.35, 0.2, 0.8), img), "Largos: zoom() no cambia la foto"
whole = movimiento.camera(img, size, 1.32, 0.2, 0.2, angle=1.6, dx=0.02, dy=0.02)
plain = movimiento.camera(img, size, 1.0, 0.5, 0.5)
assert np.abs(whole.astype(int) - plain.astype(int)).max() <= 2, "Largos: camera() muestra la foto entera"
assert np.abs(shorts.astype(int) - plain.astype(int)).max() > 50, "Shorts: camera() sí acerca"
h, w = whole.shape[:2]
for (y, x) in [(h // 2, 5), (h // 2, w - 6), (5, w // 2), (h - 6, w // 2)]:
    b, g, r = whole[y, x]
    assert b > 150 and r < 100, ("marco visible", y, x, whole[y, x])

# Polaroid y cromo: la foto entera dentro del marco (el borde azul se ve a los lados).
fitted = efectos.fit_whole(img, 600, 600)
row = fitted[300]
assert row[np.argmax(row[:, 0] > 150)][0] > 150 and (fitted[300, :, 0] > 150).sum() > 20, "fit_whole conserva los bordes"

# Cada efecto llamativo se genera sin errores en modo «foto entera».
for style in sorted(efectos.STYLES):
    ctx = efectos.prepare(style, img, size, None, {"emotion": "sorpresa", "duo1": "#0a1c5a", "duo2": "#f5c83c"})
    for t in (0.0, 0.5, 1.0):
        frame = efectos.frame(ctx, t, 4.0)
        assert frame.shape[:2] == (size[1], size[0]), style
print("OK", len(efectos.STYLES), "efectos")
