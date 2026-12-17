# Once Records — Videos largos directos (apartado 3)

Este documento recoge cómo se implementó el tercer apartado, qué decisiones técnicas se tomaron tras analizar el repositorio y cómo se comprueba cada criterio de aceptación.

## 1. Análisis previo del repositorio

| Punto | Resultado |
| --- | --- |
| Arquitectura | Aplicación de escritorio **Electron 34** (Windows). Proceso principal en `main.cjs`, lógica en `backend/*.cjs`, interfaz en `renderer/` sin framework (HTML + JS). |
| Comunicación | IPC con lista blanca en `preload.cjs` (`window.studio.call`). Archivos servidos por el protocolo propio `records://`. |
| Cámara y grabación | `MediaRecorder` recibe la pista de cámara nativa (objetivo 30 FPS); fragmentos binarios asíncronos cada segundo. Máster cuadrado 1080 × 1080 después de grabar. |
| Edición y exportación | FFmpeg (`ffmpeg-static`) y `sharp` locales; Whisper (`whisper.cpp`) para transcribir en el equipo. |
| YouTube | OAuth de escritorio y YouTube Data API v3 ya integrados (`backend/network-clients.cjs`, `backend/publishing.cjs`) con accesos cifrados por el sistema. |
| GitHub Pages | Solo sirve la grabadora móvil (`grabador/`). La aplicación no depende de Pages, por lo que sus limitaciones no afectan a este apartado. |

## 2. Independencia respecto de los apartados existentes

El apartado es un módulo nuevo. Los cambios en archivos existentes son solo de integración y no alteran su comportamiento:

- `renderer/index.html`: un botón de menú, un contenedor `#direct-view`, una hoja de estilos y cuatro scripts nuevos.
- `preload.cjs`: el canal `direct:call` y el evento `direct:progress`.
- `main.cjs`: la ruta `records://direct/…` y la instalación del módulo (`directLong.install`).
- `backend/network-clients.cjs`: `googleOAuth` acepta una lista de permisos opcional. Sin ella sigue pidiendo los mismos que antes.
- `package.json`: dependencia `pdfjs-dist`, script `test:direct` y versión 0.12.0. `windows-build.yml` ejecuta también la prueba de extremo a extremo del apartado.

Los proyectos se guardan en una carpeta propia (`Directos/`), separada de `Proyectos/` (Shorts) y `Compilaciones/` (videos largos por unión). Todas las pruebas previas siguen pasando.

| Archivo nuevo | Función |
| --- | --- |
| `backend/direct-long.cjs` | Puente IPC, cola de copias MP4, rutas `records://direct/…` |
| `backend/direct-store.cjs` | Proyectos, secciones, tomas con reemplazo seguro, imágenes, audio, copias `.tar`, espacio en disco |
| `backend/direct-script.cjs` | Lectura de PDF, Word, TXT y MD; reconocimiento de secciones |
| `backend/direct-intel.cjs` | Transcripción, entidades deportivas, propuestas, Wikimedia Commons, seguimiento por voz |
| `backend/direct-graphics.cjs` | Fondos, marcos, rótulos, cartelas y gráficos de estadísticas originales |
| `backend/direct-audio.cjs` | Música y efectos originales sintetizados con FFmpeg |
| `backend/direct-captions.cjs` | SRT y ASS con resaltado |
| `backend/direct-render.cjs` | Exportación MP4, mezcla de audio y capítulos |
| `backend/direct-youtube.cjs` | Subida reanudable a YouTube |
| `renderer/direct-*.js`, `direct-long.css` | Interfaz, teleprompter, editor y geometría compartida |

## 3. Decisiones técnicas

