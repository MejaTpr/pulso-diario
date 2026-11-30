// ============================================================
// PULSO DIARIO — Lógica principal de la PWA
// ============================================================

const STORAGE_KEYS = {
  PREFS: 'pulso_prefs_v1',
  READ: 'pulso_read_v1'
};

const CATEGORIES = [
  { id: 'espana', label: 'España', emoji: '🇪🇸' },
  { id: 'internacional', label: 'Internacional (EN/ES)', emoji: '🌍' },
  { id: 'viral', label: 'Viral / Internet', emoji: '🔥' },
  { id: 'gtavi', label: 'GTA VI y Videojuegos', emoji: '🎮' },
  { id: 'tecnologia', label: 'Tecnología', emoji: '⚡' },
  { id: 'deportes', label: 'Deportes', emoji: '⚽' }
];

const LEVEL_LABELS = ['Ocultar', 'Poco', 'Normal', 'Mucho'];

const VERDICT_META = {
  contrastado: { label: 'Hecho contrastado', icon: '✓' },
  opinativo: { label: 'Alta carga opinativa', icon: '⚖' },
  viral_sin_confirmar: { label: 'Viral / Sin confirmar', icon: '⚡' },
  bulo_desmentido: { label: 'Bulo / Engañoso', icon: '!' }
};

const BIAS_LABELS = {
  left: 'Izquierda',
  center: 'Centro',
  right: 'Derecha'
};

const DEFAULT_PREFS = {
  theme: 'auto', // 'auto' | 'light' | 'dark'
  intlLang: 'en', // 'en' | 'es' (por defecto en inglés para practicar)
  mode: 'full', // 'express' | 'full'
  weights: {
    espana: 3,
    internacional: 2,
    viral: 2,
    gtavi: 3,
    tecnologia: 2,
    deportes: 1 // "un poco muy poco de deporte"
  }
};

let state = {
  edition: null,
  activeCategory: 'all',
  prefs: loadPrefs(),
  readIds: new Set(),
  cardLangOverrides: {}, // { [articleId]: 'en' | 'es' }
  openArticleId: null
};

// ======================== INICIALIZACIÓN ========================
document.addEventListener('DOMContentLoaded', async () => {
  applyTheme(state.prefs.theme);
  bindUIEvents();
  registerServiceWorker();
  await loadEdition();
});

function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PREFS);
    if (!raw) return structuredClone(DEFAULT_PREFS);
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      weights: { ...DEFAULT_PREFS.weights, ...(parsed.weights || {}) }
    };
  } catch {
    return structuredClone(DEFAULT_PREFS);
  }
}

function savePrefs() {
  localStorage.setItem(STORAGE_KEYS.PREFS, JSON.stringify(state.prefs));
}

function loadReadIds(editionDate) {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.READ);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (parsed.date !== editionDate) return new Set();
    return new Set(parsed.ids || []);
  } catch {
    return new Set();
  }
}

function saveReadIds() {
  if (!state.edition) return;
  localStorage.setItem(
    STORAGE_KEYS.READ,
    JSON.stringify({
      date: state.edition.date,
      ids: Array.from(state.readIds)
    })
  );
}

// ======================== TEMA ========================
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelectorAll('#theme-segmented button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.themeVal === theme);
  });
}

function cycleThemeQuick() {
  const current = state.prefs.theme;
  const isSystemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  let next;
  if (current === 'auto') {
    next = isSystemDark ? 'light' : 'dark';
  } else if (current === 'dark') {
    next = 'light';
  } else {
    next = 'dark';
  }
  state.prefs.theme = next;
  savePrefs();
  applyTheme(next);
}

// ======================== CARGA DE EDICIÓN ========================
async function loadEdition() {
  try {
    const res = await fetch('./data/edition.json?t=' + Date.now());
    if (!res.ok) throw new Error('No se pudo cargar la edición');
    const data = await res.json();
    state.edition = data;
    state.readIds = loadReadIds(data.date);
    renderHeaderMeta();
    syncModeButtons();
    renderSettingsControls();
    renderFeed();
  } catch (err) {
    console.error(err);
    document.getElementById('news-feed').innerHTML = `
      <div class="empty-state">
        <h3>No se pudo cargar la edición de hoy</h3>
        <p>Comprueba tu conexión o ejecuta el generador de noticias.</p>
      </div>
    `;
  }
}

