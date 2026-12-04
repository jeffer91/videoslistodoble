'use strict';
const fs = require('node:fs');
const path = require('node:path');
const production = require('./production.cjs');
const editing = require('./editing.cjs');
const delivery = require('./delivery.cjs');
const { createPublishing, safeLink } = require('./publishing.cjs');
const clients = require('./network-clients.cjs');
const store = require('./store.cjs');
const { createCloud } = require('./cloud-sync.cjs');
const { buildCentral } = require('./insights.cjs');
const { createAutopublish } = require('./autopublish.cjs');
const { createUpdates } = require('./updates.cjs');

// Páginas oficiales que abre el asistente de conexión de Estadísticas.
const GUIDES = Object.freeze({
  'google-project': 'https://console.cloud.google.com/projectcreate',
  'google-data-api': 'https://console.cloud.google.com/apis/library/youtube.googleapis.com',
  'google-analytics-api': 'https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com',
  'google-consent': 'https://console.cloud.google.com/auth/overview',
  'google-credentials': 'https://console.cloud.google.com/apis/credentials',
  'meta-apps': 'https://developers.facebook.com/apps/',
  'meta-explorer': 'https://developers.facebook.com/tools/explorer/',
  'meta-debugger': 'https://developers.facebook.com/tools/debug/accesstoken/',
  'tiktok-apps': 'https://developers.tiktok.com/apps/',
  'tiktok-display': 'https://developers.tiktok.com/doc/display-api-get-started',
  'youtube-audit': 'https://support.google.com/youtube/contact/yt_api_form',
  'tiktok-audit': 'https://developers.tiktok.com/doc/content-sharing-guidelines'
});