**Almacenamiento.** El documento pedía evaluar IndexedDB y OPFS. Como la aplicación es Electron y ya guarda su biblioteca en disco, las grabaciones se escriben directamente en `D:\11-Records-Studio\Directos\<proyecto>\` mediante el proceso principal. Esto ofrece más capacidad que IndexedDB y OPFS, evita los límites de cuota del navegador y hace que los proyectos no desaparezcan al borrar los datos del navegador. Cada fragmento de grabación se sincroniza con `fsync` y el JSON del proyecto se escribe de forma atómica (temporal + `rename`). La pantalla de proyectos muestra el espacio libre y avisa cuando queda poco. Antes de grabar se exigen 600 MB libres y antes de exportar, 1,5 GB.

**Una toma por sección.** La toma nueva se graba en `Temporales/`. Solo cuando se confirma, se verifica con FFprobe (imagen, sonido y duración), se copia a `Tomas/` comprobando el tamaño y se actualiza el proyecto. La toma anterior se borra después. Si algo falla, la toma activa queda intacta y la nueva sigue disponible como «toma recuperable».

**Grabación prioritaria y control de fluidez.** La cámara se captura directamente, sin temporizadores de dibujo ni teleprompter en el archivo. Se conserva la resolución nativa y se recorta al centro para el máster MP4 cuadrado. Antes de iniciar se reservan los recursos del módulo: los trabajos ya iniciados deben concluir (hasta 120 s de espera), el precálculo se cancela y las colas de máster, piloto y transcripción se mantienen pendientes entre subsecciones hasta salir de Grabación o terminar todas las partes. El seguimiento por voz usa detección de actividad vocal durante la sesión, sin reconocimiento Whisper. Se desactiva la limitación de actividad en segundo plano mientras se captura y se evita la suspensión del equipo. La pantalla muestra FPS aproximados de **vista previa** y atraso de escritura; la prueba definitiva analiza el archivo original completo. Los umbrales iniciales son 30 FPS objetivo (mínimo medio 27 FPS), ventanas de 1,5 s con cadencia inferior a 26 FPS, saltos de imagen superiores a 120 ms, saltos de audio superiores a 200 ms, desfase de extremos A/V superior a 350 ms, posible congelamiento de imagen de 1 s y errores de decodificación. Un fallo bloquea la aprobación y deja el borrador recuperable; una toma previa no se reemplaza. Los congelamientos son heurísticos (una escena realmente estática puede activar una alerta). «Analizar fluidez» permite revisar originales anteriores sin cambiar el video ni sus aprobaciones. En una continuación se analiza el prefijo conservado antes de convertirlo a FPS constantes. No se promete que una cámara o un disco defectuoso produzcan fotogramas que no llegó a capturar.

**Continuar una toma desde un punto («Bueno hasta aquí»).** En la revisión de una toma (o en «Ver la toma activa») se pausa el video en el último momento bueno y se pulsa «✂ Bueno hasta aquí». El corte se ajusta a la pausa de voz más cercana (`silencedetect`) para no cortar a media palabra. El teleprompter se coloca en la frase siguiente (con Whisper reconoce los últimos 8 s; sin Whisper estima la posición) y se puede tocar otra palabra para corregirlo. «Grabar desde aquí» reproduce los últimos 3 s buenos (preroll) y graba solo la continuación. La parte buena y la nueva se unen con un fundido de 0,25 s (imagen y sonido) en un borrador nuevo. «Descartar y repetir» vuelve a la misma marca y se puede marcar de nuevo sobre la toma unida tantas veces como haga falta. Nada se borra hasta guardar: la toma activa solo se sustituye con el mismo guardado verificado de siempre, y entonces se eliminan los borradores intermedios. Al detener, el WebM de MediaRecorder se reescribe con índice (sin recodificar) para poder adelantarlo en la revisión.

**Subsecciones (tomas cortas, edición por separado).** Dentro de una sección, las líneas `▸ SUBSECCIÓN 1.1 · TÍTULO` (también sin `▸`, en minúsculas, sin tilde o en negrita) dividen el texto en partes 1.1, 1.2… (2.x en la sección 02). Al aplicar el guion, `importScript` guarda cada parte como una sección propia con `part = { group, label, title, index, count }`. Las partes comparten número y título de sección, y cada una tiene su toma, copia MP4 limpia, transcripción, cortes, imágenes, composición y llamados a la acción. Se graban, aprueban, repiten y editan por separado, y el piloto procesa cada una al guardarla. Nada se une antes de exportar. Al exportar, `plan()` las pone seguidas, sin cartela entre ellas. La transición, el narrador, el capítulo y la música (continua, con la configuración de la primera parte) van por sección (`groupKey`). Las marcas anteriores a la primera subsección (p. ej. `[MÚSICA]`) van con la primera. El título de la sección se edita para todas sus partes y el de cada subsección por separado. Los proyectos importados antes, que tienen las subsecciones dentro del texto de una sección sin grabar, se separan una sola vez al abrirlos; las secciones ya grabadas no se tocan.

**Almacenamiento de escritorio.** Antes de cargar los módulos multimedia, \`main.cjs\` redirige \`userData\` y \`sessionData\` de Electron a \`D:\11-Records-Studio\Sistema\Electron\`. Allí quedan preferencias, Local Storage, cookies, caché de disco de Chromium y caché de shaders/GPU. \`temp\` y las variables TEMP/TMP/TMPDIR del proceso (y de sus procesos secundarios) apuntan a \`D:\11-Records-Studio\Temporales\Sistema\`; los registros y volcados van a \`D:\11-Records-Studio\Registros\`. La migración inicial copia una sola vez los datos útiles del perfil anterior, omite cachés regenerables y bloqueos, y conserva intacta la carpeta original. No cambia las variables globales de Windows.

**Narrador y música de tráiler en las transiciones.** \`backend/direct-narrator.cjs\` usa Piper 2023.11.14-2 (MIT) con la voz masculina \`es_MX-claude-high\` (español mexicano/latino, calidad high). El motor y el modelo se descargan una sola vez a \`Recursos/Piper\`: el motor se verifica por SHA-256 y la voz por MD5 y tamaño publicados en \`voices.json\`. Después funciona sin internet. Dice solo el título de la transición, o el de la sección si no tiene uno propio, con mayúsculas sostenidas pasadas a frase normal, siglas deportivas normalizadas y años/sub-20 preparados para una lectura natural. Nunca narra la introducción. La síntesis usa una articulación más ágil y estable; el procesamiento añade cuerpo en graves, limpieza de medios, presencia, compresión, descenso moderado del tono, reflexiones de sala y reverberación multitap para el perfil épico, con salida normalizada a −16 LUFS y pico máximo de −1,5 dBTP. La caché se invalida al cambiar de modelo o de cadena de audio. Se guarda en \`Recursos/Directos/Narrador\`, y el proyecto conserva \`transition.narration = { text, hash, voice, duration }\`. Tiempos: la voz entra a 0,7 s y deja 1 s al final, y la cartela dura \`max(duración, 0,7 + voz + 1)\` hasta 10 s. \`plan()\` usa esa duración, así que los capítulos y la vista del editor coinciden. La voz va en la pista de voz, por lo que el ducking existente baja la música. La música de tráiler (\`direct-audio.sting\`) se sintetiza con FFmpeg a la medida de cada cartela, en décimas de segundo: golpe de metales graves y sub al entrar, tambores, una subida de tensión bajo la voz y un golpe final 0,9 s antes de la sección. La música de la sección entra al terminar la cartela. Si el narrador no se puede preparar (sin internet la primera vez), se exporta sin voz y se avisa. \`RECORDS_PIPER=off\` lo desactiva en pruebas.

**Edición automática y revisión sencilla.** La pestaña Edición abre `renderer/direct-review.js`. «✨ Editar automáticamente» (`edit.auto`) espera al piloto si está trabajando y activa música, subtítulos integrados, transiciones con narrador y Suscríbete. Después vacía las composiciones automáticas (las manuales se respetan) y pasa cada parte por el piloto: copia limpia, transcripción, cortes, unas ⌈duración / (2 × ritmo)⌉ fotos distintas por parte (biblioteca y Wikimedia Commons, varias por tema), propuesta y **ritmo**. Al final crea la vista previa (`preview.render`: borrador 960 × 540 en `Vista previa/`). La vista previa no cuenta como exportación: reemplaza a la anterior y guarda una huella del proyecto, y si la huella cambia se avisa de que está desactualizada. El ritmo (`backend/direct-rhythm.cjs`) parte cada tramo de más de N s (3/4/5, en tiempo final sin cortes), con los puntos de corte en inicio de palabra. Cada trozo cambia algo: una imagen nueva sin repetir en el proyecto (las de la sección y las etiquetadas con lo que se dice), otro plano o un zoom a la cara (`punch`, recorte centrado algo arriba). Nunca hay dos trozos seguidos iguales. Cada imagen lleva `effect` sin repetir el anterior: profundidad o destacado al presentar a un jugador, lápiz o pintura una vez por sección, impacto en cifras, y acercar, alejar o paneo en el resto. Los momentos emotivos usan cambios suaves. Acercar, alejar y paneo se hacen con zoompan sobre la foto ampliada al doble, continuos entre trozos. Lápiz, pintura, profundidad, destacado e impacto usan el motor de animación de Shorts (`backend/direct-motion.cjs`), con caché por imagen, efecto y duración. Si el motor falta, la imagen usa un acercamiento. El Suscríbete automático sale a los 40 s y luego cada `cta.every` minutos (2/3/4), sin pisar los dichos en voz. Revisión en 5 pasos con listas: cortes (dejar o quitar), voz (limpia, locutor u original), imágenes (efecto, otra, quitar), transiciones y narrador, zooms, música para todo el video, volumen, Suscríbete cada N min, subtítulos y la comprobación final (tramo más largo, imágenes distintas y repetidas, vista previa al día). «Volver a grabar esta parte» y «Regrabar desde aquí» abren Grabación en la parte que se ve; el segundo marca «Bueno hasta aquí» en ese punto. El editor anterior queda en «Ajuste fino». `prepareMaster` comparte la tarea si se pide dos veces la misma toma a la vez.

**Diversión: reacciones y memes.** Cada parte guarda `reactions` en tiempo de la toma: `{ kind: texto|meme, text, sound, memeId, start, length, source }`. `backend/direct-fun.cjs` elige los momentos a partir de la transcripción: palabras fuertes (increíble, récord, nadie…), cifras ≥ 100, preguntas y fallos (con trombón). Pone ≈ 1 cada 2 min (entre 3 y 8), separadas ≥ 75 s, ninguna en los primeros 20 s ni en partes emotivas, y respeta las manuales. Alterna texto y meme, y cada meme se usa una sola vez. Los memes (`importMemes`) se copian al proyecto: imágenes a PNG y GIF o videos a MP4 de hasta 6 s, con su audio; no se importan dos veces y quitarlos borra sus reacciones. Al exportar, el texto de cómic (`reactionCard`, 4 estilos) entra con un rebote a la altura del pecho, sin tapar la cara ni los subtítulos. Los memes se ven con marco blanco del lado contrario al presentador. Los sonidos (ding, boing, rasguño, trombón, pop, ba-dum-tss: originales, sintetizados) y el audio de los memes se mezclan con los efectos. En la revisión (paso Diversión) se añade una reacción en el segundo que se ve, se edita su texto, se cambia el sonido (se escucha) o se quita; también se elige la carpeta de memes, con aviso de derechos.

**Edición a mano por subsección (v0.20).** El piloto automático viene apagado (`autopilot.enabled` por defecto `false`; `read()` lo apaga una vez en proyectos anteriores con la marca `manualEdit`) y su barra no se muestra. En «Por secciones» la lista muestra cada parte (subsección) por separado bajo su sección. `approveSection` aprueba **solo esa parte** y `commitTake` solo desaprueba la parte regrabada; «Aprobar y seguir» pasa a la siguiente parte grabada sin aprobar. La pantalla tiene 3 pasos (`R.tab`: `limpiar`, `imagenes`, `extras`); el paso se pasa a la onda (`S.rvStep` → clase `rv-step-*`), que esconde lo que no toca (pistas y bandeja en Limpiar; herramientas de corte en los otros). Deshacer y rehacer quedan en la barra de la onda. Pegar con Ctrl+V lleva la imagen a la bandeja de la parte. No hay «Editar esta sección» ni pestañas Voz e Intro: la voz y los títulos pasan al final. **Silencios por nivel** (`auto.levelCuts`): con la onda de `media.waveform` (20 ventanas/s) calcula el ruido de fondo (percentil 10) y la voz (percentil 90). El umbral es ruido + máx(4 dB, 35 % de la distancia). Lo fuerte de menos de 0,15 s no cuenta como voz. Corta «Inicio sin voz» hasta la primera palabra (−0,2 s), pausas de 0,6 s o más (con 0,15 s de respiro) y «Final sin voz»; sin 6 dB de contraste no corta nada. Lo usan `cuts.auto` sin transcripción y el piloto.

**Detector de silencios por la onda (v0.21).** `media.levels` da el nivel RMS real (dBFS) cada 10 ms, con el audio filtrado a la banda de la voz (90 Hz–5 kHz, para que el zumbido y el retumbe no cuenten). `auto.voiceCuts` hace esto:
- **Envolvente:** toma el máximo de ±20 ms, para no perder explosivas.
- **Ruido de fondo:** mediana del 20 % más bajo; **voz:** percentil 95; sin 8 dB de diferencia no corta.
- **Doble umbral:** la voz empieza al pasar el umbral alto, `ruido + máx(10 dB, 25 % del rango)`. Se alarga a los dos lados mientras siga sobre el bajo, `ruido + máx(4 dB, 10 %)`. Así se quedan las colas suaves, las palabras cortas y las frases bajas.
- **Clics:** lo de menos de 80 ms no es voz.
- **Modos** (`settings.silence.mode`):
  - suave: pausa mínima 0,9 s, respiro 0,22 s antes y 0,32 s después;
  - normal: pausa mínima 0,65 s, respiro 0,16 s antes y 0,24 s después;
  - fuerte: pausa mínima 0,45 s, respiro 0,12 s antes y 0,2 s después.
- **Al volver a detectar** se respetan los cortes que dejaste («Dejarlo»): un corte nuevo que pisa más de la mitad de uno conservado queda conservado.

**Medición con voz real** (Piper, 39 s, frases a 0/−6/−10/−16/−24 dB, clic, respiración, ruido y zumbido): el detector anterior por percentiles (`levelCuts`, v0.20) cortaba entre 1,0 y 5,5 s de voz real. El nuevo, en modo normal, corta 0 ms en cuartos normales y con zumbido fuerte, y quita el 74–82 % del silencio. Con ruido muy alto (−37 dBFS) solo roza colas que ya quedan tapadas por el ruido. La onda de la pantalla pasa a 50 puntos por segundo para que, con zoom, los cortes caigan donde se ven. «▶» en cada corte (`DirectWave.tryCut`) reproduce 1,5 s antes y después, saltando el trozo.

**Eliminar cortes y controles del video (v0.21.1).** 🗑 en cada corte (lista y onda) llama a `DirectWave.deleteCut`, que se puede deshacer. Un corte manual se quita. Uno automático queda con `deleted: true` (y `enabled: false`): no corta, no se ve y al volver a detectar el corte nuevo que lo pisa también queda borrado. El reproductor en vivo tiene ▶ Reproducir, ⏸ Pausa y ⏹ Detener (vuelve al segundo 0 de la parte), y la barra espaciadora reproduce o pausa fuera de los campos.

**Contador y biblioteca de clips (v0.22).** El contador usa `timeline.summary`, que es `render.plan` (el mismo que exporta) más la suma de fotogramas. Devuelve el total, las partes, las transiciones, la intro, el ending, la pantalla final, lo cortado y la duración de cada sección (`groups`). La pantalla lo vuelve a pedir tras cada cambio (con un retardo de 250 ms), y la duración de la parte se calcula al momento con `Layout.keptDuration`.

`backend/direct-clips.cjs` guarda la biblioteca en `Recursos/Directos/Clips/{intro,ending,meme}/` con su índice `clips.json`:
- **Intros y endings** (máx. 60 s) se convierten al importar a 1920 × 1080, 30 fps y AAC 48 kHz, con barras si no son 16:9. **Memes** (máx. 15 s): se copian tal cual.
- Las altas van en fila para no pisar el índice. Al importar se hace una miniatura JPG, que la pantalla carga por `records://direct/clip/<id>.<ext>`.
- El proyecto guarda la referencia en `settings.clips.{intro,ending}`: `{ id, name, file, duration, hasAudio }`.

