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
2. **Estudio en vivo sin transmitir (v0.24, hecho):**
   - cámara y micrófono USB (con nivel, silencio y su tecla);
   - vista previa y «al aire», escenas (Empezamos en…, Previa, Solo yo, Descanso, Final);
   - marcador y tarjetas de evento desde la chuleta, ⭐ marcar momento y grabación local;
   - overlay (logo, rótulo, PNG propio) y banner de patrocinador.
3. **Cancha táctica y figuras (v0.25, hecho):**
   - jugadores arrastrables, balón, líneas (pase, desmarque, línea defensiva), zonas, resaltar, media cancha, uno o los dos equipos, minuto del bloque y jugadas preparadas;
   - «Yo + jugador» con etiquetas y biblioteca de jugadores;
   - escena de estadísticas y notas de jugadores.
4. **YouTube (v0.26, hecho):**
   - crear el live con `liveBroadcasts.insert` (título, descripción y miniatura automáticos, `selfDeclaredMadeForKids`), la clave reutilizable con `liveStreams.insert` y unirlos con `liveBroadcasts.bind`;
   - envío RTMPS con FFmpeg (codificador de la tarjeta gráfica si existe; 1080p30 o 720p30 según la subida);
   - empezar y terminar (`transition` con la señal activa), salud de la señal y reconexión;
   - reutiliza el OAuth de escritorio que ya guarda la app;
   - guía para pasar el proyecto de Google Cloud a «En producción», porque en «Prueba» el permiso caduca a los 7 días.
5. **Chat (v0.34, hecho):**
   - siempre en pantalla, leído con el intervalo que pide YouTube;
   - filtro de palabras y links, 🙈 para ocultar y destacar un comentario;
   - Super Chats con sonido;
   - votación «!mvp 10» con conteo en vivo.
6. **Música y miniatura (v0.34, hecho):** música gratis (generada) para la cuenta atrás y el descanso, y miniatura automática con escudos, resultado y foto.

## Fases 5 y 6 · cómo funciona
- **Chat (`yt.chat`):** `liveChat/messages` con el `pageToken` y esperando lo que marca `pollingIntervalMillis` (mínimo 2 s). Normaliza autor, mensaje, dueño/moderador/miembro, Super Chat y Super Sticker (importe y nivel) y nuevos miembros.
  - Si transmites con OBS u otro programa: «🔗 Leer chat» con el enlace del live (`videos.list` → `activeLiveChatId`).
  - En pantalla: los últimos 5 mensajes permitidos (fuera las escenas de pizarra, estadísticas y notas). Filtro de links y de palabras; los del canal y moderadores pasan siempre. 🙈 oculta, ⭐ destaca 12 s en grande.
  - Super Chats y miembros: banner de 8 s con el color de su nivel y sonido de donación (normal, grande o miembro).
  - «!mvp 9» o «!mvp apellido»: un voto por persona (cuenta el último), de los que jugaron; los dos equipos o uno. Barra en pantalla con el top 3.
- **Audio del live:** el micrófono pasa por una mezcla (Web Audio) con la música y los sonidos; eso es lo que se graba y se transmite. Silenciar baja solo el micrófono.
  - Música creada por la app: épica en «Empezamos en…» y ambiental en «Descanso», con fundido al cambiar de escena; volumen y «escucharla yo».
- **Miniatura:** escudos, resultado, título y, si hay cámara, tu foto recortada en diagonal. «🖼 Guardar miniatura» la deja junto a las grabaciones (y se sube al preparar el live).

## Fase 4 · cómo funciona
- **`backend/match-youtube.cjs` (`createLive`):**
  - **Preparar live:**
    - clave reutilizable por calidad (`liveStreams.insert` con `isReusable`; su id queda en `Recursos/Partidos/youtube-live.json`);
    - `liveBroadcasts.insert` con `enableAutoStart: true` y `enableAutoStop: false` (un corte no cierra el live), DVR, latencia, sin monitor y `selfDeclaredMadeForKids: false`;
    - `bind` y `thumbnails.set` en JPEG (si falla, solo avisa).
  - Ante un 401 renueva el acceso y repite. Traduce a español los errores de directos no activados, permisos, cuota y transición.
- **Señal:**
  - la pantalla graba el lienzo «al aire» más el micrófono con un segundo `MediaRecorder` (H.264 si Chromium lo tiene, si no VP8; 12 Mbps; fragmentos de 250 ms) y los manda por `yt.chunk`;
  - FFmpeg lee el WebM de stdin y sale en H.264 (`h264_nvenc`, `h264_qsv` o `h264_amf` si pasan una prueba; si no, x264 veryfast zerolatency), CBR de 6 Mbps en 1080p o 3,5 Mbps en 720p, fotograma clave cada 2 s y AAC 160 kbps a 48 kHz, por FLV hacia la dirección RTMPS de YouTube;
  - el progreso de FFmpeg da fps y bitrate.
