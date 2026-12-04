"""Efectos llamativos para las fotos de los videos largos (fútbol).

Cada efecto es una función `fotograma(ctx, t)` con t de 0 a 1. `ctx` trae la foto,
el tamaño de salida, la máscara del jugador (si se pudo separar) y lo que cada efecto
prepara una sola vez (texturas, contornos, piezas…). Todo con OpenCV + NumPy.
"""
import math
import unicodedata

import cv2
import numpy as np

STYLES = {"pegatina", "foco", "marcador", "periodico", "polaroid", "cromo", "var", "sale",
          "duotono", "pelicula", "tinta", "mosaico",
          # Cuando no hay la foto exacta: el jugador con gracia (cabezón, habla, anime, misterio)
          "cabezon", "habla", "anime", "misterio",
          # Estilos de dibujo hechos con OpenCV (sin modelos)
          "comic", "popart", "acuarela", "boceto",
          # Animaciones dibujadas encima de la foto
          "confeti", "fuego", "rayos"}
NEEDS_SUBJECT = {"pegatina", "foco", "marcador", "var", "sale", "cabezon", "habla", "anime", "misterio", "rayos"}


# ------------------------------------------------------------------ utilidades

def ease(t):
    t = min(1.0, max(0.0, t))
    return 0.5 - 0.5 * math.cos(math.pi * t)


def ease_out(t):
    t = min(1.0, max(0.0, t))
    return 1 - (1 - t) ** 3


def ease_back(t, s=1.5):
    t = min(1.0, max(0.0, t)) - 1
    return 1 + (s + 1) * t ** 3 + s * t ** 2


def span(t, a, b):
    """Progreso 0-1 de t dentro del tramo [a, b]."""
    return min(1.0, max(0.0, (t - a) / max(1e-6, b - a)))


def fit(image, w, h):
    """La foto escalada para cubrir w×h (recorte centrado)."""
    ih, iw = image.shape[:2]
    s = max(w / iw, h / ih)
    r = cv2.resize(image, (max(1, round(iw * s)), max(1, round(ih * s))), interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC)
    y0, x0 = (r.shape[0] - h) // 2, (r.shape[1] - w) // 2
    return r[y0:y0 + h, x0:x0 + w]


# Videos largos: la foto se ve siempre entera (los efectos animan lo de encima, nunca la agrandan).
WHOLE = {"on": False}


def zoom(image, z, cx=0.5, cy=0.5):
    if WHOLE["on"]:
        return image.copy()
    h, w = image.shape[:2]
    m = cv2.getRotationMatrix2D((cx * w, cy * h), 0, z)
    return cv2.warpAffine(image, m, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT101)


def fit_whole(image, w, h):
    """La foto entera dentro de w×h (sin recortar); el hueco se rellena con la misma foto difuminada."""
    ih, iw = image.shape[:2]
    s = min(w / iw, h / ih)
    r = cv2.resize(image, (max(1, round(iw * s)), max(1, round(ih * s))), interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC)
    back = cv2.GaussianBlur(fit(image, w, h), (0, 0), max(3, w / 40))
    back = cv2.addWeighted(back, 0.6, np.zeros_like(back), 0.4, 0)
    y0, x0 = (h - r.shape[0]) // 2, (w - r.shape[1]) // 2
    back[y0:y0 + r.shape[0], x0:x0 + r.shape[1]] = r
    return back


def over(dst, src, alpha):
    a = np.clip(alpha, 0, 1)[..., None].astype(np.float32)
    return (dst.astype(np.float32) * (1 - a) + src.astype(np.float32) * a).astype(np.uint8)


def paste(dst, src, alpha, x, y):
    """Pega src (con alfa 0-1) en dst con la esquina en (x, y), recortando lo que salga."""
    H, W = dst.shape[:2]
    h, w = src.shape[:2]
    xa, ya, xb, yb = max(0, x), max(0, y), min(W, x + w), min(H, y + h)
    if xa >= xb or ya >= yb:
        return dst
    region = dst[ya:yb, xa:xb]
    dst[ya:yb, xa:xb] = over(region, src[ya - y:yb - y, xa - x:xb - x], alpha[ya - y:yb - y, xa - x:xb - x])
    return dst