En el render:
- `plan` pone `clip:intro` primero y `clip:ending` al final. El ending ocupa el lugar de `endscreen`.
- `renderClip` ajusta la calidad y los fotogramas exactos. El sonido del clip va en la pista de voz, sin la ganancia de la voz, y no hay música de sección bajo los clips.
- Si falta el archivo, `clips.usable` lo quita al exportar y avisa.
- La vista previa de una sección no lleva clips.

`clips.meme` copia un meme de la biblioteca al proyecto (`importMemes`) y la pantalla lo pone como reacción `meme` en el segundo del video en vivo.

**Edición por secciones (hasta v0.19).** Es la vista principal de Edición. Cada sección del guion (con sus subsecciones) tiene estado: sin grabar, sin editar, por revisar o aprobada (`approved` en todas sus partes, con `approveSection`). Una toma nueva en cualquiera de sus partes la desaprueba. `edit.section` espera al piloto y pasa cada parte por él (con `force` rehace también la composición manual). Además rehace solo las reacciones de esa sección y prepara su vista previa: `preview.section`, que es `exportProject({ only: groupKey })` con su intro y sus partes, sin recordatorios ni pantalla final, en `Vista previa/seccion-…`, con la huella `groupFingerprint` para el aviso de desactualizada. Las secciones aprobadas no las tocan ni «Editar automáticamente» ni el piloto. Pestañas:
- **Silencios**: `cuts.auto`; sin transcripción usa silencedetect (`auto.silenceCuts`, pausas de 0,7 s o más con 0,15 s de respiro).
- **Onda de voz** (`renderer/direct-wave.js`, vista «✂ Editar en vivo»): `take.waveform` devuelve los picos de la copia limpia (10 por segundo, hasta 30 min, `media.waveform` con opciones). Reutiliza las clases `.wave-*` y `WaveZoom` de Mis récords: regla, barras SVG, selección A–B con asas, zoom, escuchar la selección, «✂ Cortar (audio y video)» (corte manual `auto:false` en `cuts`, no destructivo), tocar un corte para restaurarlo (el manual se borra, el automático queda `enabled:false`) y deshacer/rehacer (40 pasos por parte). El video `#rv-live` salta los cortes activos. «🎬 Resultado final» muestra la vista previa compuesta de la sección.
- **Pistas Pantalla e Imágenes** (fase 2, mismo `#rv-wave-content`): bloques de `Layout.fill(section.layouts)` en tiempo de la toma; los huecos («solo yo» de relleno) no se guardan. Tocar un bloque lo elige (`W.blk`, por su inicio) y mueve el video; la barra del bloque cambia `layout` (si necesita imagen toma una de la parte distinta de las vecinas), `effect`, quita la imagen, parte en el cursor o quita el bloque. Los bordes estiran y el cuerpo mueve, sin pisar a los bloques vecinos y con 0,5 s como mínimo. La bandeja lista las fotos de la parte y otras del proyecto sin usar (no gráficos de cifras); se arrastra con eventos de puntero (fantasma `#rv-tray-ghost`) y al soltar sobre la onda pone la foto en ese segundo: en un hueco crea un bloque «Los dos» de ~4 s, en un bloque le cambia la imagen. Todo se guarda con `section.update` (`layouts`, `source: 'manual'`) y la pila de deshacer guarda cortes y composición juntos.
- **Composición en vivo** (fase 3, `#rv-stage`): escenario 16:9 que usa `Layout.boxes` (las mismas cajas en 1920 × 1080 que el render) para colocar `#rv-live` (presentador, con radio, `punch` como `scale` centrado algo arriba) y la foto. El fondo es el PNG del render (`stage.background` → `render.backgroundFor`, servido por `records://direct/graphic/`). El movimiento de la foto es una animación CSS por efecto con `animation-delay` negativo, así sigue al video en pausa y al saltar; lápiz, pintura, profundidad, destacado e impacto se aproximan con filtros. Las reacciones (texto de cómic y memes, del lado contrario al presentador) salen en su segundo. En «Solo imagen» el video queda de 1 px y sigue sonando. «🎥 Solo cámara» muestra la toma sin componer. Controles propios (▶/⏸, tiempo); tocar el video también reproduce o pausa.
- **Voz**: `section.voice` (auto, limpia, locutor u original), aplicada al exportar, con muestra de 8 s antes y después (`voice.sample`).
- **Intro**: activar, título, narrador, música y sonido, con escucha mediante `narrator.preview`.
- **Imágenes**: en uso y sin usar, subir, pegar, buscar en Commons, efecto por imagen, quitar, y `section.recompose` para repartirlas otra vez con el ritmo.
- **Pantalla**: distribución A–E por tramo, que pasa a manual; si hace falta imagen, toma una libre de la sección.
- **Diversión**: las reacciones de la sección.