function renderHeaderMeta() {
  const { date, generatedAt, dailyDigest } = state.edition;
  const dateObj = new Date(date + 'T12:00:00');
  const formatted = new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  }).format(dateObj);
  document.getElementById('edition-date').textContent = formatted;

  const banner = document.getElementById('daily-digest-banner');
  if (dailyDigest) {
    document.getElementById('daily-digest-text').textContent = dailyDigest;
    const updatedDate = generatedAt ? new Date(generatedAt) : null;
    const updatedStr = updatedDate
      ? `Actualizado a las ${updatedDate.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`
      : '';
    document.getElementById('edition-updated').textContent = updatedStr;
    banner.classList.remove('hidden');
  }
}

// ======================== ALGORITMO DE FILTRADO ========================
function getFilteredArticles() {
  if (!state.edition || !Array.isArray(state.edition.articles)) return [];
  const all = state.edition.articles;

  // Si el usuario eligió una pestaña concreta, mostramos todas las de esa categoría
  if (state.activeCategory !== 'all') {
    return all.filter((a) => a.category === state.activeCategory);
  }

  // En la vista "Hoy", aplicamos el algoritmo personal + modo 5 min / 15 min
  const countsByCat = {};
  const maxPerWeightFull = { 0: 0, 1: 1, 2: 2, 3: 4 };
  const maxPerWeightExpress = { 0: 0, 1: 0, 2: 1, 3: 2 };
  const limits = state.prefs.mode === 'express' ? maxPerWeightExpress : maxPerWeightFull;

  // Ordenar por importancia (1..5) + peso del usuario
  const scored = [...all].sort((a, b) => {
    const scoreA = (a.importance || 3) * 2 + (state.prefs.weights[a.category] ?? 2);
    const scoreB = (b.importance || 3) * 2 + (state.prefs.weights[b.category] ?? 2);
    return scoreB - scoreA;
  });

  const selected = [];
  for (const article of scored) {
    const w = state.prefs.weights[article.category] ?? 2;
    const limit = limits[w] ?? 2;
    const used = countsByCat[article.category] || 0;
    if (used < limit) {
      selected.push(article);
      countsByCat[article.category] = used + 1;
    }
  }

  return state.prefs.mode === 'express' ? selected.slice(0, 6) : selected.slice(0, 15);
}

// ======================== RENDER DEL FEED ========================
function renderFeed() {
  const feedEl = document.getElementById('news-feed');
  const finishEl = document.getElementById('finish-card');
  const articles = getFilteredArticles();

  updateProgressBar(articles);

  if (!articles.length) {
    feedEl.innerHTML = `
      <div class="empty-state">
        <h3>No hay noticias para este filtro</h3>
        <p>Ajusta tu algoritmo en el botón superior derecho o selecciona otra categoría.</p>
      </div>
    `;
    finishEl.classList.add('hidden');
    return;
  }

  feedEl.innerHTML = articles.map((article, idx) => renderArticleCard(article, idx === 0)).join('');
  finishEl.classList.remove('hidden');

  // Actualizar estado de la tarjeta final
  const allRead = articles.every((a) => state.readIds.has(a.id));
  document.getElementById('finish-title').textContent = allRead
    ? '¡Edición completada!'
    : 'Fin de la edición de hoy';
  document.getElementById('finish-subtitle').textContent = allRead
    ? 'Has leído todo lo importante de hoy sin caer en el scroll infinito. Puedes cerrar Pulso y seguir con tu día.'
    : 'Ya has visto todos los titulares clave del día. Puedes marcar el resto como leído o abrir las tarjetas que te interesen.';
  document.getElementById('mark-all-read-btn').classList.toggle('hidden', allRead);
  document.getElementById('reset-read-btn').classList.toggle('hidden', state.readIds.size === 0);
}

function getArticleLang(article) {
  if (!article.bilingual) return 'es';
  return state.cardLangOverrides[article.id] || state.prefs.intlLang || 'en';
}

function getArticleContent(article, lang) {
  if (article.bilingual && lang === 'en' && article.en) {
    return article.en;
  }
  return article.es || article;
}

