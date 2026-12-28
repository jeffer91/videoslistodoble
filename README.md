# 11 Récords Studio

Aplicación de Windows para producir Shorts y compilaciones de fútbol. Edita, transcribe y renderiza localmente. Puedes importar investigación, guiones y planes de Claude Code como archivos JSON.

## Producción guiada

Desde **Inicio → Crear un Short**, escribe el título y continúa a la cámara. Guarda el gancho, el desarrollo y el cierre por separado. Puedes usar el celular o importar una toma desde las opciones de grabación. Inicio permite retomar el último Short pendiente.

En **Revisar Short**, reproduce el montaje. En Gancho o Desarrollo pulsa **Animar imagen**, elige lápiz o pintura, indica el segundo de la toma y selecciona la foto. Studio genera el clip localmente con el motor de Animación y lo incorpora a esa escena. Aprueba el montaje y exporta el MP4. La ficha, el editor detallado y el calendario siguen disponibles.

En **Videos largos**, crea una compilación semanal o por categoría. Ordena los desarrollos y continúa a la introducción y al cierre. Al revisar la compilación verás también las animaciones de cada desarrollo. La exportación horizontal conserva el mínimo de ocho minutos.

### Actualizar la copia de trabajo en Windows

Cierra Studio. En PowerShell, desde la carpeta del repositorio, ejecuta:

~~~powershell
cd D:\videoslistodoble
git pull --ff-only origin main
npm start
~~~

La primera vez que pulses **Animar imagen**, Studio descarga y prepara el motor local si hace falta. Los siguientes arranques reutilizan esa copia. Si usas un intérprete propio, puedes seleccionarlo con `RECORDS_PYTHON`. El instalador de Windows ya incluye el motor.

## Instalar en Windows