«Aprobar y seguir» pasa a la siguiente sección pendiente, en orden, y la edita si no tiene vista previa.

**Edición no destructiva.** La toma original (WebM) no se modifica. En segundo plano se crea una copia MP4 indexada (H.264, 30 FPS constantes) para buscar con precisión y exportar. Las composiciones, imágenes, títulos, música y subtítulos se guardan como datos del proyecto.

**Vista previa igual a la exportación.** `renderer/direct-layout.js` calcula la geometría de las distribuciones A–E y lo usan tanto el canvas del editor como FFmpeg. Las capas gráficas (fondo y marcos) son los mismos PNG en ambos casos.

**Exportación.** Cada pieza se renderiza por separado: cartela de transición o tramo de composición, con fotogramas exactos. Después se unen sin recodificar. El audio se monta en una sola pasada:

- voz continua;
- música por sección con fundidos cruzados de 1,5 s;
- ducking con `sidechaincompress`;
- efectos en cada transición;
- normalización a −14 LUFS.

Al final se verifica la resolución, el audio y la duración del MP4.

**Capítulos.** Cada capítulo empieza donde empieza su transición, según la duración real de las piezas renderizadas. El primero siempre va en 00:00. La app avisa si YouTube no los aceptaría (menos de 3 capítulos o alguno de menos de 10 s).

