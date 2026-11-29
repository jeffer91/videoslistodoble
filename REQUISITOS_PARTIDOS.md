# ⚽ Partidos · lives de análisis post-partido

Sección aparte del menú, con sus propios proyectos (`<raíz>/Partidos/<id>/partido.json`). Es para hacer **lives en YouTube después del partido**. No usa guion: la guía es la chuleta de momentos clave.

## Decisiones del usuario
- **Sección aparte** («⚽ Partidos»), no un tipo de proyecto de Videos largos directos.
- **Sin guion.** La estructura sale de los **momentos clave** (cada gol o expulsión), y siempre hay **Previa** y **Conclusión**.
- **Colores** de cada equipo: los pone el usuario en el formato (`COLOR:` en hexadecimal).
- **Cancha:** número y apellido. Vistas de cancha completa o media cancha, uno o los dos equipos. Herramientas de líneas, zonas, balón y resaltar.
- **Lives después del partido.** Webcam y micrófono **USB** en el PC. El chat se ve **siempre** que esté disponible.
- **Incluido:**
  - todo lo recomendado: filtro del chat, vista previa y al aire, ⭐ marcar momento, reconexión, datos del live automáticos con «no es para niños», escudos y datos del partido, silenciar micrófono;
  - estadísticas, notas 1–10, votación «!mvp» del chat, música y sonidos de donación gratis, logo y rótulo, banner de patrocinador, miniatura automática y overlay propio en PNG.
- **No se incluye:** imágenes o clips de la transmisión del partido, por los derechos de autor (YouTube corta el live).

## Fases
1. **Datos del partido (v0.23, hecho).** Proyectos, formatos para la IA, pegar, revisión con avisos, formaciones dibujadas con deslizador de minuto, marcador, momentos clave, eventos, estadísticas y escudos compartidos por equipo.
2. **Estudio en vivo sin transmitir:**
   - cámara y micrófono USB (con nivel, silencio y su tecla);
   - vista previa y «al aire», escenas (Empezamos en…, Previa, Solo yo, Descanso, Final);
   - marcador y tarjetas de evento desde la chuleta, ⭐ marcar momento y grabación local;
   - overlay (logo, rótulo, PNG propio) y banner de patrocinador.
3. **Cancha táctica y figuras:**
   - jugadores arrastrables, balón, líneas (pase, desmarque, línea defensiva), zonas, resaltar, media cancha, uno o los dos equipos, minuto del bloque y jugadas preparadas;
   - «Yo + jugador» con etiquetas y biblioteca de jugadores;
   - escena de estadísticas y notas de jugadores.
4. **YouTube:**
   - crear el live con `liveBroadcasts.insert` (título, descripción y miniatura automáticos, `selfDeclaredMadeForKids`), la clave reutilizable con `liveStreams.insert` y unirlos con `liveBroadcasts.bind`;
   - envío RTMPS con FFmpeg (codificador de la tarjeta gráfica si existe; 1080p30 o 720p30 según la subida);
   - empezar y terminar (`transition` con la señal activa), salud de la señal y reconexión;
   - reutiliza el OAuth de escritorio que ya guarda la app;
   - guía para pasar el proyecto de Google Cloud a «En producción», porque en «Prueba» el permiso caduca a los 7 días.
5. **Chat:**
   - siempre en pantalla, leído con el intervalo que pide YouTube;
   - filtro de palabras y links, 🙈 para ocultar y destacar un comentario;
   - Super Chats con sonido;
   - votación «!mvp 10» con conteo en vivo.
6. **Música y miniatura:** música gratis (generada) para la cuenta atrás y el descanso, y miniatura automática con escudos, resultado y foto.

## Fase 1 · cómo funciona
- `backend/match-data.cjs` (puro, probado en `tests/match.test.cjs`):
  - **lectura de los formatos:** tolera negritas de Markdown, viñetas, acentos y separadores `· | - —`; `45+2'` vale 45,02 para ordenar; los equipos se reconocen por nombre parcial y los jugadores por dorsal o por nombre;
  - **avisos:** 11 titulares, dorsales repetidos, formación que suma 10, color, cambios imposibles, FINAL distinto a los goles;
  - **datos derivados:** `onField` (cambios y expulsiones; quien entra ocupa el sitio de quien sale), `positions` (cada línea de la formación de izquierda a derecha según ataca el equipo), `keyMoments` y `scoreline` (el autogol suma al rival).
- `backend/match.cjs`:
  - proyectos;
  - IPC `match:call`: `list`, `create`, `get`, `save`, `delete`, `format`, `paste`, `crest.paste` y `crest.pick`;
  - escudos en `Recursos/Partidos/Escudos/<equipo>.png` (256 px con transparencia), servidos por `records://direct/crest/…`.
- `renderer/match.js` y `match.css`: vista `#match-view`, con su propio botón en el menú y su propia entrada y salida, sin tocar las otras secciones. La cancha es SVG de 105 × 68 m; el visitante va reflejado.
