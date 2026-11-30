// ============================================================
// PULSO DIARIO — Apple News Editorial UI & Reader View
// ============================================================

const STORAGE_KEYS = {
  PREFS: 'pulso_prefs_v2',
  READ: 'pulso_read_v1'
};

const CATEGORIES = [
  { id: 'espana', label: 'España', short: 'España', monogram: 'ES' },
  { id: 'internacional', label: 'Internacional (EN/ES)', short: 'Internacional', monogram: 'EN' },
  { id: 'viral', label: 'Viral / Internet', short: 'Viral', monogram: 'VR' },
  { id: 'gtavi', label: 'GTA VI y Videojuegos', short: 'GTA VI', monogram: 'VI' },
  { id: 'tecnologia', label: 'Tecnología', short: 'Tecnología', monogram: 'AI' },
  { id: 'deportes', label: 'Deportes', short: 'Deportes', monogram: 'SP' }
];

const LEVEL_LABELS = ['Ocultar', 'Poco', 'Normal', 'Mucho'];

const VERDICT_META = {
  contrastado: { label: 'Contrastado', icon: '✓' },
  opinativo: { label: 'Opinativo', icon: '⚖' },
  viral_sin_confirmar: { label: 'Sin confirmar', icon: '⚡' },
  bulo_desmentido: { label: 'Bulo', icon: '!' }
};

const BIAS_LABELS = {
  left: 'Izquierda',
  center: 'Centro',
  right: 'Derecha'
};

const DEFAULT_PREFS = {
  theme: 'auto',
  intlLang: 'en',
  mode: 'full',
  readerSize: 18,
  weights: {
    espana: 3,
    internacional: 2,
    viral: 2,
    gtavi: 3,
    tecnologia: 2,
    deportes: 1
  }
};

let state = {
  edition: null,
  activeCategory: 'all',
  prefs: loadPrefs(),
  readIds: new Set(),
  cardLangOverrides: {},
  openArticleId: null
};

// ======================== INICIALIZACIÓN ========================
document.addEventListener('DOMContentLoaded', async () => {
  applyTheme(state.prefs.theme);
  applyReaderSize(state.prefs.readerSize);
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

// ======================== TEMA Y LETRA ========================
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelectorAll('#theme-segmented button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.themeVal === theme);
  });
}

function applyReaderSize(size) {
  const clamped = Math.min(24, Math.max(15, Number(size) || 18));
  state.prefs.readerSize = clamped;
  document.documentElement.style.setProperty('--reader-size', `${clamped}px`);
}