**Teleprompter.** Es una capa HTML sobre la vista de cámara. El lienzo que se graba solo recibe la imagen de la cámara, por eso el texto no aparece en la toma. La prueba de extremo a extremo lo comprueba midiendo la luminosidad de la zona superior de la toma grabada.

**Seguimiento por voz.** La API Web Speech de Chromium no funciona dentro de Electron porque depende de servicios de Google sin clave. Por eso se implementó con procesamiento local:

1. Un detector de voz avanza el texto al ritmo de lectura y lo detiene en los silencios.
2. Cada ~2 s se envían los últimos 4 s de audio (16 kHz) a `whisper-cli` en el equipo.
3. El texto reconocido se alinea con el guion por similitud de palabras. Así recoloca la posición, también hacia atrás cuando se repite una frase, y ajusta la velocidad estimada.

Sin Whisper instalado, el modo B funciona solo con el detector de voz y lo indica en pantalla.

**Imágenes.** Las sugerencias vienen de la API pública de **Wikimedia Commons**, que ofrece la licencia y el autor de cada archivo. Solo se muestran licencias libres (CC, dominio público), con mínimo 1200 px de ancho. Se ordenan por relevancia, fecha, resolución y proximidad a 16:9. Se descartan las marcadas como no libres y se muestran las restricciones (por ejemplo, derechos de imagen). Las miniaturas se descargan en el proceso principal: la interfaz no carga recursos externos y su política de seguridad (CSP) no cambia. La atribución se guarda con la imagen y se añade a la descripción de YouTube. Para fotos actuales de agencias el usuario sube las suyas con licencia.

**Recorte manual y composiciones por forma (v0.27).** Cada bloque guarda su recorte normalizado `crop {x,y,w,h}` (0–1) y la imagen guarda uno por defecto (el primero que hace el usuario o el de la bandeja). `Layout.familyOf(ancho/alto)` da la familia: cuadrada entre 0,8 y 1,25, horizontal por encima y vertical por debajo. Hay 9 composiciones nuevas (`S1–S3`, `H1–H3`, `V1–V3`). `Layout.boxes(seg, conFoto, proporción)` coloca la foto con `fitBox`: la caja más grande con **la proporción exacta del recorte**, así la foto nunca se deforma ni se vuelve a recortar. El presentador puede ser rectangular (`w × h`, en «Pantalla dividida»). En el render, `graphics.cropped` recorta con sharp antes del movimiento (zoompan o clip animado), `graphics.blurFill` hace el fondo desenfocado de «Vertical centrada» y la máscara del presentador usa `w × h`. La vista en vivo (DOM), el ajuste fino (canvas) y el MP4 usan la misma geometría. La intensidad (`suave/normal/fuerte`) cambia la amplitud del zoom: 8 %, 16 % o 30 %.

**Aprobación por pasos (v0.30).** Cada parte guarda `steps: { limpiar, imagenes, extras }`; `approved` vale solo cuando los tres están aprobados (`syncApproved`).
- **Aprobar**: `section.approve` acepta `step`; sin `step` aprueba los tres. El corte inteligente aprende solo al aprobar Limpiar.
- **Quitar el ✅**: `updateSection` compara antes y después y quita la aprobación del paso dueño de cada campo:
  - `cuts` → Limpiar;
  - `layouts` → Imágenes;
  - `reactions`, `ctas`, `ctaOff` → Extras.
- **Migración**: un `approved` antiguo sin `steps` pasa a `steps.limpiar`.

**Efectos de foto (v0.30).** Todos los hace el motor (Python + OpenCV, `animation/`).
- **Lápiz realista**: `_sprite_lapiz` dibuja un sprite con facetas, madera, mina, virola, goma y sombra. Se rota en caché cada 2°.
- **Lápices de colores**: el estilo `colores` (lo usa el efecto «pintura»):
  - k-means de 4 colores;
  - un recorrido de sombreado (`runs_hachurado`) por zona;
  - un lápiz por zona del color de su centro, todos a la vez, con grano de papel.
- **Efectos llamativos**: están en `animation/efectos.py`, cada uno con `prep_*` y `fx_*(ctx, t, segundos)`.
  - Los que necesitan al jugador usan la máscara U²-Net, con una elipse central si no hay modelo: pegatina, foco, marcador, VAR y sale del marco.
  - «Sale del marco» rellena el hueco del jugador (inpaint) para que no se vea dos veces.
- **Caché**: los clips van en `Recursos/Directos/Animadas`, con clave por foto, efecto, duración y opciones (colores del duotono). `motion.preview` los prepara para el editor en vivo (`records://direct/anim/…`).
- **Rotación**: `nextEffect` en `direct-wave.js`.
- **Sonidos**: se sintetizan con FFmpeg (`fx-*` en `direct-audio.cjs`, `EFFECT_SOUNDS`). Se mezclan al inicio de cada foto. Los de dibujo y el proyector duran el 85 % de la foto. `layout.mute` los silencia.