- **Reconexión:**
  - si FFmpeg termina sin pedirlo, envía `match:progress` con `stream/reconnecting` y la pantalla reinicia su grabadora (una cabecera WebM nueva) y llama a `yt.restart`, hasta 30 intentos con espera creciente;
  - un vigilante mata FFmpeg si no avanza en 12 s mientras siguen llegando fragmentos (conexión colgada).
- **Terminar:** cierra FFmpeg y hace `transition` a `complete`. Si el live nunca salió al aire, avisa para borrarlo en Studio.
- **Cuenta:** misma bóveda cifrada y cliente OAuth de escritorio que «Publicar» (`createYouTube`).
  - Solo en pruebas automáticas (`RECORDS_TEST_ROOT`), `RECORDS_YT_TEST_TOKEN` y `RECORDS_YT_API` apuntan a un YouTube falso (`tests/fake-youtube.cjs`), con un servidor RTMP local hecho con FFmpeg.
  - `yt.open` solo abre enlaces https de youtu.be, youtube.com y studio.youtube.com.
- **Mientras transmite** no deja salir del estudio, y la ventana no se ralentiza en segundo plano.

## Fase 3 · cómo funciona
- `renderer/match-board.js` (`MatchBoard`): una pizarra en coordenadas de la cancha completa (u, v de 0 a 1).
  - **Pizarra:** `{ view: full|left|right, teams: both|home|away, minute, players: { 'home:9': {x,y} }, ball, lines: [{type: pase|desmarque|defensa,…}], zones: [{shape: rect|oval,…}], highlight }`.
  - **Posiciones:** el jugador que no se mueve va a su posición de la formación (`onField` en el minuto; el que entra ocupa el sitio del que sale).
  - **Editor y live:** el usuario edita un SVG de 1050 × 680 (eventos de puntero; en media cancha cambia el `viewBox` y su proporción). `draw` pinta lo mismo en el lienzo del live, respetando la proporción de la vista; el resaltado parpadea.
- **Jugadas preparadas y notas:** se guardan en el partido (`match:call` → `live.save`, que limpia y acota todo con `cleanBoard`; las notas van de 1 a 10 en medios puntos y la clave es `lado:dorsal`).
- **Fotos de jugadores:** `Recursos/Partidos/Jugadores/<equipo>--<nombre>.png` (máx. 900 px, sin deformar), que llegan al lienzo como `data:` URL.
- **Etiquetas propias:** se guardan en la marca (`brand.labels`, máximo 30).
- **Escenas nuevas:** `tactica`, `jugador`, `estadisticas` y `notas`, con las teclas 1–9.

## Fase 2 · cómo funciona
- **`renderer/match-live.js`, el compositor:**
  - dibuja en un lienzo 1920 × 1080 a 30 fps con `setInterval`, no con `requestAnimationFrame`, para que no se pare con la ventana en segundo plano; además, solo mientras el estudio está abierto, la ventana no se ralentiza en segundo plano (`live.active` → `setBackgroundThrottling(false)`);
  - la vista previa se dibuja a la mitad de tamaño y a 15 fps;
  - los lienzos son **siempre los mismos** y se vuelven a colgar en la pantalla tras cada redibujo, para que la grabación no se corte.
- **Escenas:** inicio (cuenta atrás de `brand.countdown` minutos, que se reinicia al pasarla al aire), previa (cancha con las formaciones del bloque elegido y la cámara en un recuadro), yo, descanso y final.
- **Capas:**
  - marcador con el resultado del bloque elegido en la chuleta (en Previa y Conclusión, el final);
  - logo, rótulo (solo en yo y previa), tarjeta de evento de 8 s que entra deslizándose, patrocinador, Suscríbete de 6 s y overlay PNG encima de todo.
- **Imágenes:** escudos y marca llegan como `data:` URL (`match-live:call` → `images`). Con `records://`, que no tiene CORS, el lienzo quedaría «contaminado» y `captureStream` fallaría.
- **Dispositivos:**
  - `getUserMedia` con el `deviceId` guardado (por id o por nombre, porque Windows puede cambiar el id);
  - micrófono sin cancelación de eco ni ganancia automática, con supresión de ruido;
  - medidor con `AnalyserNode` (RMS en dB);
  - silenciar desactiva la pista, así lo grabado queda en silencio.
- **Grabación:** `MediaRecorder` sobre `captureStream(30)` más la pista del micrófono, en VP9 u Opus (o VP8), a 8 Mbps, en fragmentos de 1 s. Cada fragmento va por `rec.append` (en base64, en orden y en fila) y se termina con `rec.end`, que guarda un `.json` con la duración y los ⭐ (segundo y escena).
- **`backend/match-studio.cjs`:** marca común (`Recursos/Partidos/estudio.json` + `Marca/`); el overlay se ajusta a 1920 × 1080 y el logo y el banner se reducen.
- **Salir del estudio** (pestaña, lista u otra sección del menú) apaga la cámara y el micrófono. Mientras se graba no deja salir.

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
