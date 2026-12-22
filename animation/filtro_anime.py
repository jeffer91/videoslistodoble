"""Motor 3 · Foto real → ilustración de estilo anime, solo con OpenCV (sin modelos ni internet).

Colores planos con sombras marcadas, contorno de tinta y luz viva. Cambia el estilo de la
foto; no inventa ni altera a la persona, su cara, su ropa ni el lugar.
"""
import cv2
import numpy as np


def _leer(ruta):
    # imdecode: en Windows cv2.imread no abre rutas con tildes o eñes.
    imagen = cv2.imdecode(np.fromfile(ruta, dtype=np.uint8), cv2.IMREAD_COLOR)
    if imagen is None:
        raise ValueError("No se pudo leer la foto")
    return imagen


def _escribir(ruta, imagen):
    ok, datos = cv2.imencode(".png", imagen, [cv2.IMWRITE_PNG_COMPRESSION, 3])
    if not ok:
        raise ValueError("No se pudo guardar la ilustración")
    datos.tofile(ruta)


def convertir(imagen, lado=1920):
    alto, ancho = imagen.shape[:2]
    escala = 1280 / max(alto, ancho)
    base = cv2.resize(imagen, (max(2, round(ancho * escala)), max(2, round(alto * escala))),
                      interpolation=cv2.INTER_AREA if escala < 1 else cv2.INTER_CUBIC)
    # 1. Superficies lisas: se borra la textura y se conservan los bordes.
    lisa = cv2.pyrMeanShiftFiltering(base, 12, 26, maxLevel=1)
    for _ in range(3):
        lisa = cv2.bilateralFilter(lisa, 9, 34, 9)
    # 2. Sombras en escalones suaves (cel shading) y color más vivo.
    lab = cv2.cvtColor(lisa, cv2.COLOR_BGR2LAB)
    luz = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(6, 6)).apply(lab[:, :, 0])
    x = np.arange(256, dtype=np.float32) / 255.0
    niveles = 7.0
    escalon = (np.floor(x * niveles) + 1 / (1 + np.exp(-(x * niveles % 1 - 0.5) * 16))) / niveles
    curva = np.clip((0.35 * x + 0.65 * escalon) ** 0.88 * 255, 0, 255).astype(np.uint8)
    lab[:, :, 0] = cv2.LUT(luz, curva)
    color = cv2.cvtColor(lab, cv2.COLOR_LAB2BGR)
    hsv = cv2.cvtColor(color, cv2.COLOR_BGR2HSV)
    hsv[:, :, 1] = cv2.LUT(hsv[:, :, 1], np.clip(np.arange(256) * 1.35, 0, 255).astype(np.uint8))
    color = cv2.cvtColor(hsv, cv2.COLOR_HSV2BGR)
    # 3. Tinta: diferencia de gaussianas, sin motas sueltas.
    gris = cv2.cvtColor(lisa, cv2.COLOR_BGR2GRAY).astype(np.float32)
    dog = cv2.GaussianBlur(gris, (0, 0), 1.0) - 0.98 * cv2.GaussianBlur(gris, (0, 0), 2.2)
    linea = np.where(dog > 0.4, 1.0, 1.0 + np.tanh((dog - 0.4) * 0.42))
    mascara = (linea < 0.72).astype(np.uint8)
    n, etiquetas, datos, _ = cv2.connectedComponentsWithStats(mascara, connectivity=8)
    grandes = np.zeros(n, np.uint8)
    grandes[1:] = datos[1:, cv2.CC_STAT_AREA] > 40
    cerca = cv2.dilate(grandes[etiquetas], np.ones((3, 3), np.uint8))
    linea = np.where(cerca > 0, linea, 1.0)
    linea = cv2.GaussianBlur(linea.astype(np.float32), (0, 0), 0.6)[:, :, None]
    tinta = np.array([38, 20, 24], np.float32)
    salida = color.astype(np.float32) * linea + tinta * (1 - linea)
    # 4. Resplandor de las luces.
    brillo = cv2.GaussianBlur(np.clip(salida - 165, 0, 255), (0, 0), 16)
    salida = np.clip(salida + brillo * 0.55, 0, 255).astype(np.uint8)
    final = lado / max(salida.shape[:2])
    return cv2.resize(salida, None, fx=final, fy=final, interpolation=cv2.INTER_CUBIC)


def render(origen, destino):
    _escribir(destino, convertir(_leer(origen)))