**Corte inteligente que aprende (v0.28).** Lo hace `backend/direct-learn.cjs`, sin red ni modelos externos: aprende la app en el PC, no un servicio.
- **Medición**: sobre los niveles de la banda de voz (cada 10 ms) se calcula la envolvente, el suelo de ruido y el nivel de la voz. Con doble umbral salen los tramos con sonido.
- **Habla real**: un tramo de 0,45 s o más que llega cerca del nivel de la voz. Lo anterior al primero es «inicio» y lo posterior al último, «final».
- **Sonidos cortos aislados** (≥ 0,12 s de silencio a cada lado):
  - clic: < 0,14 s;
  - respiración: hasta 0,9 s y bastante más suave que la voz;
  - muletilla: sostenida y plana, con poca variación.
- **Pausas**: se miden entre la voz. En las cortas el margen se reduce a un 30 % por lado.
- **Frases repetidas**: dos frases seguidas con envolventes de correlación ≥ 0,72 (40 puntos). Se marca la primera.
- **Medidas de cada candidato**: duración, profundidad y pico respecto de la voz, variación, posición y parecido.
- **Decisión**: probabilidad = (regla de partida × 2 + votos) / (2 + pesos), con los 9 ejemplos más cercanos del mismo tipo y núcleo gaussiano.
  - En pausas la evidencia es monótona: una pausa cortada vale para las más largas y una dejada, para las más cortas.
  - p ≥ 0,5 se aplica; 0,3–0,5 queda como sugerencia (`enabled:false, suggested:true`); menos de 0,3 no se muestra.
- **Propuesta**: se guarda en `section.cutProposal` (ids, tipo, medidas y márgenes usados).
- **Aprendizaje al aprobar** (`section.approve`):
  - corte borrado o desactivado = ejemplo malo (peso 1,5);
  - corte conservado = bueno;
  - sugerencia activada = buena (1,5); sugerencia ignorada = mala leve (0,4);
  - corte manual = algo que faltó: se mide en la onda y se clasifica;
  - bordes movidos = media móvil del margen antes/después, y del de inicio/final de la toma.
- **Almacenamiento**: `Recursos/Directos/corte-inteligente.json`, por micrófono (`take.mic`, el nombre del dispositivo), con un máximo de 300 ejemplos por tipo. Guarda además el historial de precisión (cortes conservados / propuestos + faltantes).
- **Arranque**: la primera vez repasa las partes aprobadas de los proyectos existentes (40 como máximo) y compara la detección sin aprendizaje con los cortes que quedaron. «Empezar de cero» borra todo y no vuelve a arrancar.

**Clips de video.** `importVideoSource` copia el video a `Imagenes/fuentes/`. `makeClip` saca un tramo de hasta 4 s con FFmpeg **siempre con `-an`** (sin pista de audio): H.264, 30 fps, como máximo 1920 px, con miniatura JPG. Queda como una imagen `kind: 'video'` con `clip`, `duration` y `from`. En el render se usa con `-stream_loop -1` desde el punto del bloque, con el recorte aplicado por filtro `crop`. Su audio nunca entra en la mezcla.

**Música y efectos.** Se sintetizan en el equipo con FFmpeg: 4 estilos de música y 6 efectos, todos originales de la aplicación, sin licencias de terceros. También se pueden importar pistas propias indicando su licencia.

**Gráficos deportivos.** Los fondos se generan como SVG y se rasterizan con sharp: estadio iluminado, túnel, césped, luces, gráficos modernos y movimiento. Lo mismo ocurre con los marcos dorados, los rótulos, las cartelas y las tarjetas de estadísticas. Son diseño propio con la identidad de Once Records: verde, dorado y el sello «11».

**Miniaturas.** No se genera ninguna miniatura, por decisión del usuario. Solo se puede elegir un archivo propio al publicar («Publicar con mi miniatura»).

## 4. Funciones locales y funciones que requieren internet

| Función | Dónde se procesa |
| --- | --- |
| Proyectos, guiones, grabación, teleprompter, edición, gráficos, música, efectos, subtítulos, exportación MP4, copias de seguridad | Local, sin conexión |
| Transcripción y seguimiento por voz con Whisper | Local (se necesita internet solo la primera vez para «Instalar Whisper» en Configuración) |
| Sugerencias de imágenes | Internet: Wikimedia Commons |
| Publicación en YouTube | Internet: OAuth de Google y YouTube Data API v3 |

No hay claves privadas en la interfaz. El cliente OAuth de escritorio se guarda cifrado con `safeStorage`, en la misma bóveda que Estadísticas → Conexiones. Wikimedia Commons no requiere clave.

**Transcripción opcional.** `settings.autopilot.transcribe` es `false` por defecto: el piloto no llama a Whisper, no pide instalarlo y corta los silencios con silencedetect. La pestaña Subtítulos solo aparece si se activa, y el avance del proyecto ya no cuenta «transcrito». Con la opción activada vuelve el flujo con Whisper (cortes de muletillas y repeticiones, subtítulos).

## 5. Limitaciones conocidas

- **YouTube.** Los proyectos de Google Cloud sin auditoría solo pueden subir videos privados; la app avisa si YouTube cambió la visibilidad. La miniatura propia requiere un canal verificado. La cuota diaria de la API limita el número de subidas.
- **Ventana minimizada.** Igual que en el apartado 1, si la ventana se minimiza durante la grabación, Chromium puede reducir los fotogramas del lienzo. Conviene grabar con la ventana visible.
- **Seguimiento por voz.** La precisión depende del modelo de Whisper instalado (por defecto `base`) y del equipo. Se probó la lógica de alineación con pruebas automáticas; no se ha probado con una voz real en este entorno.
- **Imágenes recientes.** Commons tiene pocas fotos de agencia del último partido. La búsqueda prioriza lo más reciente disponible con licencia libre.
- **Música.** La música generada es sencilla (pads, percusión y arpegios). Para producciones con música orquestal, importa pistas de la Biblioteca de audio de YouTube.

## 6. Automatización: «paso el guion, grabo y el video queda listo»