1. Descarga el instalador más reciente desde [Releases](https://github.com/jeffer91/videoslistodoble/releases). Cada versión también queda disponible en [Actions](https://github.com/jeffer91/videoslistodoble/actions/workflows/windows-build.yml).
2. Ejecuta **11 Récords Studio Setup** y selecciona una carpeta del disco **D:**.
3. Abre la aplicación. La biblioteca se crea en **D:\11-Records-Studio** y reutiliza los proyectos anteriores. También se guardan allí las preferencias de Electron, la caché de Chromium/GPU, los temporales de Studio y sus registros. En el primer arranque se migran las preferencias antiguas desde AppData sin copiar cachés ni borrar la carpeta original; las variables TEMP/TMP globales de Windows no se modifican.
4. En **Configuración**, sitúa el respaldo en otra carpeta. Pulsa **Instalar Whisper** para descargar una vez el motor y el modelo multilingüe. En otra arquitectura puedes seleccionar manualmente los dos archivos.

El instalador se genera sin firma de editor comercial. Configuración muestra la versión instalada y permite buscar, descargar e instalar actualizaciones desde Releases. Las versiones se publican después de las pruebas sobre la aplicación instalada.

## Producir un Short

1. Crea una idea con fuente y fecha. Al aprobarla, se crea una ficha. Asigna su fecha de producción para que aparezca en Inicio.
2. Escribe el guion por escenas o impórtalo con sus etiquetas. La ficha y la biblioteca conservan la fecha, la etapa y el uso de Claude.
3. Abre el editor y graba el gancho, el desarrollo y el cierre. Elige cámara y micrófono, comprueba el medidor y usa el prompter. La captura genera archivos de 1080 × 1080. Una cámara de menor resolución se escala conservando el encuadre.
4. Pausa, reanuda, revisa y guarda la toma. Si el programa se cerró durante la captura, abre **Recuperar toma** en la ficha. Los fragmentos escritos siguen en disco. También puedes importar videos y crear una copia cuadrada con fondo desenfocado desde la biblioteca del proyecto.
5. Ajusta los cortes, fondo, marco, apoyo visual y texto de cada escena. Desde **Transcripción y plan** puedes generar subtítulos con resaltado palabra por palabra, corregir los tiempos, seleccionar un perfil de voz e insertar rótulos, gráficos y memes.
6. Aprueba las escenas, revisa el montaje y exporta. Puedes **Renderizar vista previa** para ver el montaje de FFmpeg con efectos y audio antes de exportar. La exportación verifica duración, resolución, audio, márgenes de los rótulos generados y reproducción.
7. Abre el MP4 exportado. Genera tres miniaturas y guarda título, descripción y etiquetas por red. Tras la revisión del MP4 puedes aprobar ese archivo y autorizar el envío a cada cuenta.

## Shorts desde el celular (página web)

Abre **[jeffer91.github.io/videoslistodoble/shorts](https://jeffer91.github.io/videoslistodoble/shorts/)** en Chrome (Android) o Safari (iPhone). Puedes añadirla a la pantalla de inicio para usarla como una app.

1. Escribe el título y pega el guion. **Repartir en escenas** reconoce `GANCHO:`, `DESARROLLO:` y `CIERRE:`.
2. Graba el gancho, el desarrollo y el cierre con el teleprompter. Cada escena tiene cuenta atrás, revisión y **Repetir** o **Usar toma**. En ⚙ eliges el micrófono (por ejemplo, el lavalier), la velocidad y el tamaño del texto.
3. Al guardar la tercera toma, el Short se procesa solo:
   - detecta la voz y corta los silencios del inicio, del final y las pausas largas;
   - limpia la voz y la deja en −14 LUFS con picos por debajo de −1 dBFS;
   - escribe los **subtítulos** con Whisper dentro del navegador, palabra por palabra, y corrige la ortografía con tu guion (nombres como «Lewandowski» salen tal como los escribiste);
   - monta el video vertical 1080 × 1920 con fondo desenfocado, marco dorado, título, subtítulos con la palabra activa en dorado, logo, acercamientos en cada corte y el sello «Récord confirmado» al final.
4. **Efectos** (se activan en «Efectos» al crear el Short y con marcas dentro del guion, que el teleprompter no muestra):
   - `[IMAGEN: Estadio Azteca]` pantalla dividida con la foto arriba y tú abajo; `[TITULAR: …]` titular en caja blanca sobre la división;
   - `[DATO: 44 goles]` contador animado con golpe; `[JUGADOR: Kane | Bayern | Inglaterra | 32 años]` ficha; `[VS: Kane 44 goles | Haaland 38 goles]` comparación; `[MARCADOR: México 2-1 Brasil | Final 2005]`; `[MAPA: México]`;
   - `[PASO: Gancho visual]` insignia numerada; `[REC]` visor de cámara; `[TEXTO: fino | grueso]` texto con dos pesos; `[ZOOM]`; `[FLECHA: este es él]`; `[TEMBLOR]`;
   - automáticos: zoom de énfasis, subtítulos «limpios» (1-3 palabras al centro) o «impacto», palabras clave (cifras y nombres) en color, animación pop, sonidos sincronizados, barra de progreso, color uniforme y final en bucle opcional.
   - Las fotos se buscan solas en Wikimedia Commons (licencias libres) o puedes subir las tuyas; al terminar se muestran los créditos para la descripción. «Copiar formato del guion» prepara las instrucciones para pedirle el guion con marcas a Claude.
5. **Compartir** envía el MP4 directamente a TikTok, Instagram o YouTube; también puedes **Descargar** el video.
6. **Corregir subtítulos** permite cambiar cualquier frase y volver a exportar sin repetir la transcripción.

La primera vez que se usan los subtítulos, el navegador descarga el modelo de Whisper desde Hugging Face (calidad *Normal*: `whisper-base`, o *Ligera*: `whisper-tiny`) y lo guarda para las siguientes veces. Con WebGPU se usa la tarjeta gráfica; si no, el procesador. Si la descarga o el modelo fallan, el Short se exporta igual, sin subtítulos.

Todo ocurre en el navegador: los videos se guardan en el propio celular y no se suben a ningún servidor. En navegadores con WebCodecs (Chrome, Edge, Safari 26 o posterior) la exportación es más rápida que el tiempo real y genera MP4 H.264/AAC. En los demás se graba el montaje en tiempo real. Las animaciones de fotos y la publicación automática siguen en Studio para Windows.

Para probarla en el equipo:

~~~bash
npm ci --prefix web-vendor --ignore-scripts   # Transformers.js para los subtítulos
npm run pages                                 # arma el sitio en site/
npm run test:shorts                           # prueba completa en Chrome con cámara y micrófono simulados
~~~

`npm run test:shorts` desactiva los subtítulos salvo que indiques un modelo local con `SHORTS_WHISPER_MODEL_DIR` (carpeta con `Xenova/whisper-tiny/…`); `SHORTS_VOICE_WAV` permite usar una grabación de voz y `SHORTS_TAKE_MS` la duración de cada toma.

## Grabar con el celular

1. En Windows, abre el récord y elige **Gancho**, **Desarrollo** o **Cierre**. Dentro de **Grabación y composición**, pulsa **Grabar con celular** y **Copiar enlace**.
2. Abre tu enlace personal en Safari o Chrome en el celular. Reutiliza ese enlace con la misma instalación de Windows abierta. La [página de la grabadora](https://jeffer91.github.io/videoslistodoble/grabador/) explica cómo conectar si la abres sin el enlace personal.
3. Pulsa **Activar cámara y micrófono** en el celular y concédele acceso al navegador. Conecta tu lavalier al celular antes de activar la captura. Usa el medidor y **Probar micrófono (4 s)** en Windows para escuchar qué entrada se está usando. Si el navegador muestra varias entradas, puedes elegirla desde Windows.
4. Usa la silueta y la línea de los ojos en cualquiera de las dos pantallas. Desde Windows puedes grabar, pausar, reanudar, silenciar el micrófono y detener.
5. Al detener, el celular envía la toma automáticamente. Windows conserva el original y asigna una copia cuadrada **1080 × 1080 con audio** a la escena seleccionada al empezar. Si se interrumpe el envío, conserva abierta la grabadora o vuelve a abrir tu enlace en el mismo navegador. La toma sigue disponible para reintentar (**Transferir**) o guardar una copia en el celular.

El enlace personal da acceso a esa instalación. Guárdalo para tu propio uso. Se necesita internet para enlazar los dispositivos y una ruta WebRTC directa o por retransmisión para transferir. Si una red bloquea WebRTC, prueba con ambos dispositivos en la misma Wi-Fi. GitHub Pages sirve la interfaz y los videos se guardan en la biblioteca local, dentro de **D:\11-Records-Studio**. Mantén abierta la página del celular durante la toma.

## Videos largos

La compilación semanal propone los récords con Short exportado que aún no se usaron en otra semanal. Una compilación temática reúne los de una etiqueta y puede reutilizar récords. La app avisa cuando los desarrollos elegibles alcanzan ocho minutos.

La línea de tiempo permite reordenar los récords y grabar introducción y cierre. El render recompone el material original en 1920 × 1080 y vuelve a leer los cambios de las escenas. Desde la exportación puedes consultar los capítulos con sus tiempos. También se guardan en un TXT junto al MP4.

## Videos semilargos (uno al día, de 3 a 4 minutos)

Para YouTube horizontal, un paso a la vez. Menú **Videos semilargos** → escribe el tema → **Empezar**.

1. **Guion.** «Copiar prompt para la IA», pégalo en Claude, ChatGPT o Gemini y trae el resultado con «Pegar el guion». Viene en 8 secciones, con los llamados a la acción dentro de la historia. Un guion sin secciones también sirve: la app lo divide sola en partes de medio minuto.
2. **Grabar.** Parte por parte; si te equivocas, repites solo esa. Mientras estás aquí la app no hace nada más, y un salto pequeño de imagen ya no detiene la toma: se avisa al revisarla. El teleprompter va ancho y arriba, sin tapar tu cámara; letra, velocidad (palabras por minuto) y ancho se cambian incluso grabando y se recuerdan. Si no se oye tu voz, avisa en grande. Las fuentes que pega la IA («marca.com+2», «[1]», enlaces) se quitan solas del guion.
3. **Cortar.** Quita solo silencios, medidos en la onda: tu voz nunca se toca. Un video y todas las pistas, una debajo de otra. **Espacio** reproduce (salta lo rojo y sigue sola con la siguiente), arrastrar + **Suprimir** corta video y audio, tocar un rojo + **Suprimir** quita ese corte, **↑ ↓** cambian de pista y **Ctrl + Z** deshace. En la pista elegida: **Buscar de nuevo** (borra sus cortes, la analiza desde cero y marca en amarillo, sin cortar, lo que parece dicho dos veces) y **Cortar menos / más**.
4. **Imágenes.** Busca una para cada momento y decide cómo se ve según lo que cuentas: gancho, tensión, emoción o gloria. Toca un momento para verlo tal como saldrá (en YouTube o TikTok) y cambia con un toque la foto, la composición o el overlay: ficha del jugador, marcador, dato gigante, línea de tiempo, año o pregunta. Los overlays salen solos de los datos del guion. Arriba eliges el estilo (Épico, Emotivo o Rápido), el marco, la barra de avance y **tu propio overlay** (PNG transparente, WEBM, MOV o GIF). Después pulsa «Armar el video».
5. **Publicar.** Música original que sigue la historia, título, miniatura y hora de salida. Las partes van de corrido: en el video no se notan. Salen **dos videos**: el acostado (1920 × 1080) y, solo unos segundos o minutos después, el vertical para TikTok (1080 × 1920), con los mismos tiempos, cortes, imágenes y audio. Solo cambia dónde va cada cosa: foto arriba, subtítulos en su franja y tú abajo. El de YouTube lleva la **intro** (después de la primera parte, el gancho) y el **ending** que elijas en la portada de la sección; el vertical va directo, sin ellos.

### Cómo se ve

- **Un cambio cada 2 o 3 segundos**, más rápido en lo emocionante y más lento en lo serio; muchos caen en el golpe de la música.
- **Nunca solo con tu fondo.** Cuando sales tú, vas en uno de seis marcos que rotan (Transmisión, Pizarra, Estadio, Cromo, Marcador, Vestuario) y al lado hay un dato, una foto, un escudo o la frase.
- **Datos dibujados**: anillo, barras, precio, altura, copas, calendario. Solo con cifras que están en el guion.
- **Escudos, banderas y trofeos** al nombrarlos. Las banderas vienen con la app; los escudos se buscan una vez y quedan guardados. Cualquiera se cambia en **Imágenes**.
- **El inicio abre con una imagen de impacto** a pantalla completa (`backend/anime-hero.cjs`): primeros planos de caras, guantes, siluetas, copas… elegida según la frase y el tema.
- **Una de cada cuatro imágenes es anime**, con personajes inventados, y cada dibujo sale una sola vez por video. Si ninguno viene al caso, va una foto o tú con la frase; nunca un jugador de espaldas de relleno. El botón **Anime** dibuja otra.
- **Transiciones entre partes** con voz de mujer («Puesto número cinco»), sin decir el nombre. En un top, el tablero se va llenando y el número 1 tiene su revelación. La primera entra suave si va después de tu intro. Se apagan, se escuchan y cambian de velocidad en **Imágenes**.
- **Sin spoilers**: el gancho no muestra a nadie del top, cada puesto solo enseña lo suyo y el número 1 no sale en las miniaturas.
- **Música** con otra melodía, ritmo e instrumentos en cada parte. Los sonidos de estadio bajan solos cuando hablas.

### Formatos

Al escribir el tema, la app reconoce qué video es y trae listo su prompt, sus partes, sus pantallas, su color, su entrada animada, su música y sus listas de YouTube. Se cambia con un toque. Como son videos cortos, el máximo es **5** puestos, datos, rondas, etc.

| Formato | Tema de ejemplo | En pantalla |
|---|---|---|
| Top | Los mejores arqueros | Número que golpea y ranking final |
| Curiosidades | 5 cosas que no sabías de… | Tarjeta que gira |
| Historia | Messi: el niño que no crecía | Mapa, línea de tiempo y emociones |
| Comparación | Messi vs Cristiano | Pantalla partida y marcador de rondas |
| Récord | El récord de 91 goles | Cifra que cuenta y barras |
| Explicación | Cómo funciona la Champions | Pasos |
| Un día como hoy | Un día como hoy: 22 de junio | Hoja de calendario |
| Noticia | Fichaje de… | Rótulo de noticia |
| El 11 ideal | El 11 ideal de Brasil | Cancha que se llena |
| ¿Qué pasó con…? | Qué pasó con Adriano | De gris a color |
| Mito o verdad | Mito o verdad: … | Sello |
| Adivina quién | Adivina quién: … | Fotos ocultas hasta la respuesta |

El guion empieza con `FORMATO: TOP 5` y cada parte lleva su título (`PUESTO 5 · Iker Casillas`) y una línea que **no se lee**: `PANTALLA: España | 3 Champions`. De ahí salen los datos que aparecen escritos: si algo está mal, corrígelo ahí. En **Publicar** la app marca las listas que le van al video, lo guarda en ellas al subirlo y propone crear una nueva cuando ya hay tres videos que irían juntos. El catálogo completo está en `backend/semi-formats.cjs`.

### Escenas animadas

Dibujos que representan una idea: un jugador frente a tres puertas, una balanza, un muro con un récord… Son 34 y las dibuja la app (`backend/semi-stage.cjs`), sin servicios externos. En el guion van en una línea que **no se lee**, antes de la frase:

`ESCENA: PUERTAS | Mastantuono | Real Madrid | Fiorentina | duda`

El último dato es el final (`gana X`, `si`, `no`, `nadie` o `duda`). Cada cosa cambia cuando la nombras. El prompt ya le explica a la IA cuáles usar y descansa las del video anterior. Si el guion no trae ninguna, la app propone hasta 3 cuando la frase da todos los datos.

- **Fichajes**: Puertas, Imán, Teléfono, Semáforo, Contrato, Subasta, Ajedrez, Maleta y avión, Rompecabezas, Cruce de caminos.
- **Carrera**: Escalera, Montaña, Semilla y árbol, Caída, Ave fénix, Batería, Maletas, Trono.
- **Rivalidad**: Balanza, Cuerda, Ring, Carrera, David y Goliat, Termómetro, Terremoto.
- **Datos**: Muro, Torre de monedas, Vitrina, Reloj, Dominó, Máquina del tiempo.
- **Misterio**: Caja fuerte, Lupa, Expediente.

En **Imágenes** se elige, corrige o quita cualquiera, y se puede subir el escudo de un club una vez para todos los videos.

Puedes volver a cualquier paso: repetir una parte o cambiar su texto conserva las demás con sus cortes e imágenes. Si quieres una foto exacta, escribe `[IMAGEN: Messi debut Barcelona 2004]` antes de la frase: no se lee.

- **Cambiar una imagen**: tócala en **Imágenes** → **Otra**, **Pegar**, **Subir** o **Mejor yo**. Después **Actualizar video**: solo se rehace lo que cambió. Las marcadas con `?` conviene mirarlas.
- **Imágenes**: primero fotos reales cuya fuente nombra a quien mencionas; gráficos propios para cifras y resultados; ilustraciones anime cuando falta una foto; y tú en cámara. Los derechos de las fotos los revisa quien publica.
- **Música**: la compone la app nota por nota (`backend/semi-music.cjs`), sin grabaciones ni muestras de terceros. Sigue la emoción del guion, cambia en los momentos de la historia, baja cuando hablas y es distinta en cada video. **Otra música** hace una versión nueva; **Baja / Normal / Alta** cambia el volumen.
- **YouTube**: usa la conexión de Estadísticas → Conexiones. La publicación la hace YouTube a su hora, aunque el equipo esté apagado.

Los videos se guardan en `Directos/` con `format: "semilargo"` y no aparecen en Videos largos directos. Prueba con ventana: `node tests/semi-desktop.cjs`.

## Videos largos directos

Este apartado sirve para documentales, historias y análisis de varios minutos grabados directamente con la cámara. Es independiente de los Shorts y de las compilaciones. Ábrelo desde **Videos largos directos** en el menú.

1. Crea un proyecto. Se guarda en **D:\11-Records-Studio\Directos** y puedes retomarlo otro día.
2. Sube tu guion o pégalo. Se admiten PDF, Word (.docx), .txt, .md, el texto completo o un solo fragmento. Studio reconoce `━━━` y `SECCIÓN 01 · TÍTULO` y crea una sección por cada una. Los separadores no pasan al teleprompter.
3. Graba cada sección en formato cuadrado con el teleprompter:
   - **A · Automático**: con velocidad, pausa, retroceso y avance.
   - **B · Seguimiento por voz**: avanza mientras hablas. Con Whisper instalado, recoloca la posición también cuando repites una frase.
   Cada sección guarda una sola toma. Si grabas otra, la anterior se conserva hasta que la nueva queda verificada.
   **Subsecciones para tomas cortas**: si una sección es larga, divídela en el guion con líneas `▸ SUBSECCIÓN 1.1 · PAPÁ Y MAMÁ`, `▸ SUBSECCIÓN 1.2 · LOS HERMANOS`… (1.x en la sección 01, 2.x en la 02). Al aplicar el guion, cada subsección queda como una parte propia, agrupada bajo su sección: la grabas, la apruebas, la limpias de ruido y la editas (imágenes, cortes, composición, subtítulos) **por separado**, y puedes repetir cualquiera sin tocar las demás. Nada se une mientras grabas ni editas: las partes se juntan solo al **exportar**, una detrás de otra, con una sola transición, un solo capítulo y la música continua de su sección. El título de la subsección no se lee ni sale en el video.
4. En **Edición**, pulsa **✨ Editar automáticamente** y la app lo hace todo sola:
   - quita silencios y repeticiones, y limpia la voz;
   - aplica el **ritmo**: nunca más de 3, 4 o 5 s (Intenso, Normal o Tranquilo) sin un cambio en pantalla;
   - pone imágenes distintas (ninguna se repite en el video) y **siempre en movimiento** (acercar, alejar, paneo, lápiz, pintura, profundidad 2.5D, jugador destacado e impacto) y, si faltan fotos, zooms a tu cara;
   - añade transiciones con narrador, **Suscríbete** cada 2, 3 o 4 minutos, música y subtítulos;
   - pone **reacciones** en unos pocos momentos (≈ 1 cada 2 min, entre 3 y 8): textos de cómic que saltan («¡INCREÍBLE!», «¡672!», «¿EN SERIO?», «NOOO») con sonidos creados por la app (ding, boing, ba-dum-tss, rasguño de disco, trombón triste, pop) y, si eliges una **📁 Carpeta de memes**, tus memes (imágenes, GIF o videos de hasta 6 s, cada uno una sola vez). Las partes emotivas no llevan reacciones;
   - prepara una **vista previa del video completo**.

   **Por secciones** (la vista principal de Edición) es **edición a mano, una subsección a la vez**. Nada se compone solo: cada parte empieza con tu toma tal cual. A la izquierda está la lista con cada subsección bajo su sección (🎙 falta grabar, ✏️ por editar, ✅ aprobada). Arriba ves el video con la composición en vivo y debajo la onda; a la derecha, el panel del paso en el que estás:
   - **1 · ✂ Limpiar**: **🔇 Detectar silencios** sigue la onda de tu voz cada 10 ms y marca en rojo las pausas y también el **inicio y el final sin voz**. No corta sílabas suaves, finales de palabra, palabras cortas («sí», «y») ni frases dichas bajito, y el zumbido o el ruido del cuarto no lo engañan. Eliges **cuánto cortar**:
     - **Suave**: solo pausas largas;
     - **Normal**: pausas de más de 0,65 s;
     - **Fuerte**: ritmo ágil, pausas de más de 0,45 s.
     Con **▶** escuchas cómo queda cada corte (1,5 s antes y después). «✗ Dejarlo» lo conserva y **🗑** lo elimina si está mal (también «🗑 Eliminar corte» al tocarlo en la onda; se puede deshacer). Las dos cosas se respetan aunque vuelvas a detectar; para cortar a mano arrastras sobre la onda y pulsas **✂ Cortar (audio y video)**;
   - **2 · 🖼 Imágenes y pantalla**: añades fotos con **📋 Pegar** (o Ctrl+V), **📁 Examinar…** o la búsqueda en internet. Van a la 🖼 Bandeja, debajo de la onda; las arrastras a la pista y tocas un bloque para elegir la pantalla y el efecto;
   - **3 · ⭐ Extras**: reacciones en el segundo donde está el video, y tu carpeta de memes.
   Arriba está el **⏱ contador del video final**. Suma la intro, las partes sin lo cortado, las transiciones, la pantalla final y el ending, y cambia al momento cuando cortas o añades algo. A su lado va la duración de **esta parte** (con lo que le quitaste). En la lista de la izquierda cada sección muestra su duración.
   **🎬 Intro y ending del canal**: en la **📚 Biblioteca de clips** guardas una vez tus intros, endings y memes de video (o GIF/imágenes); sirven para todos tus videos. En cada video eliges la intro y el ending en los dos menús de la izquierda.
   - La **intro** va antes de todo.
   - El **ending** va al final, en lugar de la pantalla final generada.
   - Si no son 16:9, se ponen con barras negras.
   - Los **memes** de la biblioteca aparecen en «3 · ⭐ Extras»: «＋ Aquí» los pone en el segundo donde está el video.
   Deshacer y rehacer están siempre arriba de la onda. Bajo el video tienes **▶ Reproducir**, **⏸ Pausa** y **⏹ Detener**, que vuelve al inicio de la parte; la barra espaciadora también reproduce y pausa.
   Debajo de la onda:
   - **Onda de voz (como en Mis récords)**: arrastra sobre la onda para elegir un tramo (o ajusta A y B), escúchalo y pulsa **✂ Cortar (audio y video)**. Los cortes salen en rojo; toca uno para restaurarlo. Hay zoom, y el video en vivo salta los cortes. «🎬 Resultado final» → **🎬 Montar la sección** muestra la sección montada (intro, imágenes animadas, narrador);
   - **Pistas de pantalla e imágenes**: bajo la onda, en el mismo eje de tiempo, la pista **Pantalla** muestra qué se ve en cada momento (solo yo, los dos, yo pequeño, solo imagen, yo + fondo) y la pista **Imágenes** qué foto sale. Toca un bloque para cambiar la distribución, el efecto o quitar la imagen; estíralo por los bordes, arrástralo para moverlo, pártelo en el cursor o quítalo. Arrastra una foto de la **🖼 Bandeja** a la pista (o tócala con un bloque elegido) para ponerla en ese momento. Deshacer y rehacer valen también para la pantalla;
   - **Aprobar paso a paso (v0.30)**
     - **Cada parte tiene tres ✅**: Limpiar, Imágenes y Extras.
     - **«✅ Aprobar»** aprueba el paso en el que estás y te lleva a la siguiente parte **en el mismo paso**. Al terminar un paso en todas las partes, pasa solo al siguiente paso.
     - **Moverte**: ◀ ▶ recorren las partes. En la lista (☰), cada parte muestra sus marcas ✂ 🖼 ⭐ en verde (aprobado) o gris (pendiente).
     - **Si cambias algo de un paso aprobado**, se le quita el ✅ para que lo revises otra vez. «✏️ Editar de nuevo» lo desaprueba a mano.
     - **Lo aprobado antes** de esta versión cuenta como Limpiar aprobado.
   - **🔎 Búsqueda inteligente (v0.31)**: un botón en Imágenes llena toda la sección (con sus partes) de fotos.
     - **Contexto**: lee el guion y consulta Wikidata (quién es, nacimiento, clubes y años), así «Messi» no trae un mesero. Entiende años, temporadas («2008-09») y «a los 21 años».
     - **Fuentes sin claves**: Bing, DuckDuckGo, Yandex, Google, medios deportivos/X/Reddit/Pinterest vía Bing y Wikimedia Commons, desde la sesión del navegador de la app. Si un buscador pide captcha, la app ofrece abrir su ventana una vez.
     - **Fotos grandes**: prefiere ≥1600 px, descarta las menores de 1000 px, bancos con marca de agua, logos y duplicadas (huella dHash). Las muy panorámicas o muy altas se recortan solas hacia lo importante.
     - **Tiempo**: sin transcribir; reparte el guion sobre la voz (o usa el registro del teleprompter, casi exacto). Cada foto entra ~1,2 s antes de nombrarla y dura ~6 s; en opiniones sigues tú en cámara. Al menos 3 por sección.
     - **Variado**: composición según la forma de la foto, lado al azar y efecto que rota.
     - **🔄 Otra** en cada foto puesta sola: cambia la foto sin mover su tiempo. Las fotos que pusiste tú se respetan.
     - El teleprompter guarda qué palabra leías en cada momento de la grabación.
   - **Búsqueda con tema (v0.34.1)**: la sección define de quién y de qué partido hablas. Si el guion no dice el rival o el año, se buscan en la Wikipedia del jugador. Cada foto tiene que nombrar al protagonista (con apellidos ambiguos como «Valencia», además el nombre o su equipo); una selección o un club nunca es el protagonista. Las fotos del partido salen con ✔ y el porqué; las sueltas del jugador, con ⚠ Revisar. Si no hay foto fiable, va una tarjeta, nunca otro jugador.
   - **Orquestador y conexiones (v0.37)**:
     - **Configuración → 🔌 Conexiones de IA y memes**: «Conectar», copias la clave en la página que se abre y al volver la app la detecta sola del portapapeles, la prueba y queda en verde (Gemini, Groq, GIPHY, Klipy; IA local con Ollama). Whisper «small» se instala solo al abrir la app.
     - **El orquestador** decide cada momento: foto del jugador de esa época, **foto del partido** (los dos equipos), **marcador con escudos**, **escudo** al nombrar un equipo, **dato**, **emoji** (Twemoji, CC-BY 4.0), **pegatina** («¡GOLAZO!», «¡REMONTADA!»), **meme** o tú en cámara; cada cosa con su sonido. Los datos, emojis y escudos **recomponen la pantalla** (tú a un lado, la tarjeta en el hueco): nunca encima de tu cara.
     - Con IA: plan + **revisor** (segunda pasada), con **ejemplos de tus secciones aprobadas** y tus preferencias aprendidas. Reglas duras: época, cara libre, emoji cada ≥ 8 s, meme cada ≥ 25 s.
     - **Catálogo de memes automático**: ~70 situaciones de fútbol; con GIPHY o Klipy se llena solo en segundo plano, elige por la frase, no repite y anota los que faltan. Prioriza stickers y GIFs cortos sin audio.
   - **🧠 Editor inteligente (v0.36)**, todo gratis:
     - **Escucha**: Whisper en tu PC transcribe cada parte (modelo «small», 466 MB, botón en 🧠 IA del editor). El guion se alinea con lo que dijiste: las fotos entran en el segundo exacto y lo improvisado también cuenta.
     - **Entiende (director)**: con tu clave gratuita de **Gemini** (principal) o **Groq** (respaldo automático si una llega a su límite) la IA lee sección, subsección y lo que dijiste, y decide qué va, dónde y cuándo (foto de esa época, dato, tarjeta o tú en cámara). IA local opcional y gratis con **Ollama** (3–5 GB). Sin IA, todo sigue con las reglas.
     - **Ojo**: la IA mira las mejores miniaturas y elige la de esa persona en esa época (no de entrenador si hablas de cuando jugaba).
     - **Ritmo cada ~5 s**: rótulo con sonido cuando dices una cifra, redoble antes de «y entonces…», zooms a tu cara en los huecos largos y **mapa de aburrimiento** (barra roja donde pasan más de 6 s sin cambios).
     - **Cerebro que aprende** de tus correcciones (fuentes que eliges, efectos que cambias, duración) y de la **retención de YouTube**; al aprobar «🖼 Imágenes», las fotos pasan a tu **banco por jugador y época** para los próximos videos.
     - **Búsqueda mientras grabas**, **revisión final** antes de exportar, **enganche de los primeros 5 s** y **3 miniaturas** (foto fuerte + tu cara + texto) que se suben al publicar.
   - **Fotos por persona y época (v0.35)**: cada frase usa a la persona que nombra (nombres completos como «Miguel Alberto Nicolau») y su época: club y años de su historial; si hablas de cuando jugaba, fuera las fotos de entrenador o de otros años. El club del guion manda (fichajes recientes que la enciclopedia aún no tiene) y los hechos recientes se completan con Google Noticias (rival, torneo, fecha). Google Imágenes se lee dentro de la app; la prensa sube y las miniaturas de redes bajan. En cada foto automática: **🖼 Elegir** (tira con todas las candidatas, un clic) y **🌐 Google** (Google Imágenes con la búsqueda del momento: clic derecho → «Usar esta foto en este momento»).
   - **⚽ Partidos · chat, música y miniatura (v0.34)**: chat del live siempre en pantalla (filtro de links y palabras, 🙈 ocultar, ⭐ destacar), Super Chats y nuevos miembros con banner y sonido, votación «!mvp» con barra en vivo, lectura del chat de un live hecho con OBS, música gratis en la cuenta atrás y el descanso mezclada con tu micrófono, y miniatura con tu cámara.
   - **Extras más completos (v0.33)**
     - **🎵 Música sugerida** por sección según el guion (épica, emotiva, tensión o ambiental), con el porqué; se cambia con un clic.
     - **📣 Pista de llamados a la acción**: ves los de tu voz, del guion y los automáticos; pones los tuyos donde está el video (Suscríbete, Like o Comenta con tu pregunta) y quitas o recuperas los que no quieras.
     - **✨ Sugerencias de memes y reacciones** en los momentos graciosos o emotivos del guion: usa un meme de tu biblioteca si su nombre encaja o un texto con sonido de la app. «＋» o «Poner todas».
     - **Narrador más grave** en los títulos (Grave por defecto; también Documental o Tráiler).
     - **Pantalla final con foto**: la mejor foto del video de fondo (o la que elijas, o el estadio).
     - **✨ Mejorar la voz al exportar**: quita eses que silban, iguala el volumen y da presencia (activado por defecto, se puede apagar en Audio).
     - **Búsqueda de fotos más fiable**: DuckDuckGo y Yandex primero (los que mejor responden), y Wikimedia con su agente propio para que no bloquee.
   - **Cuando no hay la foto exacta (v0.32)**: la búsqueda inteligente pone otra cosa en vez de dejar el hueco, en un orden que sigue a la frase. Todo es ligero, sin modelos ni descargas grandes.
     - **Tarjetas propias** (1920×1080): dato, comparativa, marcador de TV, vitrina de trofeos, versus, cita, pizarra táctica, mapa (países en 60 KB), fecha y lugar, trayectoria, carta del jugador, camiseta y silueta misteriosa.
     - **Escudos, banderas y retratos** se bajan al momento desde Wikimedia, solo los que hacen falta, y quedan en caché.
     - **El jugador con gracia** cuando ya hay una foto suya: 🎈 cabezón que rebota, 🗣️ cabeza que habla con tu voz, ✨ símbolos de anime según la emoción (feliz, triste, enojado, sorpresa, duda, amor) y ❓ silueta que se revela.
     - **Estilos nuevos**: cómic, pop art, acuarela y boceto. **Animados**: confeti, fuego y rayos. La frase los pide sola: campeón → confeti, racha → fuego, polémica → rayos.
     - **🔄 Otra** recorre las alternativas cuando ya no quedan fotos (dice cuál puso).
   - **Imágenes y Extras sin cortes a la vista (v0.30.2)**: los cortes de Limpiar ya no se dibujan ahí. La onda, la pista de fotos y el reloj muestran solo lo que queda en el video, sin huecos.
   - **Efectos de foto (v0.30)**
     - **Lápiz dibujando**: un lápiz de grafito grande y realista (madera, virola, goma y sombra) traza el contorno, sombrea y al final aparece el color.
     - **Lápices de colores** (antes «Pintura»): el lápiz de grafito dibuja el contorno y luego **varios lápices de colores a la vez**, cada uno del color de su zona, colorean la foto.
     - **12 efectos llamativos nuevos**: pegatina recortada, foco de estadio, marcador de análisis, recorte de periódico, polaroid que se revela, cromo de álbum, repetición VAR, sale del marco (3D), duotono del club (eliges los dos colores), película antigua, tinta que se expande y mosaico que se arma.
     - **El efecto va variando solo** al soltar cada foto: no repite los dos anteriores, mete uno llamativo más o menos cada tres fotos y nunca pone dos dibujos seguidos. Lo cambias cuando quieras.
     - **En el editor en vivo se ve el efecto real**: la app lo prepara en segundo plano y, mientras tanto, muestra una versión rápida que empieza en papel en blanco.
     - **Cada efecto trae su sonido**: lápiz rayando, lápices de colores, tijera, foco, plumón, papel, cámara, carta, pitido de TV, salto, proyector, gotas y fichas. «⋯ → 🔇» lo silencia en una foto.
   - **Edición compacta (v0.29)**: todo en una pantalla, sin bajar.
     - **Arriba, una sola barra**: la parte que editas (☰ abre la lista de secciones, la intro/ending, la biblioteca y «Video completo»), los pasos **1 · Limpiar / 2 · Imágenes / 3 · Extras**, el reloj, «En vivo / Final», 🎙 regrabar y **✅ Aprobar**.
     - **Centro**: el video en vivo y, a su lado, el panel del paso. En Imágenes ese panel es la **bandeja**, con pegar, examinar, buscar y clip.
     - **Debajo**: la onda y **una sola pista de fotos**. Donde no hay fotos sales solo tú.
     - **Cómo se usan las fotos**:
       - arrastras una foto a la pista (o encima de otra para cambiarla);
       - la estiras por los bordes o la mueves;
       - la quitas con ✕ o con **Supr**.
     - **Al tocar una foto de la pista** aparece una sola barra con:
       - **13 composiciones en dibujos**: las 9 por forma más 4 en espejo, primero las que van con la forma de la foto;
       - el efecto (al soltar ya lleva «Acercar»);
       - ✂ Recortar;
       - «⋯» con la intensidad, los tiempos exactos y partir.
   - **🧠 Corte inteligente que aprende (v0.28)**: al abrir una parte grabada, la app **detecta y aplica los cortes sola**.
     - **Qué busca**: pausas, respiraciones, muletillas («eeh», «mmm»), clics o ruidos, frases repetidas (por parecido de la onda) y lo que sobra al **inicio y final de la toma** (el clic, la respiración o el «ok» antes de hablar).
     - **Cómo lo marca**: lo seguro va en rojo (se corta); lo dudoso va en **amarillo como sugerencia** (no se corta hasta que pulses «✓ Cortar»).
     - **Cómo la corriges**:
       - 🗑 o «✗ Dejarlo» = corte malo;
       - «✓ Cortar» en una sugerencia = bueno;
       - ✂ tus cortes = lo que faltó;
       - **↔ Ajustar el corte a A–B** (eliges el corte, mueves A y B) = el margen que quieres antes y después de la voz.
     - **Cuándo aprende**: al **✅ Aprobar** cada parte. La siguiente parte, o **🧠 Volver a detectar**, ya usa lo aprendido. Volver a detectar también aprende antes de lo que corregiste en esa parte.
     - **🧠 Lo que aprendí**: muestra las reglas en palabras sencillas (por ejemplo «Corto las pausas desde 0,55 s», «Respiraciones: los dejo») y la **precisión** de las últimas partes. Desde ahí puedes apagarlo, olvidar un micrófono o **empezar de cero**.
     - **Dónde aprende**: aprende **por micrófono** y todo se queda en tu PC (`Recursos/Directos/corte-inteligente.json`). La primera vez arranca solo con las partes ya aprobadas de tus proyectos anteriores; «Empezar de cero» lo evita.
   - **✂ Recorte y composición por forma (v0.27)**: cada foto o clip se recorta **a mano** (botón ✂ en la bandeja o **✂ Recortar** en el bloque) con un marco libre que mueves y estiras por las esquinas, o con los atajos **1:1**, **16:9** y **9:16 (TikTok)**. La forma del recorte decide la familia y tú eliges una de sus 3 composiciones:
     - **Cuadrada** (entre 4:5 y 5:4): *Yo + foto al lado*, *Foto grande + yo*, *Solo foto, con fondo*;
     - **Horizontal**: *Completa + yo pequeño*, *Solo foto*, *Foto + yo en franja*;
     - **Vertical**: *Yo + vertical al lado*, *Pantalla dividida* (tú y la foto en mitades iguales), *Vertical centrada + yo* (con la misma foto desenfocada de fondo).
     Si al recortar otra vez la foto cambia de familia, la app te pide elegir una composición nueva. La foto **nunca se deforma ni se recorta sola**. Las 5 distribuciones de siempre siguen para los momentos sin foto.
   - **⏱ Duración de cada imagen**: en el bloque elegido ajustas **Empieza**, **Termina** y **Dura**, con **−0,5 / +0,5** y **⤓ Empieza aquí / Termina aquí** (donde está el video). La pista **Imágenes** es más alta y muestra la miniatura y los segundos. La animación se adapta a la duración; eliges su dirección (acercar, alejar, paneo → o ←…) y su **intensidad** (suave, normal o fuerte). Si una imagen dura más de 5 s sale un aviso (no te bloquea).
   - **🎞 Clips de video**: «🎞 Clips de un video» en la bandeja abre un video y te deja marcar tramos de **hasta 4 s** (inicio y fin, ⤓ aquí, ▶ ver el clip). Puedes sacar **varios clips** del mismo video. Los clips van **siempre sin sonido** y se usan igual que una foto: recorte, composición y duración (si el bloque dura más que el clip, el clip se repite).
   - **Composición en vivo**: el video de arriba ya se ve como quedará: el fondo real, tu cámara en su sitio y tamaño (centro, al lado, recuadro pequeño, abajo o escondida en «Solo imagen»), la foto del momento con su movimiento, el zoom a la cara y las reacciones. Lápiz, pintura y los demás efectos animados se muestran aproximados; el resultado exacto está en «🎬 Resultado final». «🎥 Solo cámara» enseña la toma tal cual;
   **✅ Aprobar y seguir** aprueba solo esa subsección y pasa a la siguiente parte grabada. **✏️ Editar de nuevo** la desbloquea, y regrabarla también la desaprueba (solo a ella). Las partes se unen al exportar. En **Video completo** revisas todo el video junto, en 5 pasos (**Limpiar → Imágenes → Diversión → Música → Exportar**). Cada paso es una lista de lo que hizo la app, con ✓ dejar, ✗ quitar y ✎ cambiar; al tocar un momento, el video salta ahí. **🎙 Volver a grabar esta parte** y **🎙 Regrabar desde aquí** te llevan a grabar lo que no te gustó. Tras aprobar, la app vuelve a editar solo esa parte. Nada se exporta hasta que lo pidas.
   En **Ajuste fino** queda el editor detallado, donde cambias la distribución en cualquier momento de la toma:
   - A · presentador grande;
   - B · presentador e imagen;
   - C · presentador en una esquina;
   - D · imagen a pantalla completa;
   - E · fondo deportivo.
   **Narrador en las transiciones**: en cada sección (no en la introducción) una voz dice el título de la transición, por ejemplo «Padres de la Patria», mientras corre la cartela con una **música de tráiler impactante**. Esa música es gratis porque la app la crea en tu equipo. La voz entra a los 0,7 s, después del golpe inicial; la música baja sola mientras habla y la cartela se alarga si hace falta para que la frase quepa (máximo 10 s). Pulsa **🎙 Escuchar narrador** en la transición para oírlo. La voz es Piper con el modelo masculino es_MX-claude-high (calidad alta, español latino): se descarga una sola vez junto con el motor (≈ 85 MB) y después funciona sin internet. Puedes desactivar el narrador o la música en cada transición.
   **Proponer composición** analiza la narración y sugiere cambios editables. **Detectar menciones** busca fotos con licencia libre en Wikimedia Commons; también puedes subir las tuyas. Configura además la transición de cada sección.
5. En **Música y efectos**, elige la música de cada sección. Studio crea la música y los efectos en tu equipo y añade ducking automático. La **transcripción es opcional y está apagada**: no hace falta Whisper. Si la activas en **Configurar** del piloto, aparece la pestaña **Subtítulos** para transcribir, corregir y elegir el .srt o los subtítulos integrados.
6. En **Exportar y publicar**, genera una vista previa rápida o el MP4 final de 1920 × 1080 con los capítulos calculados. Después puedes publicarlo en YouTube con la autorización oficial de Google.

El **piloto automático** viene **apagado** (la edición es a mano) y su barra no se muestra. Si alguien lo enciende en los ajustes del proyecto, hace esto:

- **Tú marcas el ritmo**: cada toma, se detenga sola o con «Detener», queda en revisión. **✓ Aprobar** la guarda y deja lista la siguiente parte, con un aviso de descanso y **sin cuenta atrás**: toma agua o lee el texto. No se graba nada hasta que pulses **● Grabar**; entonces hay una cuenta de 3 s que puedes cancelar.
- **Al guardar cada toma**, Studio:
  - corta los silencios por el sonido, sin transcribir (con la transcripción opcional activada también quita muletillas y frases repetidas);
  - limpia la voz;
  - busca fotos, primero en tu **biblioteca de fotos** y después en internet;
  - crea los gráficos de las cifras y compone la sección;
  - añade los llamados a la acción.
- **Con todo grabado**, rellena el título, la descripción y las etiquetas de YouTube y te avisa. **Nunca une ni exporta por su cuenta**: el video final se arma al pulsar **Exportar**, cuando ya revisaste y editaste todo.

Pide el guion a Claude con el botón **📋 Copiar formato del guion**: copia al portapapeles de Windows las instrucciones con el tema del proyecto, las subsecciones 1.1, 1.2… y marcas como `[IMAGEN: Harry Kane Bayern]`, `[DATO: 44 goles]` o `[PREGUNTA: ¿Kane ganará la Champions?]`.

Detalles técnicos, funciones locales o con internet y pruebas: [Requisitos de Videos largos directos](REQUISITOS_VIDEOS_LARGOS_DIRECTOS.md).

## ⚽ Partidos (lives de análisis post-partido)

Sección aparte para preparar y hacer **lives en YouTube** analizando un partido que ya se jugó. Va por fases; esta primera prepara los datos del partido.

**1 · Partido.** Tres bloques, cada uno con **📋 Copiar formato** y **📥 Pegar**. «Copiar formato» copia unas instrucciones para ChatGPT (u otra IA): se las pegas diciendo qué partido es, copias su respuesta y pulsas «Pegar».
- **👥 Alineaciones y datos del partido**: liga, fecha, estadio y árbitro. De cada equipo: color (lo pones tú en hexadecimal), formación, entrenador, titulares con dorsal, nombre y posición (el capitán con «(c)») y suplentes.
- **📋 Lo que pasó en el partido**: GOL, AUTOGOL, PENAL FALLADO, AMARILLA, SEGUNDA AMARILLA, ROJA, CAMBIO, VAR, LESION y CLAVE, con su minuto (también `45+2'`) y, al final, `FINAL: Local 2-1 Visitante` para comprobar.
- **📊 Estadísticas**: `POSESIÓN: 62 - 38`, xG, tiros, córners…

La app revisa todo y avisa de lo que no cuadra:
- que no haya 11 titulares;
- un dorsal repetido;
- una formación que no suma 10;
- un cambio con alguien que no estaba en la cancha;
- un marcador distinto al FINAL.

Cualquier texto se corrige a mano en «✏️ Ver y editar».

A la derecha verás:
- El **marcador** con los escudos. El escudo se pega o se elige una vez por equipo y sirve para todos sus partidos.
- La **cancha con las dos formaciones**: número y apellido de cada jugador, en sus colores. Con el **deslizador de minuto** ves quién estaba jugando en cada momento, con los cambios y las expulsiones ya aplicados.
- Los **momentos clave** del live: Previa, un bloque por cada gol o expulsión con lo que pasó en esos minutos, y Conclusión.
- Los eventos y las barras de estadísticas.

**2 · 🔴 Estudio en vivo.** Arriba está la barra de dispositivos y grabación:
- Eliges tu **cámara y micrófono USB**; la app los recuerda.
- Ves el **nivel del micrófono** (verde bien, rojo saturado) y lo **silencias con M**. Mientras está silenciado sale un aviso rojo grande que solo ves tú.

Debajo tienes dos pantallas:
- **Vista previa:** preparas la escena siguiente.
- **Al aire:** lo que ve la gente y lo que se graba.

Escenas: **1 Empezamos en…** (cuenta atrás con los escudos), **2 Previa** (alineaciones en la cancha con tu cámara al lado), **3 Solo yo**, **4 Descanso** y **5 Final**. Las teclas 1–5 la ponen en vista previa y **Enter** la pasa al aire.

Siempre encima, cada uno con su casilla:
- el **marcador** del momento que eliges en la chuleta;
- tu **logo**, tu **rótulo @canal** y tu **overlay PNG** (1920 × 1080 con transparencia);
- el **banner del patrocinador**;
- **🔔 Suscríbete**, que se lanza con **S**.

En la **chuleta** (solo la ves tú), **📣** muestra un evento en pantalla como tarjeta, por ejemplo «⚽ 12' GOL · Lewandowski».

**● Grabar en mi PC** guarda el live en `Partidos/<partido>/Lives/`, en 1080p con tu voz. Con **K** marcas ⭐ momentos para sacar Shorts después. La marca del canal se configura una vez en «🎨 Marca y overlay» y sirve para todos los partidos.

**Pizarra, jugador, estadísticas y notas.** Las escenas ahora son 9 (teclas 1–9):

| Tecla | Escena |
|---|---|
| 1 | Empezamos en… |
| 2 | Previa |
| 3 | Solo yo |
| 4 | **Pizarra** |
| 5 | **Yo + jugador** |
| 6 | **Estadísticas** |
| 7 | **Notas** |
| 8 | Descanso |
| 9 | Final |

- **🧭 Pizarra táctica**: lo que haces se ve al momento en el live.
  - Herramientas: arrastras los jugadores (número y apellido), pones el ⚽ balón y dibujas **pases** (flecha), **desmarques** (flecha punteada), la **línea defensiva** y **zonas** (rectángulo u óvalo). También puedes **resaltar** a un jugador (aro que parpadea) y **borrar** lo que sobre.
  - Opciones: cancha completa o media cancha, los dos equipos o uno, y el **minuto**, con los cambios y las expulsiones aplicados. Al elegir un bloque en la chuleta, la pizarra se pone en su minuto.
  - Guardas **jugadas preparadas** con nombre y las cargas con un clic.
- **🌟 Yo + jugador**: eliges el jugador y la etiqueta (Mejor jugador de la cancha, El más joven, El tronco, Figura del partido, Decepción, Gol del partido o las tuyas, que quedan guardadas). Le pegas o eliges su foto, que queda en tu **biblioteca de jugadores** para la próxima vez. Sale tu cámara a un lado y la tarjeta del jugador al otro, con dorsal, escudo y su nota.
- **📝 Notas**: pones la nota (1–10, en medios puntos) a los que jugaron de cada equipo mientras hablas. La escena las muestra en verde, amarillo o rojo.
- **Estadísticas**: barras comparativas en los colores de cada equipo, con tu cámara en una esquina.

**📡 Transmitir en YouTube.** Arriba del estudio está el panel de YouTube. Usa el mismo canal y permiso que «Publicar»; si todavía no está conectado, pegas el ID y el secreto de tu cliente OAuth de escritorio y pulsas «Conectar con Google».
1. Revisa el **título** y la **descripción**, que salen solos del partido (resultado, goles, liga y tu @canal), y elige:
   - **privacidad**: la primera vez, «No listado»;
   - **latencia**: normal, baja o ultrabaja si quieres más chat;
   - **calidad**: 1080p o 720p si tu internet va justo.
2. **1 · Preparar live** crea el live en tu canal, con la **miniatura** del partido (escudos, resultado y «Análisis en vivo»), y te da el enlace para compartirlo.
3. **🔴 Empezar transmisión** envía lo que está «al aire», y YouTube sale en vivo solo en unos segundos. Ves la señal, su salud, el estado (🔴 EN VIVO), la velocidad y el codificador (la tarjeta gráfica si tienes NVIDIA, Intel o AMD).
   - **Si se corta el internet**, la app vuelve a conectar sola. El live no se cierra, porque YouTube espera la señal.
   - **Si la conexión se queda colgada**, un vigilante lo detecta a los 12 s y reconecta.
4. **⏹ Terminar live** corta la señal y cierra el live en YouTube.

Antes del primer live, activa los directos en YouTube Studio; la primera vez tarda hasta 24 h. En «¿Google te pide volver a conectar cada 7 días?» tienes los pasos para pasar tu cliente de Google a «En producción».

Lo que viene en las siguientes fases está en `REQUISITOS_PARTIDOS.md`:
- la cancha táctica con líneas y zonas, «Yo + jugador» y las notas;
- la conexión directa con YouTube;
- el chat en pantalla con filtro y votaciones, y la música y los sonidos gratis.

## Estadísticas

**Estadísticas** es una sección propia, separada de la producción, con cuatro pestañas:

| Pestaña | Para qué sirve |
| --- | --- |
| **Resumen** | Vistas, publicaciones, promedio por video, interacción y seguidores. Compara **Shorts y Reels** con **videos largos**, muestra las vistas por semana, una tarjeta por red, los videos con más vistas y qué temas y jugadores funcionan mejor. |
| **Central de datos** | Conclusiones automáticas (red más fuerte, quién crece, Shorts frente a largos, videos que despegaron o no arrancan, mejor día y hora, temas que más atraen), comparativa por red, curva de crecimiento de seguidores y vistas, el mismo récord en las cuatro redes, y videos en subida. |
| **Videos** | Tabla de todas las publicaciones con búsqueda, orden por cualquier columna y detalle con el historial de cada medición. |
| **Conexiones** | Asistente paso a paso para conectar cada red por su API oficial, con enlaces a cada página, prueba de conexión y estado del acceso. |
| **Lector de navegador** | Lectura supervisada de YouTube Studio, TikTok Studio, Instagram y Meta Business Suite para completar lo que la API no entrega. |

Todos los filtros (formato, red, período y categoría) se aplican a la vez. Se considera Short o Reel todo video de hasta 3 minutos; los publicados desde Studio usan su tipo real.

### Conectar cada red

Cada red se configura una sola vez desde **Estadísticas → Conexiones → Conectar paso a paso**. Los accesos se guardan con el cifrado del equipo y sirven también para publicar. Al mover la biblioteca a otro equipo hay que volver a conectarlas.

| Red | Qué entrega | Qué necesitas |
| --- | --- | --- |
| YouTube | Vistas, me gusta, comentarios, compartidos, minutos vistos, retención y suscriptores | Proyecto de Google Cloud con YouTube Data API v3 y YouTube Analytics API, y un cliente OAuth de escritorio. Publica la pantalla de consentimiento para que Google no pida autorizar cada 7 días. |
| Instagram | Vistas, alcance, me gusta, comentarios, guardados, compartidos y tiempo medio visto | Cuenta profesional y un token de la **API de Instagram con inicio de sesión de Instagram** (no necesita página de Facebook). Studio renueva el token de 60 días automáticamente. El método anterior con página de Facebook sigue disponible. |
| Facebook | Vistas, reacciones, comentarios, compartidos y tiempo medio visto de videos y Reels de la página | App de Meta (App ID y App Secret) y un token de usuario del Explorador con pages_show_list, pages_read_engagement y read_insights. Studio lo amplía y guarda un acceso de página que no caduca. Los grupos no tienen API. |
| TikTok | Vistas, me gusta, comentarios, compartidos y seguidores | App en TikTok for Developers en modo Sandbox con Login Kit (plataforma Desktop, dirección `http://127.0.0.1:*/callback/`) y Display API, y tu cuenta como usuario de prueba. Pulsa **Autorizar TikTok**: Studio obtiene y renueva los accesos solo. El tiempo visto se completa con el lector de navegador. |

**Sincronizar ahora** recorre todas las páginas de resultados de cada cuenta, incluidos los videos publicados fuera de Studio. Con la app abierta se sincroniza sola una vez por semana. Cada lectura añade una medición fechada: un cero válido se conserva y un campo ausente no borra el último valor conocido. **Exportar para Claude** genera un JSON con las fechas, las métricas y su procedencia.

El **lector de navegador** abre Edge o Chrome con un perfil propio por red y lo cierra de forma ordenada para que la sesión quede guardada (solo pide contraseña y código la primera vez) y prepara Python y Playwright la primera vez. Inicia sesión, abre el listado indicado y pulsa **Leer videos**. Si un video ya llegó por API, la lectura se suma a la misma ficha. Los cambios de diseño de cada red pueden afectar a la lectura y las cifras abreviadas («1,2 K») se guardan con su texto original.

Cada lectura (API o navegador) guarda una **foto diaria por red** con seguidores, vistas acumuladas y número de videos: es la base de las curvas de crecimiento. El lector de navegador recorre solo el contenido de cada red, abre la analítica de cada video y usa un diccionario común (por ejemplo, «Reacciones» = me gusta, «Favoritos» = guardados) para que las cuatro redes guarden las mismas métricas: vistas, me gusta, comentarios, compartidos, guardados, alcance, tiempo medio visto, % que vio el video completo y seguidores nuevos.

### Copia en Firebase

**Estadísticas → Conexiones → Base de datos en la nube** sube una copia a Firebase Realtime Database después de cada lectura, **sin cuentas ni inicio de sesión**:

1. Pega el bloque `firebaseConfig` de la consola de Firebase y pulsa **Conectar Firebase**.
2. Studio genera una **clave de datos** secreta y guarda todo en `estudios/<clave>`: `videos`, `mediciones` (historial con fecha), `crecimiento` (foto diaria por red) y `cuentas`.
3. En Realtime Database → Reglas, pega las reglas que muestra Studio y pulsa Publicar. Solo abren la carpeta de tu clave: quien no la conozca no puede leer ni borrar nada. Las reglas del «modo de prueba» vencen a los 30 días y después Firebase rechaza todas las escrituras. Si prefieres la base totalmente abierta, Studio también muestra esas reglas.

Para usar la misma copia en otro equipo, copia la clave de datos y pégala al conectar. La clave se guarda cifrada en el equipo y los datos locales siguen siendo la fuente principal.

El alcance y las pruebas de aceptación del módulo están en [Requisitos de Estadísticas](REQUISITOS_ESTADISTICAS.md).

### Publicación automática

**Publicación automática** (menú lateral) publica los videos que ya revisaste y aprobaste en la pantalla de entrega, en los horarios que elijas para cada red y sin repetir contenido:

- **Sin repetir:** el mismo archivo (o su huella SHA-256) solo va una vez a cada cuenta, el mismo récord solo se publica una vez por red, y si las estadísticas muestran un video con el mismo título ya publicado a mano, tampoco se programa. Un envío automático cancelado no se vuelve a programar en esa red.
- **Adaptado a cada red:** título dentro de su límite, #Shorts en YouTube, #Reels en Instagram, hashtags del récord y fijos hasta el máximo de cada red, y una frase final distinta por red.
- **Requisitos que comprueba antes de programar:** duración, formato vertical u horizontal y límites diarios (Studio se queda por debajo de los de cada plataforma).
- La app planifica cada 10 minutos mientras está abierta; la cola reintenta y registra el enlace publicado.

Por defecto Studio **publica por navegador**: abre Edge o Chrome con el perfil propio de cada red (el mismo del lector de estadísticas, con la sesión ya iniciada) y publica desde la web, como si lo hicieras tú. No hace falta conectar cuentas por API ni pasar auditorías.

| Red | Por navegador | Por API (opcional) |
| --- | --- | --- |
| YouTube | YouTube Studio: título, descripción, «No es para niños» y visibilidad. Espera a que termine la carga antes de publicar. | Bloqueado como privado hasta la auditoría de Google. |
| TikTok | TikTok Studio: texto con hashtags y Publicar cuando el video está procesado. | Borrador sin auditoría; directo con auditoría o Ayrshare. |
| Instagram | Crear → Reel con su texto y Compartir. | Reel con instagram_business_content_publish. |
| Facebook | Meta Business Suite: Reel (hasta 90 s en vertical) o video de la página, y opcionalmente también en tu grupo. | Página con pages_manage_posts; los grupos no tienen API. |

- **Probar sin publicar** (en cada red) hace todo excepto pulsar el botón final, con el último video apto. YouTube deja un borrador privado que puedes borrar.
- El lector y el publicador nunca usan el navegador a la vez: si está ocupado, la publicación espera 5 minutos.
- Si algo falla antes de publicar, el envío queda como «Falló» con una captura de la pantalla. Si ya se pulsó Publicar y no llegó la confirmación, queda como «Revisar» y no se reintenta solo, para no duplicar.
- Publicar de forma automatizada desde la web puede hacer que una red pida verificaciones; cuando una red cambia su diseño puede hacer falta ajustar el publicador.

### Publicar en las redes

Las mismas conexiones permiten publicar desde Studio.

| Red | Configuración | Portada |
| --- | --- | --- |
| YouTube | Activa YouTube Data API v3 y YouTube Analytics API en Google Cloud. Crea un cliente OAuth de escritorio y autoriza el canal desde la app. | Miniatura generada o la predeterminada del video. |
| TikTok | Vincula TikTok en un perfil de Ayrshare con acceso a su API e introduce su clave. Un cliente propio requiere los permisos de TikTok para publicar y consultar videos. | Variante generada vía Ayrshare o fotograma por tiempo. |
| Instagram | Con el token de inicio de sesión de Instagram añade instagram_business_content_publish. Con el método anterior (página de Facebook) usa instagram_basic, instagram_content_publish e instagram_manage_insights. | Fotograma o URL HTTPS de una imagen para la portada. |

TikTok reserva la publicación directa pública a clientes que cumplen sus condiciones. Los proyectos de uso interno pueden recurrir a un servicio aprobado o registrar el enlace después de publicar desde TikTok. [TikTok Content Sharing Guidelines](https://developers.tiktok.com/docs/en/content-sharing-guidelines) · [Ayrshare para TikTok](https://www.ayrshare.com/tiktok-api/)

La cola respeta la hora local del equipo y procesa publicaciones cuando la aplicación está abierta. El archivo y la cuenta autorizados se verifican antes de cada envío. Si hay un corte durante una entrega, verifica lo que recibió la red antes de reintentar. La ficha conserva los enlaces devueltos por la red o registrados por ti.

## Trabajo con Claude Code

Puedes usar el repositorio local en D con Node.js 22 o superior. Los pasos de edición y exportación funcionan con los controles de la app y los planes manuales.

~~~powershell
git clone https://github.com/jeffer91/videoslistodoble.git D:\videoslistodoble
cd D:\videoslistodoble
npm start
npm run studio -- --help
~~~

Los comandos imprimen JSON y el progreso de render va a la consola. **Ctrl+C** cancela los procesos de FFmpeg o Whisper. El tipo de compilación en los comandos es **week**.

~~~powershell
npm run studio -- list
npm run studio -- ideas D:\planes\ideas.json
npm run studio -- script ID_DEL_RECORD D:\planes\guion.json
npm run studio -- transcribe ID_DEL_RECORD
npm run studio -- handoff ID_DEL_RECORD
npm run studio -- plan ID_DEL_RECORD D:\planes\edicion.json
npm run studio -- preview short ID_DEL_RECORD
npm run studio -- render short ID_DEL_RECORD
npm run studio -- covers short ID_DEL_RECORD
npm run studio -- metrics
~~~

Plantilla del archivo de guion.

~~~json
{
  "source": "claude",
  "title": "El gol más rápido de la fecha",
  "tags": { "jugadores": ["Nombre"], "competiciones": ["Torneo"], "tipos": ["Gol rápido"] },
  "script": { "hook": "Gancho", "body": "Desarrollo", "closing": "Cierre" }
}
~~~

El plan usa segundos del original. Las escenas admitidas son hook, body y closing. En los cortes, mode acepta both, audio o video. Los recursos se referencian por el ID del archivo en el proyecto. La transcripción exportada incluye esos IDs y los tiempos para trabajar con texto.

~~~json
{
  "version": 1,
  "source": "claude",
  "voice": "limpia",
  "captions": true,
  "scenes": {
    "body": {
      "cuts": [{ "start": 2.8, "end": 3.5, "mode": "both" }],
      "texts": [{ "start": 1, "end": 3, "text": "La cifra oficial" }],
      "highlights": ["récord", "segundos"],
      "graphics": [{ "start": 1.4, "end": 4.4, "text": "La marca anterior" }],
      "memes": []
    }
  }
}
~~~

Para HyperFrames, ejecuta **npm run studio -- hyperframe ID_DEL_RECORD D:\planes\grafico.json**. El JSON puede tener title, detail, duration y format (short o wide). Desde la carpeta que devuelve el comando, ejecuta **npx hyperframes render --format webm --output grafico.webm** con HyperFrames disponible. Importa el WebM al proyecto y selecciónalo en **Añadir gráfico**. El plan manual también tiene un rótulo animado que renderiza sin HyperFrames. [Documentación de HyperFrames](https://hyperframes.app/docs/5-packages/cli)

Para ordenar una compilación, **Importar plan** acepta version, title, projectIds, intro, closing, source y transition (title o cut). Conserva los IDs de los récords de la compilación y cambia su orden. El guion de introducción y cierre aparece en el prompter de sus escenas.

## Biblioteca y pruebas

La raíz de Windows contiene **Proyectos**, **Compilaciones**, **Recursos**, **Exportaciones**, **Configuracion** y **Temporales**. Los originales se copian al importar. Los respaldos incluyen los proyectos, recetas, recursos, exportaciones y configuración. El almacén de accesos permanece ligado al equipo. Para restaurar una copia, cierra la app, conserva otra copia de los archivos que estés reemplazando y repón las carpetas en la misma raíz D.

~~~powershell
npm ci
npm run check
npm test
npx playwright install chromium
npm run test:desktop
~~~

GitHub Actions instala y prueba la aplicación de Windows con dispositivos audiovisuales simulados. También prueba el enlace con el navegador móvil, los controles y la transferencia WebRTC con reconexión. En un equipo real, comprueba la cámara, el micrófono y la calidad del MP4 con sus propios medios. Las pruebas de publicación simulan las respuestas de las plataformas sin producir publicaciones reales.


### Capítulos del video definitivo (edición externa)

En **Videos largos directos → Exportar y publicar → Capítulos inteligentes de YouTube**, selecciona o arrastra el MP4 que te devuelve tu editor. La app guarda una copia dentro del proyecto, transcribe el audio con Whisper y busca frases del guion y de las transcripciones originales. Las subsecciones no crean capítulos nuevos. Las coincidencias dudosas se muestran para revisión; los capítulos no detectados quedan sin tiempo. Los tiempos se basan en voz (si existe, título narrado), no en una detección visual de la cartela: verifica con el reproductor y usa su posición actual si hace falta. Con la IA del editor conectada se sugieren títulos a partir del texto; sin conexión se conservan los del proyecto. El video no se envía a la IA. Confirma cada capítulo, guarda y valida; solo se copia/exporta el TXT cuando empieza en 00:00, hay al menos tres capítulos, los tiempos están ordenados y cada capítulo dura 10 segundos o más. Se guardan las versiones en la carpeta Capítulos finales. No modifica ni publica el video automáticamente.

### Videos largos directos: búsqueda visual de todo el video

Después de grabar todas las partes, en **Control de calidad** pulsa **Buscar imágenes para todo el video**. La aplicación congela los códigos de los intervalos, utiliza el guion y la transcripción disponible para ajustar el ritmo, consulta fuentes reales y verifica las candidatas usando el proveedor de IA editorial configurado. Una candidata sin evidencia suficiente queda separada para confirmación manual; las incompatibles se descartan. La búsqueda puede detenerse y reanudarse; no cambia las tomas ni las partes aprobadas. Sin proveedor de visión, no se confirma automáticamente una fotografía web.

El informe distingue fotos reales, recursos existentes, gráficos locales, imágenes IA ya importadas, candidatas a revisar, intervalos pendientes para ZIP y cámara. En cada subsección se puede confirmar una candidata o buscar otra indicando el motivo; los rechazos se guardan localmente para evitar repetir el mismo resultado en ese contexto. Los recursos aprobados se incorporan a la biblioteca y los escudos/banderas identificados por Wikidata se cachean en `Recursos/Directos/Escudos`. Los gráficos locales extraen datos expresos del guion o de las instrucciones de gráfico, no inventan estadísticas. El prompt ZIP conserva los nombres de archivo exactos y excluye las fotos disponibles o pendientes de confirmación. Verifica los permisos de uso de los recursos de terceros antes de publicar.

Las fotos verificadas se colocan automáticamente en los tramos de la línea de tiempo. La búsqueda guarda hasta dos alternativas verificadas por intervalo si están disponibles. Al pulsar la X en una imagen del plan, se usa primero una alternativa local, manteniendo los tiempos del tramo, la composición cuando es compatible y los efectos. Si no queda una alternativa, se muestra la cámara mientras se ejecuta una búsqueda adicional acotada; si no hay una coincidencia fiable, queda pendiente de revisión o ZIP. Un motivo explícito de rechazo permite ajustar esa búsqueda. Cambiar el contexto del guion, título o transcripción invalida las asignaciones automáticas obsoletas. Las candidatas sin confirmar y las reservas no aparecen en los selectores normales.

El programa limita las consultas y verificaciones de visión para evitar búsquedas interminables. La exportación final desde la interfaz requiere todas las partes grabadas y aprobadas; el MP4 se comprueba por decodificación, audio, duración, fotogramas y continuidad antes de declararlo terminado. Las fotografías fijas intencionadas no cuentan como congelaciones del presentador.

### Montaje automático de las imágenes encontradas

«Buscar imágenes para todo el video» coloca cada foto en su intervalo con composición y efecto. Las que la IA no pudo verificar, pero cuya fuente nombra al protagonista o equipo de la frase, entran como «Por confirmar»: la ✕ pone otra en el mismo lugar, «✓ Está bien» la confirma y aprobar el paso Imágenes confirma el resto. Lo que contradice el contexto (otra persona, género o categoría) no se coloca.

### Pasos de un video largo directo

1 Guion · 2 Grabación · 3 Corte · 4 Imágenes · 5 Edición · 6 Exportar. Corte limpia todas las partes (y guarda el volumen y la mejora de voz). Imágenes trabaja todo el video de una vez; en las partes aprobadas solo llena huecos, sin cambiar sus fotos, y las que reciben alguna vuelven a quedar por revisar. Edición revisa parte por parte: ✕ cambia una foto y un hueco se toca para buscar, elegir o pegar. Si la frase no nombra a nadie se acepta una foto del tema de la parte. Música de fondo ya no existe; la de transiciones, el narrador y los sonidos de fotos están en Exportar → Ajustes de sonido y cartelas.

Prueba de punta a punta con ventana: `node tests/direct-flow-desktop.cjs`.

### Cómo entiende y elige las fotos

`backend/image-scene.cjs` lee cada frase sin IA: protagonista (apodos, gentilicios, apellidos sueltos, «él»), rival, lugar, época y escena. Se consultan cinco buscadores a la vez, se juntan las candidatas y se elige la mejor; logos, tablas y calendarios quedan fuera. Compiten también tus fotos aprobadas, y los motivos de la ✕ (época, equipo, calidad) cambian la siguiente búsqueda. En 4 · Imágenes, «Mejora la búsqueda con tu IA» copia un prompt para cualquier chat (Gemini, Grok, Claude, ChatGPT) y acepta su respuesta pegada: solo escribe qué buscar, no genera imágenes. Examen de comprensión: `node --test tests/image-scene.test.cjs`.

### Gráficos propios y comprobador de imágenes

`backend/story-cards.cjs` dibuja una sola familia de gráficos (cifra, cifras, trofeos, marcador, cara a cara, trayectoria, cita y fecha). `specFor` decide cuál corresponde usando solo lo que dice la frase: si falta un dato o es aproximado («casi», «más de», «le faltan»), no hay gráfico. Usa la foto aprobada del protagonista, banderas y escudos si existen; si no, queda solo con texto.

En **4 · Imágenes → Comprobar** se revisan únicamente las fotos del buscador (nunca las tuyas, las del ZIP ni los gráficos). Cada foto dudosa se muestra en grande con el audio de ese momento, saltando los cortes, y una sugerencia: cambiarla, usar un gráfico o crearla con IA. El comprobador solo señala; una foto se reemplaza cuando la persona la quita. «Dejar para IA» apunta el momento en el prompt del ZIP y la búsqueda general ya no lo rellena. En las partes aprobadas no se toca nada sin reabrirlas. La comprobación lee la fuente, la categoría, el año, la calidad y los parecidos; no reconoce caras.

Los gráficos entran animados al exportar (la cifra sube, los trofeos caen, la línea de la trayectoria avanza); en la edición se ven ya terminados. En **5 · Edición → Imágenes**, los botones 👁, 📋 Prompt y ⬆ Subir ven, copian y suben el paquete de la parte actual o de todo el video; el global trae solo lo que falta y cada imagen va a su parte por su código.

**6 · Exportar** tiene tres vistas: Video, YouTube y TikTok y Facebook. El botón principal dice siempre el siguiente paso (grabar, aprobar o exportar).

Los video memes ya no se usan ni se exigen: solo aparecen, con un botón para quitarlos, en proyectos que aún conservan alguno.

### Grabar sin trabas

La cámara se graba en un proceso aparte (`backend/capture-window.cjs`, `renderer/capture.js`): si la pantalla del teleprompter se queda ocupada, el video no pierde imágenes. Al activar la cámara se hace una prueba real de 6 s (cámara, luz, equipo y disco); usa H.264 por tarjeta de video si existe, si no VP8 a 1080p y, como último recurso, 720p. Mientras se graba, `renderer/take-watch.js` mide los tiempos de lo que de verdad llega al archivo: con más de 90 ms sin imagen la grabación se detiene, se conserva lo bueno hasta la pausa anterior y queda lista para «Grabar desde aquí». La revisión final usa el mismo límite y 0,4 s de imagen clavada. Prueba: `node tests/capture-desktop.cjs`.

## Ilustraciones anime para lo que no tiene foto

En **4 · Imágenes**, **✨ Completar todo el video** busca primero fotos reales y, donde no encuentra ninguna fiable, crea una ilustración y la coloca en su segundo exacto. El video queda sin huecos. En la línea de tiempo estas imágenes llevan la marca **Ilustración**, con **✨ Cambiar** (crea otra distinta) y **Solo cámara** (la quita).

Quién crea cada imagen se decide solo, en este orden (`backend/anime-engines.cjs`):

1. **Biblioteca**: ilustraciones que ya aprobaste y encajan con la escena.
2. **IA en la nube**: Cloudflare Workers AI, máximo dos intentos por momento. Rinde unas 95 al día gratis; la app cuenta el cupo y se detiene antes de pasarlo.
3. **IA de tu PC** (opcional): Forge, SD.Next o AUTOMATIC1111 abiertos con `--api`.
4. **Foto con estilo anime**: si la frase nombra a un jugador adulto, convierte una foto real suya con OpenCV (`animation/filtro_anime.py`). Cambia el estilo, no a la persona. Cada foto base se usa una vez por video.
5. **Armador de escenas** (`backend/anime-art.cjs`): fondos, personajes y objetos propios. No usa internet ni cupo, así que siempre entrega una imagen.

**Conectar Cloudflare (gratis, sin tarjeta)**: en 4 · Imágenes → **Conectar gratis**, abre Cloudflare, entra en Workers AI → **Use REST API**, copia el **Account ID**, crea el **API Token** y pulsa **Guardar y probar**. La clave se guarda cifrada en tu PC. Sin conectar nada también funciona, con las escenas de la app.

**Control de calidad**: cada imagen de IA se revisa antes de colocarse (archivo sano y, con Gemini o Groq conectados, anatomía, texto y escena). Si falla dos veces, pasa al siguiente motor.

**Límites a propósito** (`backend/anime-scene.cjs`): las escenas salen de un catálogo cerrado. A la nube nunca se envían nombres ni el guion; los personajes son anónimos y las escenas de niños son siempre cotidianas (potrero, barrio, familia, entrenamiento). Las recreaciones no son fotos documentales.

Pruebas: `node --test tests/anime-engines.test.cjs` y `node tests/anime-desktop.cjs [carpeta de capturas]`.