function cycleThemeQuick() {
  const current = state.prefs.theme;
  const isSystemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  let next;
  if (current === 'auto') next = isSystemDark ? 'light' : 'dark';
  else if (current === 'dark') next = 'light';
  else next = 'dark';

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
        <p>Comprueba tu conexión o ejecuta el workflow de noticias en GitHub.</p>
      </div>
    `;
  }
}

function renderHeaderMeta() {
  const { date, generatedAt, dailyDigest } = state.edition;
  const dateObj = new Date(date + 'T12:00:00');
  const formatted = new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'long'
  }).format(dateObj);
  document.getElementById('edition-date').textContent = formatted;

  const banner = document.getElementById('daily-digest-banner');
  if (dailyDigest) {
    document.getElementById('daily-digest-text').textContent = dailyDigest;
    const updatedDate = generatedAt ? new Date(generatedAt) : null;
    const updatedStr = updatedDate
      ? `Edición actualizada · ${updatedDate.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`
      : '';
    document.getElementById('edition-updated').textContent = updatedStr;
    banner.classList.remove('hidden');
  }
}

// ======================== FILTRO / ALGORITMO ========================
function getFilteredArticles() {
  if (!state.edition || !Array.isArray(state.edition.articles)) return [];
  const all = state.edition.articles;

  if (state.activeCategory !== 'all') {
    return all.filter((a) => a.category === state.activeCategory);
  }

  const countsByCat = {};
  const maxPerWeightFull = { 0: 0, 1: 1, 2: 2, 3: 4 };
  const maxPerWeightExpress = { 0: 0, 1: 0, 2: 1, 3: 2 };
  const limits = state.prefs.mode === 'express' ? maxPerWeightExpress : maxPerWeightFull;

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

  return state.prefs.mode === 'express' ? selected.slice(0, 6) : selected.slice(0, 14);
}

// ======================== RENDER DEL FEED APPLE NEWS ========================
function renderFeed() {
  const feedEl = document.getElementById('news-feed');
  const finishEl = document.getElementById('finish-card');
  const articles = getFilteredArticles();

  const catObj = CATEGORIES.find((c) => c.id === state.activeCategory);
  document.getElementById('section-heading').textContent =
    state.activeCategory === 'all' ? 'Destacadas' : catObj?.short || 'Sección';

  updateProgressBar(articles);

  if (!articles.length) {
    feedEl.innerHTML = `
      <div class="empty-state">
        <h3>Sin noticias en esta sección</h3>
        <p>Ajusta tu algoritmo abajo a la derecha o prueba otra categoría.</p>
      </div>
    `;
    finishEl.classList.add('hidden');
    return;
  }

  const [hero, ...rest] = articles;
  const featured = rest.slice(0, 2);
  const compact = rest.slice(2);

  let html = renderHeroCard(hero);

  if (featured.length > 0) {
    html += `<div class="featured-grid">${featured.map(renderGridCard).join('')}</div>`;
  }

  if (compact.length > 0) {
    html += `<div class="compact-group">${compact.map(renderCompactRow).join('')}</div>`;
  }

  feedEl.innerHTML = html;
  attachImageFallbacks(feedEl);

  finishEl.classList.remove('hidden');
  const allRead = articles.every((a) => state.readIds.has(a.id));
  document.getElementById('finish-title').textContent = allRead
    ? '¡Edición completada!'
    : 'Fin de tu edición';
  document.getElementById('finish-subtitle').textContent = allRead
    ? 'Ya estás 100 % al día sin caer en el scroll infinito. Puedes cerrar Pulso.'
    : 'Has recorrido todos los temas clave del día. Abre los que quieras leer al completo.';
  document.getElementById('mark-all-read-btn').classList.toggle('hidden', allRead);
  document.getElementById('reset-read-btn').classList.toggle('hidden', state.readIds.size === 0);
}

function getArticleLang(article) {
  if (!article.bilingual) return 'es';
  return state.cardLangOverrides[article.id] || state.prefs.intlLang || 'en';
}

function getArticleContent(article, lang) {
  if (article.bilingual && lang === 'en' && article.en) return article.en;
  return article.es || article;
}

function getCatMeta(catId) {
  return CATEGORIES.find((c) => c.id === catId) || { short: catId, monogram: 'PL' };
}

function renderMediaBlock(article, isSmall = false) {
  const cat = getCatMeta(article.category);
  const safeImg = safeHttpUrl(article.imageUrl);
  const fallbackHtml = `<div class="typo-cover typo-${escapeAttr(article.category)} ${isSmall ? 'typo-cover-small' : ''}" data-monogram="${escapeAttr(cat.monogram)}"></div>`;

  if (safeImg && safeImg !== '#') {
    return `<img src="${safeImg}" alt="" loading="lazy" data-fallback-cat="${escapeAttr(article.category)}" data-fallback-mono="${escapeAttr(cat.monogram)}" data-fallback-small="${isSmall ? '1' : '0'}" />`;
  }
  return fallbackHtml;
}

function attachImageFallbacks(container) {
  container.querySelectorAll('img[data-fallback-cat]').forEach((img) => {
    img.addEventListener(
      'error',
      () => {
        const cat = img.dataset.fallbackCat || 'espana';
        const mono = img.dataset.fallbackMono || 'PL';
        const small = img.dataset.fallbackSmall === '1';
        const div = document.createElement('div');
        div.className = `typo-cover typo-${cat} ${small ? 'typo-cover-small' : ''}`;
        div.dataset.monogram = mono;
        img.replaceWith(div);
      },
      { once: true }
    );
  });
}

function renderMicroBias(article) {
  const dist = article.biasDistribution;
  if (!dist) return '';
  const l = dist.left || 0;
  const c = dist.center || 0;
  const r = dist.right || 0;
  const total = l + c + r;
  if (!total) return '';

  const pL = Math.round((l / total) * 100);
  const pC = Math.round((c / total) * 100);
  const pR = Math.max(0, 100 - pL - pC);
  const count = article.sources?.length || total;

  return `
    <span class="micro-bias" title="Cobertura: Izq ${pL}% · Centro ${pC}% · Der ${pR}%">
      <span class="micro-bias-bar">
        ${pL > 0 ? `<span class="bias-seg-left" style="width:${pL}%"></span>` : ''}
        ${pC > 0 ? `<span class="bias-seg-center" style="width:${pC}%"></span>` : ''}
        ${pR > 0 ? `<span class="bias-seg-right" style="width:${pR}%"></span>` : ''}
      </span>
      <span>${count} ${count === 1 ? 'fuente' : 'fuentes'}</span>
    </span>
  `;
}

function renderLangSwitch(article, lang) {
  if (!article.bilingual) return '';
  return `
    <div class="lang-switch">
      <button class="lang-btn ${lang === 'en' ? 'active' : ''}" data-card-lang="en" data-article-id="${escapeAttr(article.id)}">EN</button>
      <button class="lang-btn ${lang === 'es' ? 'active' : ''}" data-card-lang="es" data-article-id="${escapeAttr(article.id)}">ES</button>
    </div>
  `;
}

function renderHeroCard(article) {
  const lang = getArticleLang(article);
  const content = getArticleContent(article, lang);
  const cat = getCatMeta(article.category);
  const verdict = VERDICT_META[article.verdict] || VERDICT_META.contrastado;
  const isRead = state.readIds.has(article.id);

  return `
    <article class="hero-card ${isRead ? 'is-read' : ''}" data-article-id="${escapeAttr(article.id)}">
      <div class="hero-media">
        ${renderMediaBlock(article, false)}
        <div class="hero-media-scrim"></div>
        <div class="hero-media-kicker">
          <span>PORTADA · ${escapeHtml(cat.short)}</span>
        </div>
      </div>
      <div class="hero-body">
        <div class="meta-row" style="margin-bottom:8px;">
          <div class="kicker-group">
            <span class="verdict-chip verdict-${escapeAttr(article.verdict)}">${verdict.icon} ${verdict.label}</span>
          </div>
          ${renderLangSwitch(article, lang)}
        </div>
        <h2 class="hero-headline">${escapeHtml(content.headline)}</h2>
        <p class="hero-summary">${escapeHtml(content.summary)}</p>
        <div class="meta-foot">
          ${renderMicroBias(article)}
          <span>${article.readMinutes || 2} min de lectura ${isRead ? '· ✓ Leída' : ''}</span>
        </div>
      </div>
    </article>
  `;
}

function renderGridCard(article) {
  const lang = getArticleLang(article);
  const content = getArticleContent(article, lang);
  const cat = getCatMeta(article.category);
  const verdict = VERDICT_META[article.verdict] || VERDICT_META.contrastado;
  const isRead = state.readIds.has(article.id);

  return `
    <article class="grid-card ${isRead ? 'is-read' : ''}" data-article-id="${escapeAttr(article.id)}">
      <div class="grid-media">
        ${renderMediaBlock(article, false)}
      </div>
      <div class="grid-body">
        <div class="meta-row">
          <div class="kicker-group">
            <span class="kicker">${escapeHtml(cat.short)}</span>
            <span class="verdict-chip verdict-${escapeAttr(article.verdict)}">${verdict.icon} ${verdict.label}</span>
          </div>
          ${renderLangSwitch(article, lang)}
        </div>
        <h3 class="grid-headline">${escapeHtml(content.headline)}</h3>
        <p class="grid-summary">${escapeHtml(content.summary)}</p>
        <div class="meta-foot">
          ${renderMicroBias(article)}
          <span>${article.readMinutes || 2} min${isRead ? ' · ✓' : ''}</span>
        </div>
      </div>
    </article>
  `;
}

function renderCompactRow(article) {
  const lang = getArticleLang(article);
  const content = getArticleContent(article, lang);
  const cat = getCatMeta(article.category);
  const verdict = VERDICT_META[article.verdict] || VERDICT_META.contrastado;
  const isRead = state.readIds.has(article.id);

  return `
    <article class="compact-row ${isRead ? 'is-read' : ''}" data-article-id="${escapeAttr(article.id)}">
      <div class="compact-main">
        <div class="meta-row">
          <div class="kicker-group">
            <span class="kicker">${escapeHtml(cat.short)}</span>
            <span class="verdict-chip verdict-${escapeAttr(article.verdict)}">${verdict.icon} ${verdict.label}</span>
          </div>
          ${renderLangSwitch(article, lang)}
        </div>
        <h3 class="compact-headline">${escapeHtml(content.headline)}</h3>
        <p class="compact-summary">${escapeHtml(content.summary)}</p>
        <div class="meta-foot">
          ${renderMicroBias(article)}
          <span>${article.readMinutes || 2} min${isRead ? ' · ✓' : ''}</span>
        </div>
      </div>
      <div class="compact-thumb">
        ${renderMediaBlock(article, true)}
      </div>
    </article>
  `;
}

function updateProgressBar(articles) {
  const total = articles.length;
  const readCount = articles.filter((a) => state.readIds.has(a.id)).length;
  const remainingMins = articles
    .filter((a) => !state.readIds.has(a.id))
    .reduce((sum, a) => sum + (a.readMinutes || 2), 0);

  const pct = total > 0 ? Math.round((readCount / total) * 100) : 0;
  document.getElementById('reading-progress-fill').style.width = `${pct}%`;

  const timeText = remainingMins > 0 ? `~${remainingMins} min restantes` : '¡Completado!';
  document.getElementById('reading-progress-text').textContent =
    `${readCount} de ${total} leídas · ${timeText}`;
}

// ======================== READER VIEW (PERIÓDICO COMPLETO) ========================
function openArticleModal(articleId) {
  const article = state.edition?.articles?.find((a) => a.id === articleId);
  if (!article) return;

  state.openArticleId = articleId;
  state.readIds.add(articleId);
  saveReadIds();
  renderFeed();

  renderReaderContent(article);
  const overlay = document.getElementById('article-modal');
  overlay.classList.remove('hidden');
  document.getElementById('modal-body').scrollTop = 0;
  document.body.style.overflow = 'hidden';
}

function buildProseParagraphs(content) {
  if (Array.isArray(content.fullArticle) && content.fullArticle.length > 0) {
    return content.fullArticle.filter((p) => typeof p === 'string' && p.trim().length > 0);
  }
  // Fallback elegante si una edición anterior no trae fullArticle
  return [content.whatHappened, content.whyItMatters, content.perspectives].filter(Boolean);
}

function renderFullBiasBar(dist) {
  if (!dist) return '';
  const l = dist.left || 0;
  const c = dist.center || 0;
  const r = dist.right || 0;
  const total = l + c + r;
  if (!total) return '';

  const pL = Math.round((l / total) * 100);
  const pC = Math.round((c / total) * 100);
  const pR = Math.max(0, 100 - pL - pC);

  return `
    <div class="bias-bar-full" role="img" aria-label="Izquierda ${pL}%, Centro ${pC}%, Derecha ${pR}%">
      ${pL > 0 ? `<div class="bias-seg-left" style="width:${pL}%"></div>` : ''}
      ${pC > 0 ? `<div class="bias-seg-center" style="width:${pC}%"></div>` : ''}
      ${pR > 0 ? `<div class="bias-seg-right" style="width:${pR}%"></div>` : ''}
    </div>
    <div class="bias-legend">
      <span><i class="dot dot-left"></i>Izquierda ${pL}%</span>
      <span><i class="dot dot-center"></i>Centro ${pC}%</span>
      <span><i class="dot dot-right"></i>Derecha ${pR}%</span>
    </div>
  `;
}

function renderReaderContent(article) {
  const lang = getArticleLang(article);
  const content = getArticleContent(article, lang);
  const cat = getCatMeta(article.category);
  const verdict = VERDICT_META[article.verdict] || VERDICT_META.contrastado;
  const paragraphs = buildProseParagraphs(content);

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
          <h3>Vocabulario clave (English Practice)</h3>
          <ul class="vocab-list">
            ${article.vocab
              .map((v) => `<li><strong>${escapeHtml(v.term)}</strong> — ${escapeHtml(v.meaning)}</li>`)
              .join('')}
          </ul>
        </div>
      `
      : '';

  const sourcesHtml =
    Array.isArray(article.sources) && article.sources.length
      ? `
        <div class="analysis-panel">
          <h3>Fuentes originales (${article.sources.length})</h3>
          <div class="sources-list">
            ${article.sources
              .map(
                (s) => `
              <a class="source-item" href="${safeHttpUrl(s.url)}" target="_blank" rel="noopener noreferrer">
                <div class="source-meta">
                  <div class="source-name">
                    ${escapeHtml(s.name)}
                    <span class="bias-tag bias-tag-${escapeAttr(s.bias || 'center')}">${BIAS_LABELS[s.bias] || 'Centro'}</span>
                  </div>
                  <div class="source-orig-title">${escapeHtml(s.originalTitle || 'Abrir artículo original')}</div>
                </div>
                <span aria-hidden="true">↗</span>
              </a>
            `
              )
              .join('')}
          </div>
        </div>
      `
      : '';

  const modalBody = document.getElementById('modal-body');
  modalBody.innerHTML = `
    <article class="reader-article">
      <div class="reader-hero-img">
        ${renderMediaBlock(article, false)}
      </div>

      <div class="reader-content">
        <div class="reader-kicker-row">
          <span class="kicker">${escapeHtml(cat.short)}</span>
          <span class="verdict-chip verdict-${escapeAttr(article.verdict)}">${verdict.icon} ${verdict.label}</span>
        </div>

        <h1 id="reader-headline" class="reader-headline">${escapeHtml(content.headline)}</h1>
        <p class="reader-standfirst">${escapeHtml(content.summary)}</p>

        <div class="reader-byline">
          <span>Redacción Pulso · ${article.sources?.length || 1} fuentes contrastadas</span>
          <span>${article.readMinutes || 2} min de lectura</span>
        </div>

        <div class="article-prose">
          ${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}
        </div>

        ${vocabHtml}

        <hr class="reader-divider" />

        <div class="analysis-panel">
          <h3>Radiografía de sesgo y fiabilidad</h3>
          <p>${escapeHtml(article.biasAnalysis || 'Información contrastada entre varias fuentes.')}</p>
          ${renderFullBiasBar(article.biasDistribution)}
        </div>

        <div class="analysis-panel">
          <h3>${lang === 'en' ? 'Quick briefing & perspectives' : 'Claves rápidas y posturas'}</h3>
          <div class="key-points-list">
            ${
              content.whatHappened
                ? `<div class="key-point"><strong>${lang === 'en' ? 'What happened' : 'Qué ha pasado'}</strong><span>${escapeHtml(content.whatHappened)}</span></div>`
                : ''
            }
            ${
              content.whyItMatters
                ? `<div class="key-point"><strong>${lang === 'en' ? 'Why it matters' : 'Por qué importa'}</strong><span>${escapeHtml(content.whyItMatters)}</span></div>`
                : ''
            }
            ${
              content.perspectives
                ? `<div class="key-point"><strong>${lang === 'en' ? 'Both sides' : 'Qué dicen unos y otros'}</strong><span>${escapeHtml(content.perspectives)}</span></div>`
                : ''
            }
          </div>
        </div>

        ${sourcesHtml}

        <div class="reader-footer">
          <button id="toggle-read-detail" class="btn-subtle">Marcar como no leída</button>
          <button id="close-detail-bottom" class="btn-primary">Volver a Hoy</button>
        </div>
      </div>
    </article>
  `;

  attachImageFallbacks(modalBody);

  document.getElementById('toggle-read-detail').addEventListener('click', () => {
    state.readIds.delete(article.id);
    saveReadIds();
    closeModals();
    renderFeed();
  });

  document.getElementById('close-detail-bottom').addEventListener('click', closeModals);
}

// ======================== AJUSTES ========================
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
          <span>${cat.label}</span>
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

function selectCategory(catId) {
  state.activeCategory = catId;
  document.querySelectorAll('.cat-tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.cat === catId);
  });
  document.querySelectorAll('.tabbar-item[data-tab]').forEach((t) => {
    t.classList.toggle('active', t.dataset.tab === catId);
  });
  renderFeed();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ======================== EVENTOS ========================
function bindUIEvents() {
  document.getElementById('theme-toggle').addEventListener('click', cycleThemeQuick);

  document.getElementById('settings-btn').addEventListener('click', () => {
    renderSettingsControls();
    document.getElementById('settings-modal').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  });

  document.getElementById('settings-close').addEventListener('click', closeModals);
  document.getElementById('modal-close').addEventListener('click', closeModals);

  document.getElementById('settings-modal').addEventListener('click', (e) => {
    if (e.target.id === 'settings-modal') closeModals();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModals();
  });

  // Tamaño de texto en Reader
  document.getElementById('font-dec').addEventListener('click', () => {
    applyReaderSize(state.prefs.readerSize - 1);
    savePrefs();
  });
  document.getElementById('font-inc').addEventListener('click', () => {
    applyReaderSize(state.prefs.readerSize + 1);
    savePrefs();
  });

  // Modo 5m / 15m
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.prefs.mode = btn.dataset.mode;
      savePrefs();
      syncModeButtons();
      renderFeed();
    });
  });

  // Tabs superiores
  document.getElementById('category-strip').addEventListener('click', (e) => {
    const tab = e.target.closest('.cat-tab');
    if (tab) selectCategory(tab.dataset.cat);
  });

  // Tab Bar inferior iOS
  document.querySelectorAll('.tabbar-item[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => selectCategory(btn.dataset.tab));
  });

  // Clicks en tarjetas y switch EN/ES
  document.getElementById('news-feed').addEventListener('click', (e) => {
    const langBtn = e.target.closest('[data-card-lang]');
    if (langBtn) {
      e.stopPropagation();
      state.cardLangOverrides[langBtn.dataset.articleId] = langBtn.dataset.cardLang;
      renderFeed();
      return;
    }

    const card = e.target.closest('[data-article-id]');
    if (card) openArticleModal(card.dataset.articleId);
  });

  // Toggle EN/ES en Reader
  document.getElementById('modal-lang-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-lang]');
    if (!btn || !state.openArticleId) return;
    state.cardLangOverrides[state.openArticleId] = btn.dataset.lang;
    const article = state.edition.articles.find((a) => a.id === state.openArticleId);
    if (article) renderReaderContent(article);
    renderFeed();
  });

  // Cierre de edición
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

  // Ajustes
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

// ======================== UTILIDADES Y SEGURIDAD ========================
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