function renderArticleCard(article, isHero) {
  const lang = getArticleLang(article);
  const content = getArticleContent(article, lang);
  const isRead = state.readIds.has(article.id);
  const verdict = VERDICT_META[article.verdict] || VERDICT_META.contrastado;
  const catObj = CATEGORIES.find((c) => c.id === article.category);
  const catLabel = catObj ? `${catObj.emoji} ${catObj.label.replace(' (EN/ES)', '')}` : article.category;

  const biasHtml = renderBiasBar(article.biasDistribution, article.sources?.length || 0);
  const langToggleHtml = article.bilingual
    ? `
      <div class="lang-toggle" data-stop-card="true">
        <button class="lang-btn ${lang === 'en' ? 'active' : ''}" data-card-lang="en" data-article-id="${article.id}">EN</button>
        <button class="lang-btn ${lang === 'es' ? 'active' : ''}" data-card-lang="es" data-article-id="${article.id}">ES</button>
      </div>
    `
    : '';

  return `
    <article class="news-card ${isHero ? 'is-hero' : ''} ${isRead ? 'is-read' : ''}" data-article-id="${article.id}">
      <div class="card-top-row">
        <div class="card-badges">
          <span class="cat-badge">${catLabel}</span>
          <span class="verdict-badge verdict-${article.verdict}">${verdict.icon} ${verdict.label}</span>
        </div>
        <div class="card-top-right">
          ${langToggleHtml}
          <span class="read-time">${article.readMinutes || 1} min</span>
          ${isRead ? '<span class="read-check-dot" title="Leída">✓</span>' : ''}
        </div>
      </div>

      <h2 class="card-headline">${escapeHtml(content.headline)}</h2>
      <p class="card-summary">${escapeHtml(content.summary)}</p>

      ${biasHtml}
    </article>
  `;
}

function renderBiasBar(dist, sourceCount) {
  if (!dist) return '';
  const left = dist.left || 0;
  const center = dist.center || 0;
  const right = dist.right || 0;
  const total = left + center + right;
  if (total === 0) return '';

  const pLeft = Math.round((left / total) * 100);
  const pCenter = Math.round((center / total) * 100);
  const pRight = Math.max(0, 100 - pLeft - pCenter);

  return `
    <div class="bias-box">
      <div class="bias-header">
        <span>Cobertura de medios (${sourceCount} ${sourceCount === 1 ? 'fuente' : 'fuentes'})</span>
        <span>Ver análisis →</span>
      </div>
      <div class="bias-bar" role="img" aria-label="Izquierda ${pLeft}%, Centro ${pCenter}%, Derecha ${pRight}%">
        ${pLeft > 0 ? `<div class="bias-seg-left" style="width:${pLeft}%"></div>` : ''}
        ${pCenter > 0 ? `<div class="bias-seg-center" style="width:${pCenter}%"></div>` : ''}
        ${pRight > 0 ? `<div class="bias-seg-right" style="width:${pRight}%"></div>` : ''}
      </div>
      <div class="bias-legend">
        <span><i class="dot dot-left"></i>Izq ${pLeft}%</span>
        <span><i class="dot dot-center"></i>Centro ${pCenter}%</span>
        <span><i class="dot dot-right"></i>Der ${pRight}%</span>
      </div>
    </div>
  `;
}

function updateProgressBar(articles) {
  const total = articles.length;
  const readCount = articles.filter((a) => state.readIds.has(a.id)).length;
  const remainingMins = articles
    .filter((a) => !state.readIds.has(a.id))
    .reduce((sum, a) => sum + (a.readMinutes || 1), 0);

  const pct = total > 0 ? Math.round((readCount / total) * 100) : 0;
  document.getElementById('reading-progress-fill').style.width = `${pct}%`;

  const timeText = remainingMins > 0 ? `~${remainingMins} min restantes` : '¡Completado!';
  document.getElementById('reading-progress-text').textContent =
    `${readCount} de ${total} leídas · ${timeText}`;
}