| Función | Cómo funciona |
| --- | --- |
| **Piloto automático** (`backend/direct-long.cjs`) | Se activa al guardar cada toma. Prepara la copia MP4, transcribe con Whisper, corta errores, busca imágenes, crea los gráficos de los datos, compone la sección y aplica la música y la transición pedidas. Cuando todas las secciones están listas, rellena los datos de YouTube y avisa. Nunca une, exporta ni publica por su cuenta: el video se arma al pulsar «Exportar». Respeta las composiciones hechas a mano. Botón «Procesar ahora» para repetirlo. |
| **Corte de errores** (`backend/direct-auto.cjs`) | Alinea el guion con lo dicho: quita silencios de más de 0,8 s (deja un respiro), muletillas («eh», «mmm») e intentos fallidos. Si una frase se empieza y se repite, se conserva el último intento. Los cortes son no destructivos: aparecen en la pista «Cortes» y un clic los anula. La exportación une los tramos con fundidos de 8 ms y desplaza subtítulos, llamados y capítulos. |
| **Guion con marcas** | `[IMAGEN: …]`, `[DATO: 44 goles]`, `[MÚSICA: …]`, `[TRANSICIÓN: …]`, `[COMPOSICIÓN: A–E]`, `[PREGUNTA: …]`, `[CTA: …]`. No se leen en el teleprompter. Se sitúan en el tiempo según la palabra en la que van. El botón «Copiar instrucciones para pedir el guion a Claude» da el formato listo para usar. |
| **Voz con calidad de estudio** | Reutiliza la limpieza con IA de Studio (DeepFilterNet, se descarga verificada una vez) y los perfiles de voz existentes (natural, locutor, podcast…). Sin IA aplica filtros clásicos. |
| **Biblioteca de fotos** (`backend/direct-library.cjs`) | Fotos etiquetadas por jugador, club o estadio, compartidas entre proyectos. El piloto las usa antes que internet. Las descargadas de Commons y las etiquetadas en un proyecto se guardan solas en la biblioteca. |
| **Grabar a tu ritmo** | Nada se graba ni se guarda sin un clic. Al detenerse (sola al terminar el texto, o con «Detener»), la toma queda en revisión. «✓ Aprobar» la guarda y muestra la pantalla de descanso con la siguiente parte lista, sin cuenta atrás. «● Grabar» inicia una cuenta de 3 s cancelable. La opción antigua «Grabación seguida» ya no se usa. |
| **Llamados a la acción** | Tarjetas animadas «Suscríbete» con campana, «Dale like» y «Comenta» con tu pregunta, con un clic sonoro. Salen cuando dices «suscríbete», «like» o «comenta», en las marcas `[CTA]` y `[PREGUNTA]`, en recordatorios automáticos (hacia 1:30 y al final, sin repetir) o donde las añadas. Se colocan arriba, del lado contrario al presentador, sin tapar los subtítulos. Cada una se puede quitar desde la pista «Llamados». |
| **Pantalla final** | De 5 a 20 s, con espacio para el video recomendado y el botón de suscripción. YouTube no permite colocar esos elementos por la API: se añaden en YouTube Studio. |
| **YouTube automático** | Título, descripción (gancho, pregunta, llamado y hashtags), etiquetas por entidades y primer comentario con la pregunta. Publicación programada (`publishAt`). El comentario se publica cuando el video es público; si es programado, queda pendiente y se envía al comprobar el estado. Fijarlo arriba solo es posible desde YouTube. |
| **Revisión final** | Picos de audio, silencios largos, capítulos, secciones sin grabar o sin subtítulos, llamados presentes, imágenes repetidas, secciones monótonas, duración (8 min para anuncios intermedios) y largo del título. |

Para publicar el comentario, YouTube exige el permiso `youtube.force-ssl`. La conexión de este apartado lo solicita. Si el canal se conectó antes desde Estadísticas, hay que volver a conectarlo aquí.

## 7. Criterios de aceptación y pruebas

| Criterio | Comprobación |
| --- | --- |
| Los apartados originales siguen igual | `npm test` (todas las pruebas previas en verde); `tests/direct-desktop.cjs` vuelve a Inicio y Videos largos |
| Tercer apartado independiente | `tests/direct-desktop.cjs`: menú propio, `#view` intacto |
| Cinco tipos de entrada de guion | `direct-long.test.cjs`: TXT, MD, DOCX, PDF y texto pegado |
| Secciones de Once Records | `direct-long.test.cjs` y e2e: números, títulos, texto sin separadores |
| Una toma por sección | `direct-long.test.cjs`: la toma dañada no reemplaza a la activa; la nueva sí, y la anterior se borra después |
| Continuar desde un punto | `direct-long.test.cjs`: corte en la pausa, unión con fundido sobre borrador y sobre toma activa, nada se borra antes de guardar; `tests/direct-desktop.cjs`: marcar, tocar la palabra, grabar desde aquí, repetir desde la misma marca y guardar |
| Subsecciones | `direct-long.test.cjs`: 1.1/1.2 reconocidas en texto y PDF; cada una como parte propia con su toma; repetir una sin tocar las demás; una sola cartela y un capítulo por sección; exportación real que las une al final; separación de proyectos antiguos. `tests/direct-parts-desktop.cjs`: grabar y aprobar 1.1, 1.2 y 1.3 por separado, repetir 1.1, editor por subsección, nada exportado solo y formato copiado al portapapeles |
| Edición automática y ritmo | `direct-long.test.cjs`: nunca más de N s sin cambio, ninguna imagen repetida entre secciones, efectos sin repetir y zoom si faltan fotos; exportación con imagen en movimiento, zoom a la cara, clip pintado en caché y vista previa que no cuenta como exportación. `direct-auto.test.cjs`: Suscríbete a los 40 s y cada 2/3/4 min. `tests/direct-desktop.cjs`: «Editar automáticamente» con vista previa, los 5 pasos, voz, aviso de vista previa desactualizada, «Volver a grabar esta parte» y «Ajuste fino» |
| Edición por secciones | `direct-long.test.cjs`: aprobar la sección con sus subsecciones, desaprobar al regrabar, voz por sección, silencios por el sonido, y vista previa de una sola sección (intro y partes) que no toca la del video ni las exportaciones, con aviso de desactualizada solo en esa sección. `tests/direct-desktop.cjs`: editar una sección, cambiar pantalla, voz, intro y silencios, aprobar, pasar sola a la siguiente (editada) y «Editar de nuevo» |
| Diversión | `direct-long.test.cjs`: pocos momentos separados, sin reacciones en partes emotivas, manuales respetadas, memes una sola vez; carpeta de memes (imagen y video recortado con audio, sin duplicados) y exportación con texto, meme de imagen y meme de video visibles. `tests/direct-desktop.cjs`: «＋ Reacción aquí» y edición del texto |
| Narrador en transiciones | `direct-long.test.cjs`: solo el título, nunca en la intro, duración hasta 10 s, caché por texto, proyectos antiguos, exportación sin narrador con aviso, música de tráiler con golpes por encima de la base; con `RECORDS_TEST_PIPER`/`RECORDS_TEST_PIPER_MODEL`, exportación real con la voz a los 0,7 s y la cartela alargada |
| Teleprompter fuera de la grabación | e2e: luminosidad de la toma real con el teleprompter abierto |
| Proyectos locales recuperables y copias | `direct-long.test.cjs`: crear, renombrar, eliminar con confirmación, exportar/importar `.tar` con grabaciones |
| Distribuciones visuales a lo largo de la toma | `direct-long.test.cjs`: exportación con A, B, C, D y E en una misma toma |
| Imágenes relacionadas | `direct-long.test.cjs`: entidades, propuestas con imagen y gráfico, Wikimedia con licencias |
| Transiciones entre secciones | `direct-long.test.cjs`: duraciones y capítulos con transiciones |
| Música y efectos integrados | `direct-long.test.cjs`: nivel de audio en transiciones y secciones |
| Subtítulos sincronizados | `direct-long.test.cjs`: SRT desplazado tras la transición; ASS integrado |
| MP4 final reproducible | `direct-long.test.cjs`: 1920 × 1080, H.264 + AAC, duración verificada |
| Publicación en YouTube | `direct-long.test.cjs`: subida reanudable por bloques con corte de red simulado, capítulos y aviso de privacidad |
| Automatización completa | `direct-auto.test.cjs`: marcas, corte de errores, llamados a la acción, metadatos, biblioteca, publicación programada con comentario, y el piloto automático: procesa cada toma pero no exporta hasta pulsar «Exportar» |
| Grabar a tu ritmo | `tests/direct-desktop.cjs`: cuenta atrás cancelable, cada toma en revisión, «Aprobar» sin guardar antes, descanso sin grabación automática y «Grabar» para seguir |