def warp_quad(src, alpha, quad, size):
    """Proyecta src (y su alfa) sobre el cuadrilátero `quad` (4 puntos) del lienzo de tamaño size."""
    h, w = src.shape[:2]
    m = cv2.getPerspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]), np.float32(quad))
    W, H = size
    img = cv2.warpPerspective(src, m, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
    a = cv2.warpPerspective(alpha.astype(np.float32), m, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
    return img, a


def rotated_rect(cx, cy, w, h, ang):
    c, s = math.cos(math.radians(ang)), math.sin(math.radians(ang))
    pts = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
    return [(cx + x * c - y * s, cy + x * s + y * c) for x, y in pts]


def shadow(alpha, blur, dx, dy, k=0.45):
    a = cv2.GaussianBlur(alpha.astype(np.float32), (0, 0), max(1.0, blur)) * k
    m = np.float32([[1, 0, dx], [0, 1, dy]])
    return cv2.warpAffine(a, m, (alpha.shape[1], alpha.shape[0]))


def paper(h, w, rng, color=(214, 226, 234), grain=10):
    """Papel con grano y fibras suaves (BGR)."""
    base = np.empty((h, w, 3), np.float32)
    base[:] = color
    noise = cv2.GaussianBlur(rng.standard_normal((h, w)).astype(np.float32), (0, 0), 1.2) * grain
    fibers = cv2.GaussianBlur(rng.standard_normal((h // 4 + 1, w // 4 + 1)).astype(np.float32), (0, 0), 3)
    fibers = cv2.resize(fibers, (w, h)) * grain * 0.8
    return np.clip(base + (noise + fibers)[..., None], 0, 255).astype(np.uint8)


def text(frame, label, org, scale, color, thick=2, font=cv2.FONT_HERSHEY_DUPLEX):
    """Texto con tildes (Hershey no las tiene: se dibuja la letra sin tilde y la tilde encima)."""
    plain = "".join(c for c in unicodedata.normalize("NFD", label) if unicodedata.category(c) != "Mn")
    cv2.putText(frame, plain, org, font, scale, color, thick, cv2.LINE_AA)
    for i, c in enumerate(label):
        if unicodedata.normalize("NFD", c) != c:
            (wp, hp), _ = cv2.getTextSize(plain[:i], font, scale, thick)
            (wc, hc), _ = cv2.getTextSize(plain[i], font, scale, thick)
            x = org[0] + wp + wc // 2
            y = org[1] - hc - max(3, int(6 * scale))
            cv2.line(frame, (x - int(3 * scale), y + int(5 * scale)), (x + int(4 * scale), y - int(3 * scale)), color, max(1, thick), cv2.LINE_AA)
    return frame


def subject_box(mask, w, h):
    """Rectángulo del jugador (o el centro de la foto si no hay máscara)."""
    if mask is not None:
        ys, xs = np.nonzero(mask > 0.5)
        if len(xs) > 50:
            return int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())
    return int(w * 0.3), int(h * 0.18), int(w * 0.7), int(h * 0.92)


def fallback_mask(w, h):
    m = np.zeros((h, w), np.float32)
    cv2.ellipse(m, (w // 2, int(h * 0.55)), (int(w * 0.22), int(h * 0.38)), 0, 0, 360, 1.0, -1, cv2.LINE_AA)
    return cv2.GaussianBlur(m, (0, 0), max(2, w / 200))


# ------------------------------------------------------------------ preparación

def prepare(style, image, size, mask, options):
    w, h = size
    rng = np.random.default_rng(7)
    photo = fit(image, w, h)
    m = cv2.resize(mask, (w, h), interpolation=cv2.INTER_LINEAR) if mask is not None else None
    ctx = {"style": style, "photo": photo, "w": w, "h": h, "mask": m, "real_mask": m is not None,
           "sc": max(w, h) / 1080.0, "rng": rng, "options": options}
    if m is None and style in NEEDS_SUBJECT:
        ctx["mask"] = fallback_mask(w, h)
    ctx["box"] = subject_box(ctx["mask"], w, h)
    getattr(globals().get("prep_" + style), "__call__", lambda c: None)(ctx)
    return ctx


def frame(ctx, t, seconds):
    return globals()["fx_" + ctx["style"]](ctx, t, seconds)


# ------------------------------------------------------------------ 1. pegatina recortada

def prep_pegatina(c):
    sc = c["sc"]
    m = (c["mask"] > 0.5).astype(np.uint8)
    cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    c["contour"] = max(cs, key=cv2.contourArea).reshape(-1, 2) if cs else np.array([[0, 0]])
    border = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(26 * sc) | 1, int(26 * sc) | 1)))
    c["sticker_a"] = cv2.GaussianBlur(border.astype(np.float32), (0, 0), 1.2)
    sticker = np.full_like(c["photo"], 255)
    sticker = over(sticker, c["photo"], cv2.GaussianBlur(m.astype(np.float32), (0, 0), 1.0))
    c["sticker"] = sticker


def scissors(frame, x, y, ang, sc):
    """Tijeras sencillas (dos hojas y dos aros)."""
    d = np.array([math.cos(ang), math.sin(ang)])
    n = np.array([-d[1], d[0]])
    p = np.array([x, y], np.float32)
    for side in (1, -1):
        tip = p + d * 4 * sc
        base = p - d * 46 * sc + n * side * 10 * sc
        pts = np.int32([tip, base + n * side * 6 * sc, base - n * side * 4 * sc])
        cv2.fillConvexPoly(frame, pts, (200, 200, 205), cv2.LINE_AA)
        cv2.polylines(frame, [pts], True, (60, 60, 60), max(1, int(sc)), cv2.LINE_AA)
        ring = p - d * 64 * sc + n * side * 15 * sc
        cv2.circle(frame, tuple(np.int32(ring)), int(12 * sc), (40, 40, 210), max(2, int(5 * sc)), cv2.LINE_AA)
    cv2.circle(frame, tuple(np.int32(p - d * 40 * sc)), max(2, int(4 * sc)), (80, 80, 80), -1, cv2.LINE_AA)


def fx_pegatina(c, t, seconds):
    sc, photo = c["sc"], c["photo"]
    cut = span(t, 0.05, 0.5)
    lift = ease_back(span(t, 0.5, 0.68))
    base = zoom(photo, 1.0 + 0.03 * t)
    # El fondo se apaga un poco cuando el jugador se despega.
    out = cv2.addWeighted(base, 1 - 0.45 * lift, np.zeros_like(base), 0.45 * lift, 0)
    if lift > 0:
        out = over(out, cv2.GaussianBlur(out, (0, 0), 6 * sc), np.full(out.shape[:2], lift * 0.7, np.float32))
    cont = c["contour"]
    n = len(cont)
    if lift <= 0.001 and cut > 0:
        k = max(2, int(n * cut))
        pts = cont[:k]
        step = max(2, int(14 * sc))
        for i in range(0, k - step, step * 2):   # línea discontinua de corte
            cv2.polylines(out, [pts[i:i + step].reshape(-1, 1, 2).astype(np.int32)], False, (255, 255, 255), max(2, int(4 * sc)), cv2.LINE_AA)
        tip = pts[-1]
        prev = pts[max(0, k - 12)]
        scissors(out, float(tip[0]), float(tip[1]), math.atan2(float(tip[1] - prev[1]), float(tip[0] - prev[0])), sc)
    if lift > 0:
        s = 1.0 + 0.07 * lift + 0.01 * math.sin(t * seconds * 3)
        ang = -3.0 * lift
        cx, cy = (c["box"][0] + c["box"][2]) / 2, (c["box"][1] + c["box"][3]) / 2
        mtx = cv2.getRotationMatrix2D((cx, cy), ang, s)
        mtx[1, 2] -= 18 * sc * lift
        st = cv2.warpAffine(c["sticker"], mtx, (c["w"], c["h"]))
        sa = cv2.warpAffine(c["sticker_a"], mtx, (c["w"], c["h"]))
        sh = shadow(sa, 14 * sc, 14 * sc, 22 * sc, 0.55 * lift)
        out = over(out, np.zeros_like(out), sh)
        out = over(out, st, sa)
    return out


# ------------------------------------------------------------------ 2. foco de estadio

def fx_foco(c, t, seconds):
    w, h, sc = c["w"], c["h"], c["sc"]
    photo = zoom(c["photo"], 1.0 + 0.05 * ease(t))
    x0, y0, x1, y1 = c["box"]
    tx, ty = (x0 + x1) / 2, (y0 + y1) / 2
    sweep = ease(span(t, 0.0, 0.45))
    # El haz entra por la izquierda, recorre y se queda en el jugador.
    cx = -0.15 * w + (tx + 0.15 * w) * sweep + math.sin(sweep * math.pi) * 0.25 * w
    cy = ty + math.sin(sweep * math.pi * 1.5) * 0.12 * h
    r = (0.16 + 0.22 * ease(span(t, 0.35, 0.7))) * max(w, h)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.sqrt(((xx - cx) / 1.0) ** 2 + ((yy - cy) / 1.15) ** 2)
    light = np.clip(1.2 - d / r, 0, 1) ** 1.4
    # Rayos desde arriba hacia el foco.
    ang = np.arctan2(yy - (-0.3 * h), xx - cx)
    rays = (0.5 + 0.5 * np.cos(ang * 38)) * np.clip(1 - np.abs(xx - cx) / (r * 1.4), 0, 1) * np.clip(1 - yy / max(1.0, cy + r), 0, 1) * 0.25
    ambient = 0.08 + 0.32 * ease(span(t, 0.75, 1.0))
    if c["real_mask"]:
        light = np.maximum(light, c["mask"] * ease(span(t, 0.4, 0.6)))
    gain = np.clip(ambient + light * 1.05 + rays, 0, 1.25)
    out = photo.astype(np.float32) * gain[..., None]
    warm = np.array([12, 22, 30], np.float32) * (light * 0.5)[..., None]
    flash = 0.35 * math.exp(-max(0.0, (t - 0.45)) * 18) if t >= 0.45 else 0
    return np.clip(out + warm + 255 * flash * light[..., None], 0, 255).astype(np.uint8)


# ------------------------------------------------------------------ 3. marcador de análisis

def prep_marcador(c):
    x0, y0, x1, y1 = c["box"]
    w, h = c["w"], c["h"]
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    rx, ry = (x1 - x0) * 0.62 + 20 * c["sc"], (y1 - y0) * 0.58 + 20 * c["sc"]
    rx, ry = min(rx, w * 0.48), min(ry, h * 0.48)
    rng = c["rng"]
    a = np.linspace(-0.4, 2 * math.pi * 1.08 - 0.4, 220)
    wob = 1 + 0.035 * np.sin(a * 3 + 1) + 0.02 * rng.standard_normal(len(a)).cumsum() / 8
    c["ring"] = np.stack([cx + rx * wob * np.cos(a) * 0.98, cy + ry * wob * np.sin(a)], 1)
    # Flecha desde la esquina libre más lejana al jugador.
    corners = [(w * 0.12, h * 0.12), (w * 0.88, h * 0.12), (w * 0.12, h * 0.88), (w * 0.88, h * 0.88)]
    sx, sy = max(corners, key=lambda p: math.hypot(p[0] - cx, p[1] - cy))
    ang = math.atan2(cy - sy, cx - sx)
    ex, ey = cx - math.cos(ang) * rx * 1.05, cy - math.sin(ang) * ry * 1.05
    c["arrow"] = (sx, sy, ex, ey)


def marker_pen(frame, x, y, sc):
    d = np.array([math.cos(-0.9), math.sin(-0.9)])
    n = np.array([-d[1], d[0]])
    p = np.array([x, y])
    body = np.int32([p + d * 22 * sc + n * 11 * sc, p + d * 200 * sc + n * 13 * sc, p + d * 200 * sc - n * 13 * sc, p + d * 22 * sc - n * 11 * sc])
    tip = np.int32([p, p + d * 24 * sc + n * 8 * sc, p + d * 24 * sc - n * 8 * sc])
    cv2.fillConvexPoly(frame, tip, (30, 30, 200), cv2.LINE_AA)
    cv2.fillConvexPoly(frame, body, (245, 245, 245), cv2.LINE_AA)
    cap = np.int32([p + d * 150 * sc + n * 14 * sc, p + d * 205 * sc + n * 14 * sc, p + d * 205 * sc - n * 14 * sc, p + d * 150 * sc - n * 14 * sc])
    cv2.fillConvexPoly(frame, cap, (40, 40, 215), cv2.LINE_AA)
    cv2.polylines(frame, [body], True, (90, 90, 90), max(1, int(sc)), cv2.LINE_AA)


def fx_marcador(c, t, seconds):
    sc = c["sc"]
    out = zoom(c["photo"], 1.0 + 0.04 * ease(t))
    out = cv2.addWeighted(out, 0.88, np.zeros_like(out), 0.12, 0)
    red, th = (35, 35, 225), max(4, int(9 * sc))
    ring = c["ring"]
    k = int(len(ring) * ease(span(t, 0.12, 0.5)))
    if k > 1:
        cv2.polylines(out, [ring[:k].reshape(-1, 1, 2).astype(np.int32)], False, red, th, cv2.LINE_AA)
    sx, sy, ex, ey = c["arrow"]
    a = ease(span(t, 0.52, 0.72))
    tip = None
    if a > 0:
        px, py = sx + (ex - sx) * a, sy + (ey - sy) * a
        cv2.line(out, (int(sx), int(sy)), (int(px), int(py)), red, th, cv2.LINE_AA)
        if a >= 1:
            ang = math.atan2(ey - sy, ex - sx)
            for side in (0.55, -0.55):
                back = ang + math.pi + side
                cv2.line(out, (int(ex), int(ey)), (int(ex + 46 * sc * math.cos(back)), int(ey + 46 * sc * math.sin(back))), red, th, cv2.LINE_AA)
        tip = (px, py)
    elif 0 < k < len(ring):
        tip = tuple(ring[k - 1])
    if tip is not None and t < 0.8:
        marker_pen(out, tip[0], tip[1], sc)
    return out


# ------------------------------------------------------------------ 4. recorte de periódico

def prep_periodico(c):
    w, h, sc, rng = c["w"], c["h"], c["sc"], c["rng"]
    page = paper(h, w, rng, (196, 214, 226), 9)
    # Columnas de texto y titular en la página.
    for col in range(4):
        x = int(w * (0.03 + col * 0.245))
        for i, y in enumerate(range(int(h * 0.16), h, max(6, int(14 * sc)))):
            ln = int(w * 0.22 * (0.6 + 0.4 * rng.random())) if i % 7 else int(w * 0.12)
            cv2.line(page, (x, y), (x + ln, y), (125, 132, 138), max(1, int(3 * sc)))
    cv2.rectangle(page, (int(w * 0.03), int(h * 0.04)), (int(w * 0.97), int(h * 0.11)), (70, 74, 78), -1)
    c["page"] = page
    # Foto en semitono (puntos de imprenta).
    gray = cv2.cvtColor(c["photo"], cv2.COLOR_BGR2GRAY).astype(np.float32) / 255.0
    cell = max(5, int(9 * sc))
    small = cv2.resize(gray, (w // cell + 1, h // cell + 1), interpolation=cv2.INTER_AREA)
    yy, xx = np.mgrid[0:h, 0:w]
    cxs, cys = (xx // cell), (yy // cell)
    val = small[np.minimum(cys, small.shape[0] - 1), np.minimum(cxs, small.shape[1] - 1)]
    d = np.hypot((xx % cell) - cell / 2, (yy % cell) - cell / 2) / (cell * 0.72)
    dots = (d < (1 - val)).astype(np.float32)
    half = np.full((h, w, 3), (205, 222, 232), np.float32) * (1 - dots[..., None]) + np.array([40, 42, 45], np.float32) * dots[..., None]
    c["halftone"] = half.astype(np.uint8)
    # Borde rasgado del recorte.
    m = np.ones((h, w), np.float32)
    edge = max(3, int(8 * sc))
    for side in range(4):
        nz = np.abs(rng.standard_normal(max(w, h))).cumsum() % (edge * 2)
        nz = cv2.GaussianBlur(nz.reshape(1, -1).astype(np.float32), (0, 0), 3).ravel()
        for i in range(w if side < 2 else h):
            k = int(nz[i] / 2)
            if side == 0:
                m[:k, i] = 0
            elif side == 1:
                m[h - k:, i] = 0
            elif side == 2:
                m[i, :k] = 0
            else:
                m[i, w - k:] = 0
    c["torn"] = m


def tape(frame, cx, cy, ang, sc):
    pts = np.int32(rotated_rect(cx, cy, 150 * sc, 46 * sc, ang))
    layer = frame.copy()
    cv2.fillConvexPoly(layer, pts, (190, 225, 238), cv2.LINE_AA)
    return cv2.addWeighted(layer, 0.6, frame, 0.4, 0)


def fx_periodico(c, t, seconds):
    w, h, sc = c["w"], c["h"], c["sc"]
    out = c["page"].copy()
    color = ease(span(t, 0.55, 0.85))
    clip = cv2.addWeighted(c["halftone"], 1 - color, c["photo"], color, 0)
    k = 0.8
    cw, ch = w * k, h * k
    enter = ease_back(span(t, 0.0, 0.28), 1.2)
    cx, cy = w / 2, h / 2 + (1 - enter) * h * 1.1 + h * 0.03
    ang = -2.5 + 1.5 * (1 - enter)
    quad = rotated_rect(cx, cy, cw, ch, ang)
    img, a = warp_quad(clip, c["torn"], quad, (w, h))
    out = over(out, np.zeros_like(out), shadow(a, 10 * sc, 10 * sc, 14 * sc, 0.5))
    out = over(out, img, a)
    if t > 0.3:
        q = quad
        out = tape(out, q[0][0] + 30 * sc, q[0][1] + 10 * sc, -35, sc)
        out = tape(out, q[2][0] - 30 * sc, q[2][1] - 10 * sc, -35, sc)
    return out


# ------------------------------------------------------------------ 5. polaroid que se revela

def fx_polaroid(c, t, seconds):
    w, h, sc = c["w"], c["h"], c["sc"]
    bg = cv2.GaussianBlur(c["photo"], (0, 0), 18 * sc)
    bg = cv2.addWeighted(bg, 0.35, np.zeros_like(bg), 0.65, 0)
    fall = ease_back(span(t, 0.0, 0.22), 1.1)
    side = min(w * 0.62, h * 0.72)
    pw, ph = side * 0.86, side * 0.86
    fw, fh = pw + 0.08 * side, ph + 0.26 * side
    dev = ease(span(t, 0.22, 0.85))
    photo = (fit_whole if WHOLE["on"] else fit)(c["photo"], int(pw), int(ph))
    hsv = cv2.cvtColor(photo, cv2.COLOR_BGR2HSV).astype(np.float32)
    hsv[..., 1] *= 0.2 + 0.8 * dev
    hsv[..., 2] *= 0.08 + 0.92 * dev
    shown = cv2.cvtColor(np.clip(hsv, 0, 255).astype(np.uint8), cv2.COLOR_HSV2BGR).astype(np.float32)
    shown += np.array([55, 45, 10], np.float32) * (1 - dev)        # tono verdoso/azulado al principio
    shown = np.clip(shown, 0, 255).astype(np.uint8)
    card = np.full((int(fh), int(fw), 3), (238, 242, 244), np.uint8)
    m0 = int(0.04 * side)
    card[m0:m0 + photo.shape[0], m0:m0 + photo.shape[1]] = shown
    cx, cy = w / 2, h / 2 - (1 - fall) * h * 1.2 + 0.02 * h
    ang = -6 + 4 * fall + 1.2 * math.sin(t * seconds * 1.3)
    z = 1.0 + 0.05 * ease(t)
    quad = rotated_rect(cx, cy, fw * z, fh * z, ang)
    img, a = warp_quad(card, np.ones(card.shape[:2], np.float32), quad, (w, h))
    out = over(bg, np.zeros_like(bg), shadow(a, 16 * sc, 14 * sc, 22 * sc, 0.6))
    out = over(out, img, a)
    flash = 0.7 * math.exp(-t * seconds * 8)
    return cv2.addWeighted(out, 1 - flash, np.full_like(out, 255), flash, 0) if flash > 0.01 else out


# ------------------------------------------------------------------ 6. cromo de álbum

def prep_cromo(c):
    w, h, sc = c["w"], c["h"], c["sc"]
    ch = int(h * 0.84)
    cw = int(ch * 0.72)
    if cw > w * 0.8:
        cw = int(w * 0.8)
        ch = int(cw / 0.72)
    card = np.zeros((ch, cw, 3), np.uint8)
    yy = np.linspace(0, 1, ch)[:, None, None]
    card[:] = (np.array([40, 160, 215]) * (1 - yy) + np.array([20, 110, 170]) * yy).astype(np.uint8)  # dorado
    m = int(0.045 * cw)
    inner = (fit_whole if WHOLE["on"] else fit)(c["photo"], cw - 2 * m, int(ch * 0.78) - m)
    card[m:m + inner.shape[0], m:m + inner.shape[1]] = inner
    band = (m + inner.shape[0] + m // 2, ch - m)
    cv2.rectangle(card, (m, band[0]), (cw - m, band[1]), (30, 40, 25), -1)
    for i in range(5):  # estrellas
        x = int(cw / 2 + (i - 2) * cw * 0.12)
        y = (band[0] + band[1]) // 2
        r = int(cw * 0.035)
        pts = [(x + r * math.cos(math.pi / 2 + k * 4 * math.pi / 5), y - r * math.sin(math.pi / 2 + k * 4 * math.pi / 5)) for k in range(5)]
        cv2.fillPoly(card, [np.int32(pts)], (80, 210, 245), cv2.LINE_AA)
    back = np.zeros_like(card)
    back[:] = (40, 70, 20)
    for i in range(-ch, cw, max(8, int(22 * sc))):
        cv2.line(back, (i, 0), (i + ch, ch), (55, 95, 30), max(2, int(6 * sc)))
    cv2.rectangle(back, (m, m), (cw - m, ch - m), (80, 200, 240), max(2, int(5 * sc)))
    c["card"], c["back"] = card, back
    c["round"] = rounded_alpha(cw, ch, int(0.06 * cw))


def rounded_alpha(w, h, r):
    a = np.zeros((h, w), np.uint8)
    cv2.rectangle(a, (r, 0), (w - r, h), 255, -1)
    cv2.rectangle(a, (0, r), (w, h - r), 255, -1)
    for x, y in ((r, r), (w - r, r), (r, h - r), (w - r, h - r)):
        cv2.circle(a, (x, y), r, 255, -1, cv2.LINE_AA)
    return a.astype(np.float32) / 255.0


def fx_cromo(c, t, seconds):
    w, h, sc = c["w"], c["h"], c["sc"]
    bg = cv2.GaussianBlur(c["photo"], (0, 0), 20 * sc)
    bg = cv2.addWeighted(bg, 0.3, np.zeros_like(bg), 0.7, 0)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    rays = (0.5 + 0.5 * np.cos(np.arctan2(yy - h / 2, xx - w / 2) * 16 + t * seconds * 0.8)) * 22
    bg = np.clip(bg.astype(np.float32) + rays[..., None] * np.array([0.4, 0.8, 1.0]), 0, 255).astype(np.uint8)
    card, back, alpha = c["card"], c["back"], c["round"]
    ch, cw = card.shape[:2]
    # Giro de carta: de espaldas a de frente.
    flip = ease(span(t, 0.0, 0.32))
    theta = math.pi * (1 - flip) * 1.0 + 0.0
    cos = math.cos(theta)
    face = card if cos >= 0 else back
    face = face.copy()
    if cos >= 0 and t > 0.4:  # brillo metálico que cruza la carta
        p = span(t, 0.42, 0.72)
        gy, gx = np.mgrid[0:ch, 0:cw].astype(np.float32)
        pos = (gx / cw + gy / ch) / 2
        band = np.exp(-((pos - (p * 1.6 - 0.3)) / 0.06) ** 2)
        hue = (np.stack([np.sin(pos * 18), np.sin(pos * 18 + 2), np.sin(pos * 18 + 4)], -1) * 0.5 + 0.5) * 60
        face = np.clip(face.astype(np.float32) + band[..., None] * (170 + hue), 0, 255).astype(np.uint8)
    float_y = math.sin(t * seconds * 2.0) * 6 * sc
    half = cw / 2 * abs(cos)
    persp = 0.08 * ch * math.sin(theta)
    cx, cy = w / 2, h / 2 + float_y
    quad = [(cx - half, cy - ch / 2 + persp), (cx + half, cy - ch / 2 - persp), (cx + half, cy + ch / 2 + persp), (cx - half, cy + ch / 2 - persp)]
    if cos < 0:
        quad = [quad[1], quad[0], quad[3], quad[2]]
    if half < 2:
        return bg
    img, a = warp_quad(face, alpha, quad, (w, h))
    out = over(bg, np.zeros_like(bg), shadow(a, 14 * sc, 12 * sc, 20 * sc, 0.6))
    return over(out, img, a)


# ------------------------------------------------------------------ 7. repetición VAR

def fx_var(c, t, seconds):
    w, h, sc = c["w"], c["h"], c["sc"]
    x0, y0, x1, y1 = c["box"]
    close = ease(span(t, 0.25, 0.55))
    z = 1.0 + 0.35 * ease(span(t, 0.55, 1.0))
    cx = 0.5 + ((x0 + x1) / 2 / w - 0.5) * ease(span(t, 0.55, 1.0))
    cy = 0.5 + ((y0 + y1) / 2 / h - 0.5) * ease(span(t, 0.55, 1.0))
    out = zoom(c["photo"], z, cx, cy)
    # Tono de transmisión: algo frío y con líneas de TV.
    out = cv2.addWeighted(out, 0.82, np.full_like(out, (60, 30, 10)), 0.18, 0)
    out[::3] = (out[::3].astype(np.float32) * 0.78).astype(np.uint8)
    s = t * seconds
    if s < 0.45:  # glitch de entrada
        k = 1 - s / 0.45
        shift = int(16 * sc * k)
        b, g, r = cv2.split(out)
        out = cv2.merge([np.roll(b, -shift, 1), g, np.roll(r, shift, 1)])
        rng = np.random.default_rng(int(s * 100))
        for _ in range(int(8 * k)):
            y = int(rng.integers(0, h - 10))
            hh = int(rng.integers(4, max(5, int(30 * sc))))
            out[y:y + hh] = np.roll(out[y:y + hh], int(rng.integers(-60, 60) * sc), 1)
    # Recuadro de seguimiento que se cierra sobre el jugador (en coordenadas de la vista ampliada).
    def to_view(px, py):
        return (int((px - cx * w) * z + w / 2), int((py - cy * h) * z + h / 2))
    bx0 = 0.05 * w + (x0 - 0.05 * w) * close
    by0 = 0.08 * h + (y0 - 0.08 * h) * close
    bx1 = 0.95 * w + (x1 - 0.95 * w) * close
    by1 = 0.92 * h + (y1 - 0.92 * h) * close
    p0, p1 = to_view(bx0, by0), to_view(bx1, by1)
    L = int(min(p1[0] - p0[0], p1[1] - p0[1]) * 0.18)
    col, th = (60, 230, 255), max(2, int(4 * sc))
    for (px, py, dx, dy) in ((p0[0], p0[1], 1, 1), (p1[0], p0[1], -1, 1), (p0[0], p1[1], 1, -1), (p1[0], p1[1], -1, -1)):
        cv2.line(out, (px, py), (px + dx * L, py), col, th, cv2.LINE_AA)
        cv2.line(out, (px, py), (px, py + dy * L), col, th, cv2.LINE_AA)
    # Rótulos: «REPETICIÓN» con punto rojo que parpadea y tiempo corriendo.
    fs = 0.9 * sc
    cv2.rectangle(out, (int(24 * sc), int(22 * sc)), (int(330 * sc), int(70 * sc)), (20, 20, 20), -1)
    if int(s * 2) % 2 == 0:
        cv2.circle(out, (int(46 * sc), int(46 * sc)), int(10 * sc), (40, 40, 230), -1, cv2.LINE_AA)
    text(out, "REPETICIÓN", (int(66 * sc), int(58 * sc)), fs, (255, 255, 255), max(1, int(2 * sc)))
    tc = 12 * 60 + 34 + s
    stamp = "%02d:%02d.%d" % (int(tc // 60), int(tc % 60), int((tc * 10) % 10))
    (tw, _), _ = cv2.getTextSize(stamp, cv2.FONT_HERSHEY_DUPLEX, fs, max(1, int(2 * sc)))
    cv2.rectangle(out, (w - tw - int(48 * sc), h - int(70 * sc)), (w - int(24 * sc), h - int(22 * sc)), (20, 20, 20), -1)
    text(out, stamp, (w - tw - int(36 * sc), h - int(34 * sc)), fs, (60, 230, 255), max(1, int(2 * sc)))
    return out


# ------------------------------------------------------------------ 8. jugador que sale del marco

def prep_sale(c):
    c["plate_blur"] = cv2.GaussianBlur(c["photo"], (0, 0), 22 * c["sc"])
    # Fondo sin el jugador (hueco rellenado), para que no se vea dos veces cuando sale del marco.
    photo, m = c["photo"], c["mask"]
    h, w = photo.shape[:2]
    k = 640 / max(h, w)
    small = cv2.resize(photo, (max(1, int(w * k)), max(1, int(h * k))), interpolation=cv2.INTER_AREA)
    hole = cv2.dilate((cv2.resize(m, small.shape[1::-1]) > 0.15).astype(np.uint8) * 255, np.ones((11, 11), np.uint8))
    filled = cv2.resize(cv2.inpaint(small, hole, 7, cv2.INPAINT_TELEA), (w, h), interpolation=cv2.INTER_CUBIC)
    a = cv2.GaussianBlur(cv2.resize(hole, (w, h)).astype(np.float32) / 255.0, (0, 0), 4)
    c["plate"] = over(photo, filled, a)


def fx_sale(c, t, seconds):
    w, h, sc = c["w"], c["h"], c["sc"]
    bg = cv2.addWeighted(c["plate_blur"], 0.35, np.zeros_like(c["photo"]), 0.65, 0)
    shrink = ease(span(t, 0.0, 0.35))
    k = 1 - 0.3 * shrink                       # el marco se achica hasta 70 %
    fw, fh = w * k, h * k
    fx0, fy0 = (w - fw) / 2, (h - fh) / 2 + h * 0.06 * shrink
    # Foto dentro del marco (borde blanco).
    pop = ease_back(span(t, 0.35, 0.7), 1.3)
    base = cv2.addWeighted(c["photo"], 1 - min(1.0, pop), c["plate"], min(1.0, pop), 0) if c["real_mask"] else c["photo"]
    inner = cv2.resize(base, (max(2, int(fw)), max(2, int(fh))), interpolation=cv2.INTER_AREA)
    out = bg.copy()
    bw = int(12 * sc * shrink)
    x0, y0 = int(fx0), int(fy0)
    if bw:
        cv2.rectangle(out, (x0 - bw, y0 - bw), (x0 + inner.shape[1] + bw, y0 + inner.shape[0] + bw), (245, 245, 245), -1)
    out[max(0, y0):y0 + inner.shape[0], max(0, x0):x0 + inner.shape[1]] = inner[max(0, -y0):, max(0, -x0):][:h - max(0, y0), :w - max(0, x0)]
    if pop > 0 and c["real_mask"]:
        # El jugador, más grande y subido, se sale del borde del marco.
        s = k * (1 + 0.3 * pop)
        bx0, by0, bx1, by1 = c["box"]
        # Se ancla por los pies: crece hacia arriba y la cabeza rompe el borde superior del marco.
        pcx, pcy = (bx0 + bx1) / 2, by1
        lift = max(0.0, (by0 * k + fy0) - (fy0 - 0.06 * h)) * 0.0 + 0.1 * h * pop
        m = np.float32([[s, 0, fx0 + pcx * k - pcx * s], [0, s, fy0 + pcy * k - pcy * s - lift]])
        subj = cv2.warpAffine(c["photo"], m, (w, h), flags=cv2.INTER_LINEAR)
        a = cv2.warpAffine(c["mask"], m, (w, h), flags=cv2.INTER_LINEAR) * min(1.0, pop * 1.2)
        out = over(out, np.zeros_like(out), shadow(a, 12 * sc, 10 * sc, 16 * sc, 0.55))
        out = over(out, subj, a)
    return out


# ------------------------------------------------------------------ 9. duotono del club

def hex_bgr(value, default):
    try:
        v = str(value).lstrip("#")
        return (int(v[4:6], 16), int(v[2:4], 16), int(v[0:2], 16))
    except Exception:
        return default


def prep_duotono(c):
    opt = c["options"]
    dark = np.array(hex_bgr(opt.get("duo1"), (90, 28, 10)), np.float32)    # azul oscuro
    light = np.array(hex_bgr(opt.get("duo2"), (60, 200, 245)), np.float32)  # dorado
    g = cv2.cvtColor(c["photo"], cv2.COLOR_BGR2GRAY).astype(np.float32) / 255.0
    g = np.clip((g - g.min()) / max(1e-3, g.max() - g.min()), 0, 1)
    c["duo"] = (dark * (1 - g[..., None]) + light * g[..., None]).astype(np.uint8)


def fx_duotono(c, t, seconds):
    z = 1.0 + 0.06 * ease(t)
    mix = ease(span(t, 0.6, 0.92))
    duo = zoom(c["duo"], z)
    photo = zoom(c["photo"], z)
    # La vuelta al color avanza en diagonal.
    w, h = c["w"], c["h"]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    front = (xx / w * 0.7 + yy / h * 0.3)
    a = np.clip((mix * 1.3 - front) / 0.3, 0, 1)
    return over(duo, photo, a)


# ------------------------------------------------------------------ 10. película antigua

def prep_pelicula(c):
    g = cv2.cvtColor(c["photo"], cv2.COLOR_BGR2GRAY).astype(np.float32)
    c["sepia"] = np.clip(np.stack([g * 0.70, g * 0.88, g * 1.08], -1), 0, 255).astype(np.uint8)
    h, w = c["h"], c["w"]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    c["vignette"] = np.clip(1.15 - 0.75 * (((xx - w / 2) / (w / 2)) ** 2 + ((yy - h / 2) / (h / 2)) ** 2), 0.25, 1)


def fx_pelicula(c, t, seconds):
    w, h, sc = c["w"], c["h"], c["sc"]
    s = t * seconds
    rng = np.random.default_rng(int(s * 24))
    color = ease(span(t, 0.6, 0.92))
    jit = (rng.random() - 0.5) * 6 * sc * (1 - color)
    m = np.float32([[1.02, 0, -w * 0.01 + jit], [0, 1.02, -h * 0.01 + jit * 0.6]])
    sep = cv2.warpAffine(c["sepia"], m, (w, h), borderMode=cv2.BORDER_REFLECT101)
    col = cv2.warpAffine(c["photo"], m, (w, h), borderMode=cv2.BORDER_REFLECT101)
    out = cv2.addWeighted(sep, 1 - color, col, color, 0).astype(np.float32)
    flicker = 1 + (rng.random() - 0.5) * 0.18 * (1 - color)
    grain = rng.standard_normal((h, w)).astype(np.float32) * 14 * (1 - color * 0.7)
    out = out * flicker * (c["vignette"][..., None] * (1 - color) + color) + grain[..., None]
    for _ in range(int(3 * (1 - color))):   # rayas verticales
        x = int(rng.integers(0, w))
        cv2.line(out, (x, 0), (x + int(rng.integers(-8, 8)), h), (225, 230, 235), 1)
    out = np.clip(out, 0, 255).astype(np.uint8)
    # Bordes de la cinta con perforaciones que corren (se van al final).
    bw = int(w * 0.06 * (1 - color))
    if bw > 2:
        hole_h, gap = int(28 * sc), int(52 * sc)
        off = int(s * 400 * sc) % gap
        for x0 in (0, w - bw):
            out[:, x0:x0 + bw] = (12, 12, 12)
            for y in range(-gap + off, h, gap):
                cv2.rectangle(out, (x0 + bw // 4, y), (x0 + bw - bw // 4, y + hole_h), (220, 225, 230), -1, cv2.LINE_AA)
    return out


# ------------------------------------------------------------------ 11. tinta que se expande

def prep_tinta(c):
    w, h, rng = c["w"], c["h"], c["rng"]
    field = np.full((h, w), 1e9, np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    x0, y0, x1, y1 = c["box"]
    seeds = [((x0 + x1) / 2, (y0 + y1) / 2)] + [(rng.random() * w, rng.random() * h) for _ in range(5)]
    for i, (sx, sy) in enumerate(seeds):
        delay = 0.0 if i == 0 else 0.15 + 0.08 * i
        d = np.hypot(xx - sx, yy - sy) / max(w, h) + delay
        field = np.minimum(field, d)
    noise = cv2.resize(rng.random((h // 24 + 2, w // 24 + 2)).astype(np.float32), (w, h), interpolation=cv2.INTER_CUBIC)
    noise2 = cv2.resize(rng.random((h // 6 + 2, w // 6 + 2)).astype(np.float32), (w, h), interpolation=cv2.INTER_CUBIC)
    T = field + noise * 0.18 + noise2 * 0.05
    T = (T - T.min()) / max(1e-6, T.max() - T.min())
    c["T"] = T
    c["paper"] = paper(h, w, rng, (222, 232, 238), 8)
    g = cv2.cvtColor(c["photo"], cv2.COLOR_BGR2GRAY)
    c["ink"] = cv2.cvtColor(g, cv2.COLOR_GRAY2BGR).astype(np.float32) * np.array([0.55, 0.45, 0.4], np.float32)


def fx_tinta(c, t, seconds):
    T = c["T"]
    p = ease(span(t, 0.0, 0.8)) * 1.15
    reveal = np.clip((p - T) / 0.06, 0, 1)
    rim = np.clip(1 - np.abs(p - T - 0.03) / 0.03, 0, 1) * (reveal < 1)
    color = np.clip((p - T - 0.08) / 0.2, 0, 1)
    inside = c["ink"] * (1 - color[..., None]) + c["photo"].astype(np.float32) * color[..., None]
    out = c["paper"].astype(np.float32) * (1 - reveal[..., None]) + inside * reveal[..., None]
    out *= (1 - 0.6 * rim[..., None])
    return np.clip(out, 0, 255).astype(np.uint8)


# ------------------------------------------------------------------ 12. mosaico que se arma

def prep_mosaico(c):
    w, h, rng = c["w"], c["h"], c["rng"]
    cols = 8
    rows = max(3, round(cols * h / w))
    tw, th = w / cols, h / rows
    tiles = []
    for r in range(rows):
        for q in range(cols):
            x0, y0 = int(q * tw), int(r * th)
            x1, y1 = int((q + 1) * tw), int((r + 1) * th)
            ang = rng.uniform(0, 2 * math.pi)
            dist = rng.uniform(0.7, 1.3) * max(w, h)
            tiles.append({"box": (x0, y0, x1, y1), "from": (math.cos(ang) * dist, math.sin(ang) * dist),
                          "rot": rng.uniform(-120, 120), "delay": (q + r) / (cols + rows) * 0.35 + rng.uniform(0, 0.12)})
    c["tiles"] = tiles
    c["bg"] = paper(h, w, rng, (40, 48, 44), 6)


def fx_mosaico(c, t, seconds):
    w, h, sc = c["w"], c["h"], c["sc"]
    out = c["bg"].copy()
    photo = c["photo"]
    gapf = 1 - ease(span(t, 0.75, 0.95))
    g = max(0, int(3 * sc * gapf))
    for tile in c["tiles"]:
        x0, y0, x1, y1 = tile["box"]
        p = ease_back(span(t, tile["delay"], tile["delay"] + 0.32), 1.2)
        if p <= 0:
            continue
        piece = photo[y0 + g:y1 - g, x0 + g:x1 - g] if g else photo[y0:y1, x0:x1]
        if piece.size == 0:
            continue
        pw, ph = piece.shape[1], piece.shape[0]
        cx = (x0 + x1) / 2 + tile["from"][0] * (1 - p)
        cy = (y0 + y1) / 2 + tile["from"][1] * (1 - p)
        ang = tile["rot"] * (1 - p)
        sz = 0.6 + 0.4 * p
        quad = rotated_rect(cx, cy, pw * sz, ph * sz, ang)
        xs = [q[0] for q in quad]
        ys = [q[1] for q in quad]
        bx0, by0 = int(max(0, min(xs))), int(max(0, min(ys)))
        bx1, by1 = int(min(w, max(xs) + 1)), int(min(h, max(ys) + 1))
        if bx1 <= bx0 or by1 <= by0:
            continue
        local = [(qx - bx0, qy - by0) for qx, qy in quad]
        m = cv2.getPerspectiveTransform(np.float32([[0, 0], [pw, 0], [pw, ph], [0, ph]]), np.float32(local))
        img = cv2.warpPerspective(piece, m, (bx1 - bx0, by1 - by0))
        a = cv2.warpPerspective(np.ones((ph, pw), np.float32), m, (bx1 - bx0, by1 - by0))
        out[by0:by1, bx0:bx1] = over(out[by0:by1, bx0:bx1], img, a)
    return out


# ================================================================== cuando no hay la foto exacta

FACES = None


def face_box(photo):
    """La cara más grande (detector Haar que ya trae OpenCV, sin descargas)."""
    global FACES
    try:
        if FACES is None:
            import os
            base = getattr(getattr(cv2, "data", None), "haarcascades", "")
            path = os.environ.get("RECORDS_HAAR") or base + "haarcascade_frontalface_default.xml"
            FACES = cv2.CascadeClassifier(path) if os.path.isfile(path) else False
        if not FACES:
            return None
        g = cv2.equalizeHist(cv2.cvtColor(photo, cv2.COLOR_BGR2GRAY))
        k = 640 / max(g.shape)
        small = cv2.resize(g, (int(g.shape[1] * k), int(g.shape[0] * k)))
        found = FACES.detectMultiScale(small, 1.1, 5, minSize=(24, 24))
        if len(found):
            x, y, fw, fh = max(found, key=lambda f: f[2] * f[3])
            return [int(v / k) for v in (x, y, fw, fh)]
    except Exception:
        pass
    return None


def head_box(mask, w, h, photo=None):
    """Caja de la cabeza: la cara detectada (con pelo) o la parte alta del jugador."""
    f = face_box(photo) if photo is not None else None
    if f:
        x, y, fw, fh = f
        return max(0, int(x - fw * 0.18)), max(0, int(y - fh * 0.38)), min(w, int(x + fw * 1.18)), min(h, int(y + fh * 1.12))
    x0, y0, x1, y1 = subject_box(mask, w, h)
    H = max(1, y1 - y0)
    row = min(h - 1, y0 + max(4, int(0.07 * H)))
    xs = np.nonzero(mask[row] > 0.5)[0] if mask is not None else []
    if len(xs) > 3:
        hw = max(xs.max() - xs.min(), int(0.12 * H))
        cx = (xs.max() + xs.min()) / 2
    else:
        hw, cx = (x1 - x0) * 0.4, (x0 + x1) / 2
    hw = min(hw * 1.15, (x1 - x0) * 0.9)
    hh = min(hw * 1.3, 0.55 * H)
    return int(cx - hw * 0.6), int(y0), int(cx + hw * 0.6), int(y0 + hh)


def soft_head_alpha(c):
    """Alfa de la cabeza: la máscara dentro de la caja, con el cuello difuminado."""
    w, h = c["w"], c["h"]
    hx0, hy0, hx1, hy1 = c["head"]
    a = np.zeros((h, w), np.float32)
    ell = np.zeros((h, w), np.float32)
    cv2.ellipse(ell, ((hx0 + hx1) // 2, (hy0 + hy1) // 2), (max(2, (hx1 - hx0) // 2 + 4), max(2, (hy1 - hy0) // 2 + 6)), 0, 0, 360, 1.0, -1, cv2.LINE_AA)
    a = np.minimum(c["mask"], ell) if c["real_mask"] else ell
    return cv2.GaussianBlur(a, (0, 0), max(1.5, 2 * c["sc"]))


def clean_background(c):
    """La foto sin el jugador (hueco rellenado), para mover partes sin que se vean dobles."""
    photo, m = c["photo"], c["mask"]
    h, w = photo.shape[:2]
    k = 520 / max(h, w)
    small = cv2.resize(photo, (max(1, int(w * k)), max(1, int(h * k))), interpolation=cv2.INTER_AREA)
    hole = cv2.dilate((cv2.resize(m, small.shape[1::-1]) > 0.15).astype(np.uint8) * 255, np.ones((9, 9), np.uint8))
    filled = cv2.resize(cv2.inpaint(small, hole, 7, cv2.INPAINT_TELEA), (w, h), interpolation=cv2.INTER_CUBIC)
    a = cv2.GaussianBlur(cv2.resize(hole, (w, h)).astype(np.float32) / 255.0, (0, 0), 4)
    return over(photo, filled, a)


def place_scaled(dst, src, alpha, anchor, scale, angle, dest):
    """Pega src escalado/rotado alrededor de `anchor` (en src) llevándolo a `dest` (en dst)."""
    m = cv2.getRotationMatrix2D(anchor, angle, scale)
    m[0, 2] += dest[0] - anchor[0]
    m[1, 2] += dest[1] - anchor[1]
    H, W = dst.shape[:2]
    img = cv2.warpAffine(src, m, (W, H), flags=cv2.INTER_LINEAR)
    a = cv2.warpAffine(alpha, m, (W, H), flags=cv2.INTER_LINEAR)
    return over(dst, img, a), a


# ------------------------------------------------------------------ 13. cabezón

def make_room(c, S):
    """Si la cabeza agrandada S veces no cabe arriba, aleja la foto (fondo difuminado) para darle sitio."""
    w, h = c["w"], c["h"]
    hx0, hy0, hx1, hy1 = c["head"]
    hh = max(1, hy1 - hy0)
    g = min(1.0, 0.97 * h / (hh * S + h - hy1))
    if g >= 0.995:
        return
    m = np.float32([[g, 0, (1 - g) * w / 2], [0, g, (1 - g) * h]])
    bg = cv2.GaussianBlur(c["photo"], (0, 0), 24 * c["sc"])
    small = cv2.warpAffine(c["photo"], m, (w, h))
    inside = cv2.warpAffine(np.ones((h, w), np.float32), m, (w, h))
    c["photo"] = over(bg, small, inside)
    c["mask"] = cv2.warpAffine(c["mask"], m, (w, h))
    tr = lambda x, y: (int(x * g + (1 - g) * w / 2), int(y * g + (1 - g) * h))
    (a, b), (cc, d) = tr(hx0, hy0), tr(hx1, hy1)
    c["head"] = (a, b, cc, d)
    if c.get("face"):
        fx, fy, fw, fh = c["face"]
        x, y = tr(fx, fy)
        c["face"] = (x, y, int(fw * g), int(fh * g))


def prep_cabezon(c, S=1.75):
    c["face"] = face_box(c["photo"])
    c["head"] = head_box(c["mask"], c["w"], c["h"], c["photo"])
    make_room(c, S)
    c["S"] = S
    c["plate"] = clean_background(c) if c["real_mask"] else cv2.GaussianBlur(c["photo"], (0, 0), 3)
    c["head_a"] = soft_head_alpha(c)
    body = c["mask"].copy()
    hx0, hy0, hx1, hy1 = c["head"]
    body[:int(hy0 + (hy1 - hy0) * 0.8)] = 0
    c["body_a"] = cv2.GaussianBlur(body, (0, 0), 2) if c["real_mask"] else None


def fx_cabezon(c, t, seconds):
    s = t * seconds
    hx0, hy0, hx1, hy1 = c["head"]
    neck = ((hx0 + hx1) / 2, hy1)
    grow = ease_back(span(t, 0.05, 0.3), 2.2)
    scale = 1 + (c["S"] - 1) * grow
    wobble = math.sin(s * 2 * math.pi * 1.7) * 9 * (0.4 + 0.6 * math.exp(-2 * span(t, 0.3, 1)))
    bounce = abs(math.sin(s * 2 * math.pi * 1.7)) * 10 * c["sc"]
    out = (c["plate"] if c["real_mask"] else c["photo"]).copy()
    if c["body_a"] is not None:
        out = over(out, c["photo"], c["body_a"])
    out, _ = place_scaled(out, c["photo"], c["head_a"], neck, scale, wobble, (neck[0], neck[1] - bounce))
    return out


# ------------------------------------------------------------------ 14. habla (mandíbula con la voz)

def prep_habla(c):
    prep_cabezon(c, S=1.2)
    hx0, hy0, hx1, hy1 = c["head"]
    if c.get("face"):
        fx, fy, fw, fh = c["face"]
        c["mouth"] = (fx + fw / 2, fy + fh * 0.80, fw * 0.17, fh * 0.085, fy + fh * 1.05)
    else:
        hw, hh = hx1 - hx0, hy1 - hy0
        c["mouth"] = ((hx0 + hx1) / 2, hy0 + hh * 0.78, hw * 0.14, hh * 0.06, hy1)
    mx, my, mw, md, chin = c["mouth"]
    jaw = np.zeros_like(c["head_a"])
    cv2.ellipse(jaw, (int(mx), int(my)), (int(mw * 2.3), int(max(4, chin - my) * 1.1)), 0, 0, 180, 1.0, -1, cv2.LINE_AA)
    jaw = cv2.GaussianBlur(jaw, (0, 0), 2) * c["head_a"]
    c["jaw_a"] = jaw
    voice = str(c["options"].get("voice") or "")
    c["voice"] = [int(ch) / 9.0 for ch in voice if ch.isdigit()]


def fx_habla(c, t, seconds):
    s = t * seconds
    v = c["voice"]
    if v:
        i = min(len(v) - 1, int(s * 12))
        level = max(v[i], v[max(0, i - 1)] * 0.6)
    else:  # sin voz guardada: abre y cierra con ritmo de habla
        level = max(0.0, math.sin(s * 2 * math.pi * 3.1) * 0.6 + math.sin(s * 2 * math.pi * 4.7) * 0.4)
    hx0, hy0, hx1, hy1 = c["head"]
    neck = ((hx0 + hx1) / 2, hy1)
    scale = 1 + (c["S"] - 1) * ease_back(span(t, 0.0, 0.25), 1.8)
    tilt = math.sin(s * 2 * math.pi * 0.9) * 3
    mx, my, mw, md, chin = c["mouth"]
    drop = level * md
    w, h = c["w"], c["h"]
    # Cabeza con la boca abierta: hueco oscuro y la mandíbula bajada.
    head = c["photo"].copy()
    hole = np.zeros((h, w), np.float32)
    cv2.ellipse(hole, (int(mx), int(my + drop / 2)), (int(mw), max(1, int(drop / 2 + 1))), 0, 0, 360, 1.0, -1, cv2.LINE_AA)
    head = over(head, np.full_like(head, (40, 25, 85)), hole * min(1.0, level * 4))
    jaw_src = cv2.warpAffine(c["photo"], np.float32([[1, 0, 0], [0, 1, drop]]), (w, h), borderMode=cv2.BORDER_REPLICATE)
    jaw_a = cv2.warpAffine(c["jaw_a"], np.float32([[1, 0, 0], [0, 1, drop]]), (w, h))
    head = over(head, jaw_src, jaw_a)
    alpha = np.maximum(c["head_a"], jaw_a)
    out = (c["plate"] if c["real_mask"] else c["photo"]).copy()
    if c["body_a"] is not None:
        out = over(out, c["photo"], c["body_a"])
    out, _ = place_scaled(out, head, alpha, neck, scale, tilt, neck)
    return out


# ------------------------------------------------------------------ 15. símbolos de anime

EMOTIONS = {"feliz", "triste", "enojado", "sorpresa", "duda", "amor"}


def prep_anime(c):
    c["head"] = head_box(c["mask"], c["w"], c["h"], c["photo"])
    e = str(c["options"].get("emotion") or "sorpresa")
    c["emotion"] = e if e in EMOTIONS else "sorpresa"
    w, h = c["w"], c["h"]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    hx0, hy0, hx1, hy1 = c["head"]
    d = np.hypot((xx - (hx0 + hx1) / 2) / w, (yy - (hy0 + hy1) / 2) / h)
    c["vig"] = np.clip(d * 1.6, 0, 1)
    c["parts"] = [(c["rng"].random(), c["rng"].random(), c["rng"].random()) for _ in range(14)]


def star(frame, cx, cy, r, color, k=4, inner=0.35, ang=0.0, thick=-1):
    pts = []
    for i in range(k * 2):
        rr = r if i % 2 == 0 else r * inner
        a = ang + math.pi * i / k
        pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    cv2.fillPoly(frame, [np.int32(pts)], color, cv2.LINE_AA) if thick < 0 else cv2.polylines(frame, [np.int32(pts)], True, color, thick, cv2.LINE_AA)


def heart(frame, cx, cy, r, color):
    tt = np.linspace(0, 2 * math.pi, 40)
    xs = 16 * np.sin(tt) ** 3
    ys = -(13 * np.cos(tt) - 5 * np.cos(2 * tt) - 2 * np.cos(3 * tt) - np.cos(4 * tt))
    pts = np.stack([cx + xs * r / 17, cy + ys * r / 17], -1)
    cv2.fillPoly(frame, [np.int32(pts)], color, cv2.LINE_AA)


def fx_anime(c, t, seconds):
    w, h, sc = c["w"], c["h"], c["sc"]
    s = t * seconds
    hx0, hy0, hx1, hy1 = c["head"]
    hw, hh = hx1 - hx0, hy1 - hy0
    cx, cy = (hx0 + hx1) / 2, (hy0 + hy1) / 2
    z = 1.0 + 0.08 * ease(t)
    out = zoom(c["photo"], z, cx / w, cy / h).copy()
    e = c["emotion"]
    pop = ease_back(span(t, 0.08, 0.28), 2.0)
    tint = {"triste": (120, 60, 20), "enojado": (20, 20, 160), "sorpresa": (230, 230, 230), "duda": (90, 90, 90),
            "feliz": (120, 220, 255), "amor": (170, 120, 255)}[e]
    out = over(out, np.full_like(out, tint), c["vig"] * 0.35 * ease(span(t, 0.0, 0.3)))
    # La cabeza queda en el mismo sitio aunque haya zoom.
    hcx, hcy = (cx - w / 2) * z + w / 2, (cy - h / 2) * z + h / 2
    hw2, hh2 = hw * z, hh * z
    R = max(14, hw2 * 0.22) * max(0.01, pop)
    if e == "enojado":   # vena de enfado que late
        beat = 1 + 0.15 * math.sin(s * 2 * math.pi * 2.5)
        x, y, r = int(hcx + hw2 * 0.45), int(hcy - hh2 * 0.45), R * beat
        for ang in (45, 135, 225, 315):
            a = math.radians(ang)
            p1 = (int(x + math.cos(a) * r * 0.25), int(y + math.sin(a) * r * 0.25))
            p2 = (int(x + math.cos(a) * r), int(y + math.sin(a) * r))
            cv2.line(out, p1, p2, (30, 30, 220), max(3, int(r * 0.28)), cv2.LINE_AA)
    elif e == "triste":  # lágrimas en cascada y nubecita gris
        for side in (-1, 1):
            x = int(hcx + side * hw2 * 0.2)
            y0 = int(hcy + hh2 * 0.05)
            L = int(hh2 * 0.9 * span(t, 0.15, 0.5))
            for k in range(3):
                off = int(((s * 220 * sc + k * 40) % 120) * sc)
                cv2.line(out, (x + side * k * 6, y0 + off // 3), (x + side * k * 6, y0 + L), (230, 160, 70), max(3, int(6 * sc)), cv2.LINE_AA)
        for i in range(6):
            x = int(hcx - hw2 * 0.4 + i * hw2 * 0.16)
            cv2.line(out, (x, int(hcy - hh2 * 0.9)), (x, int(hcy - hh2 * (0.9 - 0.35 * pop))), (120, 90, 60), max(2, int(4 * sc)), cv2.LINE_AA)
    elif e == "sorpresa":  # ¡! y líneas de impacto alrededor
        for i in range(12):
            a = i * math.pi / 6 + 0.2
            r0, r1 = hw2 * 0.85, hw2 * (0.85 + 0.45 * pop)
            cv2.line(out, (int(hcx + math.cos(a) * r0), int(hcy + math.sin(a) * r0)), (int(hcx + math.cos(a) * r1), int(hcy + math.sin(a) * r1)), (255, 255, 255), max(3, int(7 * sc)), cv2.LINE_AA)
        text(out, "!", (int(hcx + hw2 * 0.55), int(hcy - hh2 * 0.4)), 3.2 * sc * max(0.01, pop), (40, 40, 230), max(3, int(10 * sc)))
    elif e == "duda":  # ? y gota de sudor que resbala
        text(out, "?", (int(hcx + hw2 * 0.5), int(hcy - hh2 * 0.35)), 3.0 * sc * max(0.01, pop), (255, 255, 255), max(3, int(10 * sc)))
        dy = int(span(t, 0.3, 0.9) * hh2 * 0.3)
        x, y, r = int(hcx - hw2 * 0.5), int(hcy - hh2 * 0.3 + dy), max(6, int(R * 0.45))
        cv2.circle(out, (x, y), r, (250, 200, 140), -1, cv2.LINE_AA)
        cv2.fillPoly(out, [np.int32([(x - r, y), (x + r, y), (x, y - int(r * 2.3))])], (250, 200, 140), cv2.LINE_AA)
    elif e in ("feliz", "amor"):
        for i, (a, b, k) in enumerate(c["parts"]):
            ph = span(t, 0.1 + 0.04 * i, 0.5 + 0.04 * i)
            if ph <= 0:
                continue
            ang = a * 2 * math.pi
            dist = hw2 * (0.7 + 0.6 * ph)
            x = hcx + math.cos(ang) * dist
            y = hcy + math.sin(ang) * dist * 0.8 - ph * hh2 * 0.4
            r = max(6, hw2 * (0.08 + 0.06 * k)) * (1 - 0.3 * ph)
            if e == "amor":
                heart(out, x, y, r, (90, 60, 240))
            else:
                star(out, x, y, r, (80, 230, 255), ang=s * 2 + i)
        if e == "feliz":  # mejillas sonrojadas
            blush = np.zeros(out.shape[:2], np.float32)
            for side in (-1, 1):
                cv2.ellipse(blush, (int(hcx + side * hw2 * 0.25), int(hcy + hh2 * 0.12)), (max(2, int(hw2 * 0.12)), max(2, int(hh2 * 0.05))), 0, 0, 360, 1.0, -1, cv2.LINE_AA)
            out = over(out, np.full_like(out, (130, 110, 255)), cv2.GaussianBlur(blush, (0, 0), 6 * sc) * 0.55 * pop)
    return out


# ------------------------------------------------------------------ 16. silueta misteriosa

def fx_misterio(c, t, seconds):
    w, h, sc = c["w"], c["h"], c["sc"]
    reveal = ease(span(t, 0.55, 0.7))
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    bg = np.clip(255 - np.hypot(xx / w - 0.5, yy / h - 0.5) * 300, 40, 255)
    stage = np.stack([bg * 0.95, bg * 0.75, bg * 0.25], -1).astype(np.uint8)
    sil = over(stage, np.full_like(stage, (18, 18, 22)), c["mask"])
    wob = 1 + 0.02 * math.sin(t * seconds * 5)
    if reveal < 1:
        q = sil.copy()
        text(q, "?", (int(w * 0.72), int(h * 0.42)), 6.0 * sc * wob * min(1.0, span(t, 0.05, 0.2) * 1.2), (20, 20, 20), max(4, int(16 * sc)))
    else:
        q = sil
    out = cv2.addWeighted(q, 1 - reveal, zoom(c["photo"], 1 + 0.05 * ease(span(t, 0.6, 1))), reveal, 0)
    flash = max(0.0, 1 - abs(t - 0.6) / 0.05) * 0.8
    return cv2.addWeighted(out, 1 - flash, np.full_like(out, 255), flash, 0) if flash > 0.01 else out


# ================================================================== estilos de dibujo (OpenCV)

def halftone(gray, cell, sc):
    h, w = gray.shape
    dots = np.full((h, w), 255, np.uint8)
    for y in range(0, h, cell):
        for x in range(0, w, cell):
            v = gray[y:y + cell, x:x + cell].mean() / 255.0
            r = int((1 - v) * cell * 0.62)
            if r > 0:
                cv2.circle(dots, (x + cell // 2, y + cell // 2), r, 0, -1, cv2.LINE_AA)
    return dots


def prep_comic(c):
    p, sc = c["photo"], c["sc"]
    small = cv2.resize(p, (p.shape[1] // 2, p.shape[0] // 2), interpolation=cv2.INTER_AREA)
    smooth = cv2.bilateralFilter(small, 9, 60, 60)
    q = (smooth // 48) * 48 + 24
    hsv = cv2.cvtColor(q.astype(np.uint8), cv2.COLOR_BGR2HSV).astype(np.float32)
    hsv[..., 1] = np.clip(hsv[..., 1] * 1.5, 0, 255)
    q = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2BGR)
    g = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
    edges = cv2.adaptiveThreshold(cv2.medianBlur(g, 7), 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY, 9, 4)
    dots = halftone(g, max(6, int(8 * sc / 2)), sc)
    shade = cv2.cvtColor(np.minimum(edges, np.where(g < 110, dots, 255).astype(np.uint8)), cv2.COLOR_GRAY2BGR).astype(np.float32) / 255.0
    art = (q.astype(np.float32) * shade).astype(np.uint8)
    c["art"] = cv2.resize(art, (c["w"], c["h"]), interpolation=cv2.INTER_NEAREST)
    c["word"] = c["rng"].choice(["POW!", "BOOM!", "ZAS!", "WOW!"])


def fx_comic(c, t, seconds):
    w, h, sc = c["w"], c["h"], c["sc"]
    mix = ease(span(t, 0.0, 0.18))
    shake = math.sin(t * seconds * 40) * 6 * sc * max(0.0, 1 - span(t, 0.25, 0.4) * 2) * (t > 0.25)
    art = zoom(c["art"], 1 + 0.05 * ease(t), 0.5 + shake / w, 0.5)
    out = cv2.addWeighted(c["photo"], 1 - mix, art, mix, 0)
    pop = ease_back(span(t, 0.25, 0.4), 2.2) * (1 - ease(span(t, 0.8, 0.95)))
    if pop > 0.02:
        cx, cy, r = int(w * 0.78), int(h * 0.22), int(min(w, h) * 0.17 * pop)
        star(out, cx, cy, r * 1.15, (0, 0, 0), k=12, inner=0.7, ang=0.1)
        star(out, cx, cy, r, (40, 230, 255), k=12, inner=0.7, ang=0.1)
        (tw, th), _ = cv2.getTextSize(c["word"], cv2.FONT_HERSHEY_TRIPLEX, 1, 3)
        k = r * 1.2 / max(1, tw)
        cv2.putText(out, c["word"], (int(cx - tw * k / 2), int(cy + th * k / 2)), cv2.FONT_HERSHEY_TRIPLEX, k, (30, 30, 220), max(2, int(5 * k)), cv2.LINE_AA)
    bw = int(10 * sc * mix)
    if bw:
        cv2.rectangle(out, (0, 0), (w - 1, h - 1), (0, 0, 0), bw)
    return out


def prep_popart(c):
    p = c["photo"]
    w, h = c["w"], c["h"]
    tw, th = w // 2, h // 2
    g = cv2.cvtColor(cv2.resize(p, (tw, th), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
    g = cv2.equalizeHist(cv2.GaussianBlur(g, (5, 5), 0))
    palettes = [[(80, 20, 230), (0, 220, 255), (255, 240, 240)], [(200, 60, 20), (40, 200, 120), (180, 255, 255)],
                [(130, 0, 120), (0, 140, 255), (220, 250, 120)], [(20, 20, 20), (230, 60, 255), (60, 255, 200)]]
    tiles = []
    for pal in palettes:
        idx = np.digitize(g, [85, 170])
        tile = np.array(pal, np.uint8)[idx]
        tiles.append(tile)
    c["tiles"] = tiles
    c["tw"], c["th"] = tw, th


def fx_popart(c, t, seconds):
    w, h, sc = c["w"], c["h"], c["sc"]
    out = np.full((h, w, 3), 245, np.uint8)
    tw, th = c["tw"], c["th"]
    for i, tile in enumerate(c["tiles"]):
        p = ease_back(span(t, 0.05 + i * 0.1, 0.25 + i * 0.1), 1.6)
        if p <= 0:
            continue
        x0, y0 = (i % 2) * tw, (i // 2) * th
        sz = max(0.01, p)
        tile2 = cv2.resize(tile, (max(2, int(tw * sz)), max(2, int(th * sz))))
        paste(out, tile2, np.ones(tile2.shape[:2], np.float32), int(x0 + (tw - tile2.shape[1]) / 2), int(y0 + (th - tile2.shape[0]) / 2))
    g = max(2, int(6 * sc))
    cv2.line(out, (tw, 0), (tw, h), (20, 20, 20), g)
    cv2.line(out, (0, th), (w, th), (20, 20, 20), g)
    return zoom(out, 1 + 0.04 * ease(t))


def prep_acuarela(c):
    p = c["photo"]
    small = cv2.resize(p, (p.shape[1] // 2, p.shape[0] // 2), interpolation=cv2.INTER_AREA)
    art = cv2.stylization(small, sigma_s=60, sigma_r=0.45)
    art = cv2.resize(art, (c["w"], c["h"]), interpolation=cv2.INTER_CUBIC)
    c["paper"] = paper(c["h"], c["w"], c["rng"], (232, 240, 244), 7)
    c["art"] = cv2.addWeighted(art, 0.85, c["paper"], 0.15, 0)
    prep_tinta(c)


def fx_acuarela(c, t, seconds):
    T = c["T"]
    p = ease(span(t, 0.0, 0.85)) * 1.2
    wet = np.clip((p - T) / 0.12, 0, 1)
    wet = cv2.GaussianBlur(wet, (0, 0), 3)
    rim = np.clip(1 - np.abs(p - T - 0.05) / 0.05, 0, 1) * (wet < 0.98)
    art = c["art"].astype(np.float32) * (1 - 0.25 * rim[..., None])
    out = c["paper"].astype(np.float32) * (1 - wet[..., None]) + art * wet[..., None]
    return np.clip(out, 0, 255).astype(np.uint8)


def prep_boceto(c):
    p = c["photo"]
    gray, color = cv2.pencilSketch(p, sigma_s=50, sigma_r=0.07, shade_factor=0.05)
    c["sketch"] = cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)
    c["tinted"] = color
    c["paper"] = paper(c["h"], c["w"], c["rng"], (236, 240, 242), 6)
    w, h = c["w"], c["h"]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    noise = cv2.resize(c["rng"].random((h // 10 + 2, w // 10 + 2)).astype(np.float32), (w, h))
    c["T"] = (xx / w * 0.75 + yy / h * 0.25) * 0.85 + noise * 0.15


def fx_boceto(c, t, seconds):
    p = ease(span(t, 0.0, 0.7)) * 1.15
    a = np.clip((p - c["T"]) / 0.08, 0, 1)
    sk = np.minimum(c["sketch"], c["paper"])
    out = over(c["paper"], sk, a)
    col = ease(span(t, 0.75, 1.0)) * 0.65
    return cv2.addWeighted(out, 1 - col, c["tinted"], col, 0) if col > 0 else out


# ================================================================== animaciones dibujadas

def prep_confeti(c):
    rng, w, h = c["rng"], c["w"], c["h"]
    colors = [(60, 60, 235), (40, 210, 255), (80, 200, 60), (230, 140, 40), (200, 60, 200), (250, 250, 250)]
    c["bits"] = [{"x": rng.uniform(0, 1), "side": rng.choice([-1, 1]), "vx": rng.uniform(0.15, 0.6), "vy": rng.uniform(0.9, 1.6),
                  "rot": rng.uniform(0, 360), "spin": rng.uniform(-720, 720), "col": colors[int(rng.integers(0, len(colors)))],
                  "size": rng.uniform(0.6, 1.4), "delay": rng.uniform(0, 0.25) if i < 120 else rng.uniform(0.45, 0.6), "sway": rng.uniform(0, 6.28)} for i in range(200)]


def fx_confeti(c, t, seconds):
    w, h, sc = c["w"], c["h"], c["sc"]
    out = zoom(c["photo"], 1 + 0.05 * ease(t)).copy()
    for b in c["bits"]:
        tt = (t - b["delay"]) * seconds
        if tt <= 0:
            continue
        # Sale disparado desde una esquina de abajo y cae despacio.
        x0 = 0 if b["side"] < 0 else w
        x = x0 - b["side"] * (b["vx"] * w * min(tt, 1.0) + b["x"] * w * 0.4 * min(1.0, tt)) + math.sin(tt * 3 + b["sway"]) * 20 * sc
        up = min(tt, 0.5)                       # sube medio segundo y luego cae flotando
        y = h - b["vy"] * h * 0.95 * (up * 2 - up * up * 2) + max(0.0, tt - 0.5) * h * 0.11 * b["size"]
        if y > h + 40 or x < -40 or x > w + 40:
            continue
        s = 9 * sc * b["size"]
        flip = abs(math.cos(math.radians(b["rot"] + b["spin"] * tt)))
        quad = rotated_rect(x, y, s * 1.6, s * max(0.15, flip), b["rot"] + b["spin"] * tt)
        cv2.fillPoly(out, [np.int32(quad)], b["col"], cv2.LINE_AA)
    return out


def prep_fuego(c):
    rng, w, h = c["rng"], c["w"], c["h"]
    # Ruido suave en dos escalas, más alto que ancho para que las llamas se estiren hacia arriba.
    c["n1"] = cv2.GaussianBlur(rng.random((96, 48)).astype(np.float32), (0, 0), 2.2)
    c["n2"] = cv2.GaussianBlur(rng.random((96, 96)).astype(np.float32), (0, 0), 1.4)
    for k in ("n1", "n2"):
        n = c[k]
        c[k] = (n - n.min()) / max(1e-6, n.max() - n.min())
    c["embers"] = [(rng.random(), rng.random(), rng.uniform(0.4, 1)) for _ in range(60)]
    lut = np.zeros((256, 3), np.float32)
    for i in range(256):
        v = i / 255
        lut[i] = (min(1, max(0, v * 3 - 2)) * 255, min(1, max(0, v * 2.2 - 0.7)) * 255, min(1, v * 2.2) * 255)
    c["lut"] = lut


def fx_fuego(c, t, seconds):
    w, h, sc = c["w"], c["h"], c["sc"]
    s = t * seconds
    out = zoom(c["photo"], 1 + 0.06 * ease(t)).astype(np.float32) * np.array([0.82, 0.92, 1.1], np.float32)
    lw, lh = 64, 48
    n1 = np.roll(c["n1"], int(s * 60) % 96, axis=0)
    n2 = np.roll(c["n2"], int(s * 110) % 96, axis=0)
    n1 = cv2.resize(n1, (lw, lh * 2))[:lh]
    n2 = cv2.resize(n2, (lw, lh * 2))[:lh]
    yy = np.linspace(0, 1, lh, dtype=np.float32)[:, None]          # 0 arriba, 1 abajo
    rise = ease(span(t, 0.0, 0.25)) * (1 - 0.6 * ease(span(t, 0.85, 1)))
    reach = 0.25 + 0.3 * rise                                         # hasta dónde suben las llamas
    base = np.clip((yy - (1 - reach)) / reach, 0, 1)
    tongues = n1 * 0.65 + n2 * 0.35
    heat = np.clip((base - (1 - tongues) * 0.95) * 2.0, 0, 1) * 0.82 * rise
    heat = cv2.GaussianBlur(cv2.resize(heat, (w, h), interpolation=cv2.INTER_CUBIC), (0, 0), 2 * sc)
    col = c["lut"][np.clip(heat * 255, 0, 255).astype(np.uint8)]
    a = np.clip(heat * 1.6, 0, 1)[..., None]
    out = out * (1 - a) + col * a
    glowk = cv2.GaussianBlur(heat, (0, 0), 30 * sc)[..., None]
    out += np.array([20, 90, 200], np.float32) * glowk * 0.5
    for i, (ex, ey, k) in enumerate(c["embers"]):
        y = h - ((ey + s * 0.22 * k) % 1.0) * h * (0.4 + 0.5 * rise)
        x = ex * w + math.sin(s * 2 + i) * 15 * sc
        cv2.circle(out, (int(x), int(y)), max(1, int(3 * sc * k)), (80, 190, 255), -1, cv2.LINE_AA)
    return np.clip(out, 0, 255).astype(np.uint8)


def bolt(rng, x0, y0, x1, y1, rough, depth=5):
    pts = [(x0, y0), (x1, y1)]
    for _ in range(depth):
        new = [pts[0]]
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            mx, my = (ax + bx) / 2, (ay + by) / 2
            L = math.hypot(bx - ax, by - ay)
            mx += rng.uniform(-1, 1) * L * rough
            new += [(mx, my), (bx, by)]
        pts = new
    return np.int32(pts)


def prep_rayos(c):
    m = (c["mask"] > 0.5).astype(np.uint8)
    edge = cv2.morphologyEx(m, cv2.MORPH_GRADIENT, np.ones((5, 5), np.uint8)).astype(np.float32)
    c["edge"] = cv2.GaussianBlur(edge, (0, 0), 4 * c["sc"]) * 3 if c["real_mask"] else None
    c["hits"] = [0.12, 0.34, 0.52, 0.71, 0.88]


def fx_rayos(c, t, seconds):
    w, h, sc = c["w"], c["h"], c["sc"]
    s = t * seconds
    dark = ease(span(t, 0.0, 0.15)) * (1 - ease(span(t, 0.9, 1)))
    out = zoom(c["photo"], 1 + 0.05 * ease(t)).astype(np.float32) * (1 - 0.45 * dark) * np.array([1.1, 0.95, 0.85], np.float32)
    glow_layer = np.zeros((h, w), np.float32)
    flash = 0.0
    for i, hit in enumerate(c["hits"]):
        d = t - hit
        if 0 <= d < 0.06:
            rng = np.random.default_rng(i * 31 + 5)
            x0 = rng.uniform(0.1, 0.9) * w
            x1 = x0 + rng.uniform(-0.25, 0.25) * w
            pts = bolt(rng, x0, 0, x1, h * rng.uniform(0.5, 0.95), 0.25)
            cv2.polylines(glow_layer, [pts], False, 1.0, max(2, int(5 * sc)), cv2.LINE_AA)
            br = bolt(rng, *pts[len(pts) // 2], pts[len(pts) // 2][0] + rng.uniform(-0.2, 0.2) * w, h * 0.9, 0.3, 4)
            cv2.polylines(glow_layer, [br], False, 0.7, max(1, int(3 * sc)), cv2.LINE_AA)
            flash = max(flash, 0.5 * (1 - d / 0.06))
    halo = cv2.GaussianBlur(glow_layer, (0, 0), 10 * sc) * 2.2 + glow_layer
    if c["edge"] is not None:
        halo += c["edge"] * dark * (0.6 + 0.4 * math.sin(s * 30))
    blue = np.array([255, 220, 160], np.float32)
    out = out + halo[..., None] * blue
    out = out * (1 - flash) + 255 * flash
    return np.clip(out, 0, 255).astype(np.uint8)