// ======================== MODAL DE DETALLE ========================
function openArticleModal(articleId) {
  const article = state.edition?.articles?.find((a) => a.id === articleId);
  if (!article) return;

  state.openArticleId = articleId;
  state.readIds.add(articleId);
  saveReadIds();
  renderFeed();

  renderArticleModalContent(article);
  document.getElementById('article-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function renderArticleModalContent(article) {
  const lang = getArticleLang(article);
  const content = getArticleContent(article, lang);
  const verdict = VERDICT_META[article.verdict] || VERDICT_META.contrastado;
  const catObj = CATEGORIES.find((c) => c.id === article.category);

  document.getElementById('modal-category-badge').textContent = catObj
    ? `${catObj.emoji} ${catObj.label.replace(' (EN/ES)', '')}`
    : article.category;

  const langToggle = document.getElementById('modal-lang-toggle');
  if (article.bilingual) {
    langToggle.classList.remove('hidden');
    langToggle.querySelectorAll('.lang-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.lang === lang);
    });
  } else {
    langToggle.classList.add('hidden');
  }

  const vocabHtml =
    article.bilingual && lang === 'en' && Array.isArray(article.vocab) && article.vocab.length
      ? `
        <div class="vocab-box">
          <h3>Vocabulario clave para practicar</h3>
          <ul class="vocab-list">
            ${article.vocab
              .map((v) => `<li><strong>${escapeHtml(v.term)}</strong> — ${escapeHtml(v.meaning)}</li>`)
              .join('')}
          </ul>
        </div>
      `
      : '';

  const sourcesHtml = Array.isArray(article.sources) && article.sources.length
    ? `
      <div class="sources-section">
        <h3>Fuentes consultadas (${article.sources.length})</h3>
        ${article.sources
          .map(
            (s) => `
          <a class="source-item" href="${safeHttpUrl(s.url)}" target="_blank" rel="noopener noreferrer">
            <div class="source-meta">
              <span class="source-name">
                ${escapeHtml(s.name)}
                <span class="bias-tag bias-tag-${s.bias || 'center'}">${BIAS_LABELS[s.bias] || 'Centro'}</span>
              </span>
              <span class="source-orig-title">${escapeHtml(s.originalTitle || 'Abrir artículo original')}</span>
            </div>
            <span aria-hidden="true">↗</span>
          </a>
        `
          )
          .join('')}
      </div>
    `
    : '';

  const modalBody = document.getElementById('modal-body');
  modalBody.innerHTML = `
    <div style="margin-bottom:10px;">
      <span class="verdict-badge verdict-${article.verdict}">${verdict.icon} ${verdict.label}</span>
    </div>
    <h2 id="modal-title" class="detail-headline">${escapeHtml(content.headline)}</h2>

    <div class="detail-block">
      <h3>${lang === 'en' ? 'What happened' : 'Qué ha pasado'}</h3>
      <p>${escapeHtml(content.whatHappened || content.summary)}</p>
    </div>

    ${
      content.whyItMatters
        ? `
      <div class="detail-block">
        <h3>${lang === 'en' ? 'Why it matters' : 'Por qué importa'}</h3>
        <p>${escapeHtml(content.whyItMatters)}</p>
      </div>
    `
        : ''
    }

    ${
      content.perspectives
        ? `
      <div class="detail-block">
        <h3>${lang === 'en' ? 'Both sides & framing' : 'Qué dicen unos y otros'}</h3>
        <p>${escapeHtml(content.perspectives)}</p>
      </div>
    `
        : ''
    }

    ${vocabHtml}

    <div class="fact-analysis-box">
      <h3>🔍 Radiografía de sesgo y fiabilidad</h3>
      <p>${escapeHtml(article.biasAnalysis || 'Información contrastada entre varias fuentes.')}</p>
      <div style="margin-top:12px;">
        ${renderBiasBar(article.biasDistribution, article.sources?.length || 0)}
      </div>
    </div>

    ${sourcesHtml}

    <div class="detail-footer-actions">
      <button id="toggle-read-detail" class="btn-ghost">Marcar como no leída</button>
      <button id="close-detail-bottom" class="btn-secondary">Listo</button>
    </div>
  `;

  document.getElementById('toggle-read-detail').addEventListener('click', () => {
    state.readIds.delete(article.id);
    saveReadIds();
    closeModals();
    renderFeed();
  });

  document.getElementById('close-detail-bottom').addEventListener('click', closeModals);
}

// ======================== AJUSTES / TU ALGORITMO ========================
function renderSettingsControls() {
  applyTheme(state.prefs.theme);

  document.querySelectorAll('#intl-lang-segmented button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.intlLang === state.prefs.intlLang);
  });

  const container = document.getElementById('algorithm-sliders');
  container.innerHTML = CATEGORIES.map((cat) => {
    const val = state.prefs.weights[cat.id] ?? 2;
    return `
      <div class="algo-row">
        <div class="algo-row-top">
          <span>${cat.emoji} ${cat.label}</span>
          <span class="algo-level-label">${LEVEL_LABELS[val]}</span>
        </div>
        <div class="algo-levels">
          ${LEVEL_LABELS.map(
            (lbl, idx) => `
            <button class="algo-level-btn ${val === idx ? 'active' : ''}"
                    data-algo-cat="${cat.id}" data-algo-val="${idx}">
              ${lbl}
            </button>
          `
          ).join('')}
        </div>
      </div>
    `;
  }).join('');
}