Ejecución local:

```powershell
npm test               # incluye tests/direct-long.test.cjs
npm run test:direct    # Electron con cámara y micrófono simulados (incluye subsecciones)
```

## Búsqueda inteligente de imágenes (v0.31)

- Botón «🔎 Búsqueda inteligente» por sección (incluye sus partes); reemplaza solo lo puesto automáticamente.
- Contexto por Wikidata (persona deportiva, nacimiento, clubes con años) con caché en `Recursos/Directos/wikidata.json`.
- Fuentes sin claves desde la sesión `persist:busqueda-imagenes`: Bing, DuckDuckGo, Yandex, Google, sitios deportivos/X/Reddit/Pinterest (vía Bing), Wikimedia Commons. Captcha → ventana del buscador.
- Fotos ≥1600 px preferidas, mínimo 1000 px y 15 KB; sin bancos con marca de agua, logos ni duplicadas (dHash ≤ 6).
- Ubicación por guion: inicio = mención − 1,2 s, duración ~6 s, sin pisar fotos manuales, opiniones sin foto, mínimo 3 por sección.
- Recorte automático (atención) solo si la proporción es > 2 o < 0,5.
- «🔄 Otra»: siguiente candidata guardada, mismo tiempo.
- El teleprompter registra `[segundo, palabra]` cada 0,5 s en la toma (`take.prompter`).
- `scripts/check-image-sources.cjs` comprueba los buscadores reales en CI (informativo).

## Alternativas cuando no hay foto (v0.32)

- `backend/image-cards.cjs`: tarjetas SVG→PNG 1920×1080 (datos, versus, fecha, mapa, pizarra, cita, marcador, trayectoria, comparativa, vitrina, carta, camiseta, misterio). Mapa con `assets/mapa-mundo.json` (Natural Earth, dominio público, 60 KB).
- Escudo (P154), bandera (P41) y retrato (P18) de Wikidata/Commons bajo demanda, en `Recursos/Directos/Escudos`. Lugares con coordenadas (P625) y país (P299).
- Orden automático según la frase (marcador, cifras, trofeos, rival, cita, táctica, lugar, año, trayectoria; luego cabezón/anime/habla si hay foto del jugador; carta, camiseta, silueta). «🔄 Otra» recorre la lista.
- Efectos del motor nuevos (OpenCV, sin modelos): cabezon, habla (voz 0-9 a 12/s en `layout.voice`), anime (`layout.emotion`), misterio, comic, popart, acuarela, boceto, confeti, fuego, rayos. Cara con el detector Haar que trae OpenCV.
- Sonidos sintetizados para cada efecto nuevo.

## Extras (v0.33)

- `music.suggest` (por sección, `intel.mood`) y `fun.suggest` (`backend/direct-suggest.cjs`): emoción/gol/risa por frase, tiempo por guion (teleprompter o proporcional sin cortes), separación mínima 18 s, meme de la biblioteca por nombre o reacción propia.
- Paso Extras: selector de música de la sección, lista de llamados (`cta.plan`) con alta manual (`section.ctas`) y baja (`ctaOff` para los automáticos), sugerencias con «＋».
- `settings.transitions.tone`: grave (defecto) | documental | trailer; la caché del narrador incluye el tono.
- `settings.cta.endscreenImage`: auto | estadio | id de foto. Auto = la foto más grande usada en las últimas (sin tarjetas).
- `settings.voice.enhance` (defecto sí): `deesser` + compresión suave + presencia en la cadena de voz al exportar.

## Editor inteligente (v0.36)

- `backend/editor-ai.cjs`: Gemini (`generativelanguage.googleapis.com`, modelo flash elegido de la lista) → Groq (OpenAI compatible, visión qwen) → Ollama local. 429 = límite: se salta 1 h. Claves cifradas (safeStorage) en `Recursos/Directos/ia.json`. `plan()` (director) y `judge()` (ojo).
- Transcripción: `whisper.install {model:'small'}` (SHA-1 publicado). `fillSection` transcribe si falta y usa `ctx.timelineFromWords` (alineación tipo diff) y `linesFromWords`.
- `backend/editor-brain.cjs`: `cerebro.json` (dominios, efectos, duraciones, ritmo, retención) y `Banco/` (fotos aprobadas por persona/club/año/rol).
- Ritmo: reacciones automáticas `dato` (sonido «dato») y `tension` (sonido «redoble»); layouts `A` con `rhythm: true` y zoom alterno en huecos > ritmo + 1,5 s.
- `backend/editor-extras.cjs`: revisión final, enganche (IA o regla), miniaturas 1280×720 (sharp).
- Retención: YouTube Analytics `audienceWatchRatio` por `elapsedVideoTimeRatio`.