function installWorkflow({ app, shell, dialog, safeStorage, root, window, register, runMedia, send, mediaBusy = () => false }) {
  const { publishWithBrowser } = require('./browser-publish.cjs');
  const publishing = createPublishing(root, safeStorage, { ...clients,
    browserPublish: (network, context) => publishWithBrowser(app, network, context, root) });
  const cloud = createCloud(root, safeStorage);
  // Copia en Firebase después de cada lectura; un fallo queda en el estado de la nube.
  const cloudSync = () => cloud.sync({ rows: publishing.stats(), growth: publishing.growth(), accounts: publishing.accounts(), group: publishing.groupStats() });
  const cloudQuiet = () => cloudSync().catch(() => {});
  const autopublish = createAutopublish(root, publishing);
  let browserSession = null;
  let backupTask = null;
  let oauthTask = null;
  let facebookPending = null;
  const updates = createUpdates({
    installed: app.getVersion(), supported: app.isPackaged && process.platform === 'win32',
    getUpdater: () => {
      const updater = require('electron-updater').autoUpdater;
      // Registro local para diagnosticar descargas e instalaciones sin exponer credenciales.
      const logFile = path.join(root, 'Configuracion', 'actualizador.log');
      const write = level => (...parts) => {
        try {
          if (fs.existsSync(logFile) && fs.statSync(logFile).size > 1024 * 1024) fs.renameSync(logFile, logFile + '.1');
          fs.appendFileSync(logFile, new Date().toISOString() + ' ' + level + ' ' + parts.map(p => p instanceof Error ? p.stack || p.message : String(p)).join(' ') + '\n');
        } catch { /* el registro nunca debe impedir actualizar */ }
      };
      updater.logger = { info: write('INFO'), warn: write('WARN'), error: write('ERROR'), debug: write('DEBUG') };
      return updater;
    },
    previousInstall: (() => {
      try { return production.readState(root, 'ultima-actualizacion', null); }
      catch { return null; } // Un registro dañado no debe impedir abrir la aplicación.
    })(),
    saveInstall: record => production.writeState(root, 'ultima-actualizacion', record),
    // Instalación estándar de electron-updater: NSIS en silencio con --force-run, que
    // reabre la aplicación al terminar. Es el mismo camino que usan las versiones publicadas.
    blocked: () => mediaBusy() || backupTask || publishing.jobsRaw().some(job => job.status === 'enviando')
      ? 'Espera a que termine el procesamiento, respaldo o publicación antes de reiniciar.' : '',
    confirmInstall: async version => (await dialog.showMessageBox(window(), {
      type: 'question', title: 'Actualizar 11 Récords Studio',
      message: 'Instalar la versión ' + version + ' y reiniciar',
      detail: 'Guarda tu trabajo y termina las grabaciones o publicaciones antes de continuar. Los proyectos permanecen en su carpeta local.',
      buttons: ['Ahora no', 'Reiniciar e instalar'], defaultId: 1, cancelId: 0
    })).response === 1
  });

  /** Videos terminados para Inicio: última exportación, si está aprobada y en qué redes salió. */
  function homeOutputs() {
    const jobs = publishing.jobsRaw();
    const list = [];
    const add = (kind, id, title, files, updatedAt) => {
      const file = files.filter(Boolean).at(-1);
      if (!file) return;
      const target = { kind, id, file: path.basename(file) };
      let entry = null;
      try { entry = delivery.entryFor(root, target); } catch { return; }
      const networks = {};
      for (const job of jobs.filter(item => item.target.kind === kind && item.target.id === id && item.status !== 'cancelado')) {
        const rank = { publicado: 3, procesando: 2, enviando: 2, pendiente: 1, programado: 1, revisar: 0, fallo: 0 };
        if (!networks[job.network] || (rank[job.status] ?? 0) > (rank[networks[job.network].status] ?? 0)) {
          networks[job.network] = { status: job.status, url: job.url || null, dueAt: job.dueAt };
        }
      }
      let exportedAt = updatedAt;
      try { exportedAt = new Date(fs.statSync(delivery.resolveOutput(root, target)).mtimeMs).toISOString(); } catch { /* sin fecha */ }
      list.push({ kind, id, title, file: target.file, exportedAt, versions: files.length,
        duration: entry.quality?.duration ?? null, checked: Boolean(entry.quality), qualityOk: entry.quality?.ok === true,
        approved: Boolean(entry.approval), sheet: Boolean(entry.sheet), networks });
    };
    for (const project of store.listProjects(root)) {
      if (project.status === 'auxiliary' || !project.exports?.length) continue;
      add('short', project.id, project.title, project.exports.map(item => item.file), project.updatedAt);
    }
    for (const week of store.listWeeks(root)) add('week', week.id, week.title, week.outputs || [], week.updatedAt);
    return list.sort((a, b) => String(b.exportedAt).localeCompare(String(a.exportedAt))).slice(0, 24);
  }

  async function chooseFile(title, extensions) {
    const result = await dialog.showOpenDialog(window(), {
      title, properties: ['openFile'], filters: [{ name: title, extensions }]
    });
    return result.canceled ? null : result.filePaths[0];
  }

  function readInput(file, jsonOnly = true) {
    if (fs.statSync(file).size > 2 * 1024 * 1024) throw Error('Selecciona un archivo de texto de hasta 2 MB');
    const input = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    return jsonOnly || path.extname(file).toLowerCase() === '.json' ? JSON.parse(input) : input;
  }

  async function backup() {
    if (!backupTask) {
      backupTask = production.runBackup(root).finally(() => { backupTask = null; });
      return backupTask;
    }
    return backupTask;
  }

  const handlers = {
    'home': async () => ({ ...(await production.compilationReadiness(root)), outputs: homeOutputs() }),
    'idea.list': () => production.listIdeas(root),
    'idea.add': ({ value }) => production.addIdeas(root, value),
    'idea.import': async () => {
      const picked = await chooseFile('Importar ideas', ['json']);
      return picked ? production.addIdeas(root, readInput(picked)) : [];
    },
    'idea.decide': data => production.decideIdea(root, data),
    'take.begin': data => production.beginTake(root, data),
    'take.append': data => production.appendTake(root, data),
    'take.list': ({ id }) => production.listTakes(root, id),
    'take.recover': ({ id }) => production.keepTake(root, id),
    'take.discard': ({ id }) => production.discardTake(root, id),
    'square': data => runMedia(signal => production.squareClip(root, data, signal)),
    'backup.status': () => production.backupStatus(root),
    'backup.choose': async ({ hours }) => {
      const { canceled, filePaths } = await dialog.showOpenDialog(window(), {
        title: 'Guardar respaldos en otra ubicación', properties: ['openDirectory', 'createDirectory']
      });
      return canceled ? production.backupStatus(root) : production.setBackup(root, { directory: filePaths[0], hours });
    },
    'backup.schedule': ({ hours, enabled }) => production.setBackup(root, { directory: enabled === false ? '' : undefined, hours }),
    'backup.run': backup,
    'edit.settings': () => editing.editingSettings(root),
    'edit.choose': async ({ type }) => {
      if (!['whisper', 'model'].includes(type)) throw Error('Opción de transcripción inválida');
      const file = await chooseFile(type === 'whisper' ? 'Seleccionar whisper-cli' : 'Seleccionar modelo de Whisper',
        type === 'whisper' ? ['exe', 'bin', ''] : ['bin']);
      return file ? editing.editSettings(root, { [type]: file }) : editing.editingSettings(root);
    },
    'edit.install': () => runMedia(signal => require('./whisper-install.cjs').install(root, signal, send)),
    'edit.transcribe': ({ id }) => runMedia(signal => editing.transcribe(root, id, signal, send)),
    'edit.transcript': data => editing.setTranscript(root, data),
    'edit.handoff': ({ id }) => editing.exportHandoff(root, id),
    'edit.script': async ({ id, value }) => {
      if (value !== undefined) return editing.importScript(root, id, value);
      const file = await chooseFile('Importar guion y etiquetas', ['json', 'txt']);
      return file ? editing.importScript(root, id, readInput(file, false)) : null;
    },
    'edit.plan': async ({ id, value }) => {
      if (value !== undefined) return editing.applyPlan(root, id, value);
      const file = await chooseFile('Importar plan de edición', ['json']);
      return file ? editing.applyPlan(root, id, readInput(file)) : null;
    },
    'edit.week': async ({ id }) => {
      const file = await chooseFile('Importar orden y guion de la compilación', ['json']);
      if (!file) return null;
      const data = readInput(file);
      const current = store.getWeek(root, id);
      if (data.version !== 1) throw Error('El plan de compilación requiere version: 1');
      const projectIds = data.projectIds || current.projectIds;
      if (!Array.isArray(projectIds) || projectIds.length !== current.projectIds.length ||
          new Set(projectIds).size !== current.projectIds.length || projectIds.some(projectId => !current.projectIds.includes(projectId))) {
        throw Error('Ordena los mismos récords que figuran en la compilación');
      }
      const title = String(data.title || current.title).trim().slice(0, 120);
      const project = store.getProject(root, current.supportProjectId);
      editing.importScript(root, project.id, { script: { ...project.script,
        hook: data.intro ?? project.script?.hook, closing: data.closing ?? project.script?.closing
      }, source: data.source });
      return store.saveWeek(root, { id, title, projectIds, transition: data.transition });
    },
    'export.entry': ({ target }) => delivery.entryFor(root, target),
    'export.approve': ({ target, confirmed }) => runMedia(signal => delivery.approveOutput(root, target, confirmed, signal)),
    'export.quality': ({ target }) => runMedia(signal => delivery.checkOutput(root, target, signal)),
    'export.thumbnails': ({ target, values }) => runMedia(signal => delivery.thumbnails(root, target, values, signal)),
    'audio.preview': ({ projectId, scene, profile }) => require('./voice-audio.cjs').preview(root, store.getProject(root, projectId), scene, profile),
    'export.metadata': ({ target, network, value }) => delivery.saveNetwork(root, target, network, value),
    // Ficha de publicación: propuesta inicial, guardado y vista previa de cada red.
    'export.sheet': ({ target }) => ({ sheet: delivery.suggestSheet(root, target), saved: Boolean(delivery.entryFor(root, target).sheet),
      preview: delivery.entryFor(root, target).sheet ? autopublish.preview(target) : null }),
    'export.saveSheet': ({ target, value }) => {
      delivery.saveSheet(root, target, value);
      return { sheet: delivery.entryFor(root, target).sheet, saved: true, preview: autopublish.preview(target) };
    },
    'export.chapters': ({ target }) => {
      const doc = delivery.resolveOutput(root, target).replace(/\.mp4$/, '.capitulos.txt');
      if (!fs.existsSync(doc)) throw Error('Exporta la compilación para generar los capítulos');
      return fs.readFileSync(doc, 'utf8');
    },
    'accounts.list': () => publishing.accounts(),
    'accounts.connect': ({ network, data }) => publishing.connect(network, data),
    'accounts.google': data => {
      if (oauthTask) throw Error('Ya hay una autorización en curso');
      oauthTask = clients.googleOAuth(data, destination => shell.openExternal(destination))
        .then(secrets => publishing.connect('youtube', secrets)).finally(() => { oauthTask = null; });
      return oauthTask;
    },
    'accounts.tiktokAuth': data => {
      if (oauthTask) throw Error('Ya hay una autorización en curso');
      oauthTask = clients.tiktokOAuth(data, destination => shell.openExternal(destination))
        .then(secrets => publishing.connect('tiktok', secrets)).finally(() => { oauthTask = null; });
      return oauthTask;
    },
    // Facebook: Studio amplía el token y lista las páginas; los tokens de página no salen del proceso principal.
    'accounts.facebookPages': async data => {
      facebookPending = await clients.facebookPages(data);
      return facebookPending.map(page => ({ id: page.id, name: page.name,
        canAnalyze: page.tasks.includes('ANALYZE'), tasksKnown: page.tasks.length > 0 }));
    },
    'accounts.facebookPage': async ({ pageId }) => {
      const page = (facebookPending || []).find(item => item.id === String(pageId));
      if (!page) throw Error('Vuelve a buscar tus páginas');
      if (page.tasks.length && !page.tasks.includes('ANALYZE')) {
        throw Error('Meta no te ha asignado la tarea ANALYZE en esta página. Solicita acceso a estadísticas de la página antes de conectarla.');
      }
      const identity = await publishing.connect('facebook', { provider: 'direct', profileId: page.id, accessToken: page.accessToken });
      facebookPending = null;
      return identity;
    },
    'accounts.disconnect': ({ network }) => publishing.disconnect(network),
    'accounts.tiktok': async () => clients.tiktokCreator(await publishing.accountFor('tiktok')),
    'publish.list': ({ target }) => publishing.jobsFor(target),
    'publish.add': async data => {
      const job = await publishing.enqueue(data);
      publishing.tick().catch(() => {});
      return job;
    },
    'publish.change': data => publishing.changeJob(data),
    'publish.link': data => publishing.addLink(data),
    'publish.open': ({ network, url }) => shell.openExternal(safeLink(network, url)),
    'statistics.status': () => publishing.syncStatus(),
    'statistics.accounts': () => publishing.accountDetails(),
    'statistics.test': ({ network }) => publishing.testAccount(network),
    'statistics.guide': ({ key }) => {
      if (!Object.hasOwn(GUIDES, key)) throw Error('Guía desconocida');
      return shell.openExternal(GUIDES[key]);
    },
    'statistics.list': () => publishing.stats(),
    'statistics.refresh': async () => {
      const result = await publishing.refreshStats();
      cloudQuiet();
      return result;
    },
    'statistics.central': () => ({ ...buildCentral(publishing.stats(), publishing.growth()), group: publishing.groupStats() }),
    'cloud.status': () => cloud.status(),
    'auto.overview': () => autopublish.overview(),
    'auto.save': async data => {
      autopublish.saveConfig(data);
      await autopublish.plan().catch(() => null);
      return autopublish.overview();
    },
    'auto.plan': async () => ({ ...(await autopublish.plan()), overview: autopublish.overview() }),
    // 📱 Video largo directo → su versión TikTok (9:16) o Facebook (1:1), por la misma cola de publicación.
    'direct.publish': async ({ id, format, dueAt }) => publishDirect(id, format, dueAt),
    'direct.published': ({ id }) => {
      const project = require('./direct-store.cjs').read(root, id);
      return Object.fromEntries(['tiktok', 'facebook'].map(format => {
        const last = project.formats?.[format]?.last;
        return [format, last ? publishing.jobsFor({ kind: 'direct', id, file: path.basename(last.file) }) : []];
      }));
    },
    // Ensayo: hace todo en la web de la red excepto pulsar «Publicar», con el último video apto.
    'auto.test': async ({ network }) => {
      const cfg = autopublish.config();
      const item = autopublish.candidates().reverse().find(candidate => cfg.networks[network]?.formats.includes(candidate.format));
      if (!item) throw Error('Aprueba al menos un video de un formato activo para ensayar');
      const result = await publishWithBrowser(app, network, { file: delivery.resolveOutput(root, item.target), metadata: autopublish.adapt(item, network, cfg),
        quality: item.entry.quality, dryRun: true, groupUrl: network === 'facebook' && cfg.networks.facebook.groupEnabled ? cfg.networks.facebook.groupUrl : '',
        group: { mode: cfg.networks.facebook.groupMode, name: cfg.networks.facebook.groupName, pageUrl: cfg.networks.facebook.pageUrl } }, root)
        .catch(error => { const e = Error(error.message + (error.screenshot ? ' · Captura: ' + error.screenshot : '')); throw e; });
      if (result.busy) throw Error('El navegador está ocupado con otra tarea. Inténtalo en unos minutos.');
      return { title: item.title, ...result };
    },
    'cloud.connect': async data => {
      const result = await cloud.connect(data);
      await cloudSync().catch(() => {});
      return result.connected ? cloud.status() : result;
    },
    'cloud.disconnect': () => cloud.disconnect(),
    'cloud.sync': async () => { await cloudSync(); return cloud.status(); },
    'statistics.browser': ({ network }) => {
      const running = browserSession && !browserSession.session.finished ? browserSession.session : null;
      if (running && running.network === network) return { ...running };
      if (running) throw Error('Ya se está leyendo ' + running.network + '. Espera a que termine o pulsa Cancelar en el panel.');
      const controller = new AbortController();
      const session = { id: Date.now(), network, stage: 'preparing', message: 'Preparando el lector…', count: 0,
        found: 0, index: 0, total: 0, finished: false, result: null, error: '' };
      browserSession = { session, controller };
      require('./browser-statistics.cjs').readBrowser(app, network,
        video => { publishing.browserReading(network, video); },
        { signal: controller.signal, onStatus: (stage, data) => Object.assign(session, { stage }, data),
          groupUrl: network === 'facebook' ? autopublish.config().networks.facebook.groupUrl : '',
          onGroup: group => { try { publishing.groupReading(group); session.group = group.members ?? null; } catch { /* sin cifras */ } },
          onAccount: account => { try { publishing.accountReading(network, account); session.followers = account.followers; } catch { /* cifra no válida */ } } })
        .then(result => {
          publishing.snapshotAccounts();
          cloudQuiet();
          return Object.assign(session, { finished: true, stage: result.canceled ? 'canceled' : 'done', result });
        })
        .catch(error => Object.assign(session, { finished: true, stage: controller.signal.aborted ? 'canceled' : 'error',
          error: String(error?.message || error).slice(0, 400) }));
      return { ...session };
    },
    'statistics.browser.state': () => browserSession ? { ...browserSession.session } : null,
    'statistics.browser.stop': () => {
      if (!browserSession || browserSession.session.finished) return null;
      browserSession.controller.abort();
      return { ...browserSession.session };
    },
    'statistics.manual': data => publishing.manualStats(data),
    'statistics.export': () => publishing.exportStats(),
    'updates.status': () => ({ ...updates.status(), automatic: production.readState(root, 'actualizaciones', { automatic: true }).automatic }),
    'updates.enable': ({ automatic }) => production.writeState(root, 'actualizaciones', { automatic: automatic === true }),
    'updates.check': updates.check,
    'updates.refresh': updates.refresh,
    'updates.download': updates.download,
    'updates.install': updates.install
  };
  /**
   * Publica la versión TikTok o Facebook de un video largo directo. El texto sale de los datos de YouTube
   * (título, descripción y etiquetas) adaptado a cada red por Publicación automática: su cierre, su límite
   * de hashtags y su visibilidad. Solo cuenta como publicado cuando la red lo confirma (la cola lo marca).
   */
  async function publishDirect(id, format, dueAt) {
    const directStore = require('./direct-store.cjs');
    const formats = require('./direct-formats.cjs');
    const network = { tiktok: 'tiktok', facebook: 'facebook' }[format];
    if (!network) throw Error('Formato desconocido');
    const project = directStore.read(root, id);
    const last = project.formats?.[format]?.last;
    if (!last) throw Error('Primero exporta TikTok + Facebook');
    const src = formats.sourceExport(root, project);
    if (src.error || src.entry.file !== last.from) throw Error('El video cambió desde la última exportación: vuelve a exportar TikTok + Facebook antes de publicar');
    const target = { kind: 'direct', id, file: path.basename(last.file) };
    const file = delivery.resolveOutput(root, target);
    let entry = delivery.entryFor(root, target);
    if (!entry.approval || entry.approval.sha256 !== await delivery.fingerprint(file)) entry = await delivery.approveOutput(root, target, true);
    const yt = project.youtube || {};
    // TikTok no admite capítulos (los tiempos no se pueden pulsar): se quitan las líneas «0:00 …».
    const body = String(yt.description || '').split('\n').filter(line => network !== 'tiktok' || !/^\s*\d{1,2}:\d{2}(:\d{2})?\s/.test(line))
      .join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const title = String(yt.title || project.title || 'Récord de fútbol').trim();
    const hashtags = [...new Set((Array.isArray(yt.tags) ? yt.tags : String(yt.tags || '').split(',')).map(tag => require('./autopublish.cjs').tagWord(tag)).filter(w => w && w.length >= 2))].slice(0, 5);
    const cfg = autopublish.config();
    const metadata = autopublish.adapt({ title, tags: {}, format: 'long', entry: { networks: {}, sheet: { hook: title.slice(0, 150), description: body.slice(0, 1500), hashtags } } }, network, cfg);
    const settings = cfg.networks[network];
    const ready = autopublish.readiness(network, cfg);
    if (!ready.ok) throw Error(ready.reason + ' (Publicación automática → ' + (network === 'tiktok' ? 'TikTok' : 'Facebook') + ')');
    const fb = cfg.networks.facebook;
    const job = await publishing.enqueue({ target, network, dueAt: dueAt || null, confirmed: true, metadata, method: settings.method,
      groupUrl: network === 'facebook' && fb.groupEnabled ? fb.groupUrl : '', group: { mode: fb.groupMode, name: fb.groupName, pageUrl: fb.pageUrl } });
    publishing.tick().catch(() => {});
    return { job, quality: entry.quality, method: settings.method, readiness: ready };
  }

  register('studio:flow', ({ action, data }) => {
    if (!Object.hasOwn(handlers, action)) throw Error('Acción de producción no permitida');
    return handlers[action](data || {});
  });

  publishing.recover();
  let timer, lastBackupAttempt = 0, lastStatsAttempt = 0, lastUpdateAttempt = 0, lastPlanAttempt = 0;
  const maintenance = () => {
    const now = Date.now();
    publishing.tick().catch(() => {});
    // Publicación automática: rellena los horarios libres cada 10 minutos con la app abierta.
    if (now - lastPlanAttempt >= 10 * 60000) {
      lastPlanAttempt = now;
      autopublish.plan().catch(() => {});
    }
    if (now - lastBackupAttempt >= 20 * 60000 && production.shouldBackup(root, now)) {
      lastBackupAttempt = now;
      backup().catch(() => {});
    }
    const synced = production.readState(root, 'sincronizacion', { at: null });
    if (now - lastStatsAttempt >= 60 * 60000 &&
      (!synced.at || now - Date.parse(synced.at) >= 7 * 86400000) && Object.values(publishing.accounts()).some(Boolean)) {
      lastStatsAttempt = now;
      publishing.refreshStats().then(cloudQuiet).catch(() => {});
    }
    if (app.isPackaged && process.platform === 'win32' && now - lastUpdateAttempt >= 60 * 60000 &&
        production.readState(root, 'actualizaciones', { automatic: true }).automatic && !updates.status().busy) {
      lastUpdateAttempt = now;
      updates.refresh().catch(() => {});
    }
  };
  timer = setInterval(maintenance, 15000);
  timer.unref();
  app.on('before-quit', () => clearInterval(timer));
}

module.exports = { installWorkflow };