function syncModeButtons() {
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === state.prefs.mode);
  });
}

// ======================== EVENTOS ========================
function bindUIEvents() {
  // Tema rápido
  document.getElementById('theme-toggle').addEventListener('click', cycleThemeQuick);

  // Abrir/cerrar ajustes
  document.getElementById('settings-btn').addEventListener('click', () => {
    renderSettingsControls();
    document.getElementById('settings-modal').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  });
  document.getElementById('settings-close').addEventListener('click', closeModals);
  document.getElementById('modal-close').addEventListener('click', closeModals);

  // Cerrar al tocar el fondo oscuro
  document.querySelectorAll('.sheet-backdrop').forEach((bg) => {
    bg.addEventListener('click', (e) => {
      if (e.target === bg) closeModals();
    });
  });

  // Escape para cerrar
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModals();
  });

  // Selector de modo 5 min / 15 min
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.prefs.mode = btn.dataset.mode;
      savePrefs();
      syncModeButtons();
      renderFeed();
    });
  });

  // Categorías
  document.getElementById('category-strip').addEventListener('click', (e) => {
    const pill = e.target.closest('.cat-pill');
    if (!pill) return;
    state.activeCategory = pill.dataset.cat;
    document.querySelectorAll('.cat-pill').forEach((p) => p.classList.toggle('active', p === pill));
    renderFeed();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Click en tarjetas y toggle EN/ES dentro de la tarjeta
  document.getElementById('news-feed').addEventListener('click', (e) => {
    const langBtn = e.target.closest('[data-card-lang]');
    if (langBtn) {
      e.stopPropagation();
      const id = langBtn.dataset.articleId;
      state.cardLangOverrides[id] = langBtn.dataset.cardLang;
      renderFeed();
      return;
    }

    const card = e.target.closest('.news-card');
    if (card) {
      openArticleModal(card.dataset.articleId);
    }
  });

  // Toggle EN/ES dentro del modal
  document.getElementById('modal-lang-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-lang]');
    if (!btn || !state.openArticleId) return;
    state.cardLangOverrides[state.openArticleId] = btn.dataset.lang;
    const article = state.edition.articles.find((a) => a.id === state.openArticleId);
    if (article) renderArticleModalContent(article);
    renderFeed();
  });

  // Botones de fin de edición
  document.getElementById('mark-all-read-btn').addEventListener('click', () => {
    getFilteredArticles().forEach((a) => state.readIds.add(a.id));
    saveReadIds();
    renderFeed();
  });

  document.getElementById('reset-read-btn').addEventListener('click', () => {
    state.readIds.clear();
    saveReadIds();
    renderFeed();
  });

  // Controles dentro de Ajustes
  document.getElementById('theme-segmented').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-theme-val]');
    if (!btn) return;
    state.prefs.theme = btn.dataset.themeVal;
    savePrefs();
    applyTheme(state.prefs.theme);
  });

  document.getElementById('intl-lang-segmented').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-intl-lang]');
    if (!btn) return;
    state.prefs.intlLang = btn.dataset.intlLang;
    state.cardLangOverrides = {};
    savePrefs();
    renderSettingsControls();
    renderFeed();
  });

  document.getElementById('algorithm-sliders').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-algo-cat]');
    if (!btn) return;
    state.prefs.weights[btn.dataset.algoCat] = Number(btn.dataset.algoVal);
    savePrefs();
    renderSettingsControls();
    renderFeed();
  });
}

function closeModals() {
  document.getElementById('article-modal').classList.add('hidden');
  document.getElementById('settings-modal').classList.add('hidden');
  document.body.style.overflow = '';
  state.openArticleId = null;
}

// ======================== UTILIDADES ========================
function escapeHtml(str = '') {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeAttr(str = '') {
  return escapeHtml(str);
}

function safeHttpUrl(rawUrl = '') {
  try {
    const parsed = new URL(String(rawUrl));
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return escapeAttr(parsed.href);
    }
  } catch {
    // URL inválida
  }
  return '#';
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}
