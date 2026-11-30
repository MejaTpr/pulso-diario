#!/usr/bin/env node
// ============================================================
// PULSO DIARIO — Generador automático de edición diaria (0€)
// Usa Node 20+ nativo (sin dependencias npm) + RSS + Gemini API Free Tier
// ============================================================

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RSS_SOURCES } from './sources.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT_DIR, 'data', 'edition.json');

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.0-flash', 'gemini-2.5-flash'];

// ======================== PARSER RSS/ATOM LIGERO ========================
function stripCdata(str = '') {
  return str.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

function decodeXmlEntities(str = '') {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block, tag) {
  const regex = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(regex);
  return match ? decodeXmlEntities(stripCdata(match[1])) : '';
}

function extractAtomLink(block) {
  const match = block.match(/<link[^>]+href=["']([^"']+)["'][^>]*>/i);
  return match ? match[1] : extractTag(block, 'link');
}

function extractImageUrl(block) {
  const patterns = [
    /<media:content[^>]+url=["'](https:\/\/[^"']+)["'][^>]*>/i,
    /<media:thumbnail[^>]+url=["'](https:\/\/[^"']+)["'][^>]*>/i,
    /<enclosure[^>]+type=["']image\/[^"']+["'][^>]+url=["'](https:\/\/[^"']+)["'][^>]*>/i,
    /<enclosure[^>]+url=["'](https:\/\/[^"']+)["'][^>]+type=["']image\/[^"']+["'][^>]*>/i,
    /<img[^>]+src=["'](https:\/\/[^"']+)["'][^>]*>/i
  ];
  for (const rx of patterns) {
    const m = block.match(rx);
    if (m && m[1] && !/pixel|tracker|avatar|logo|icon|1x1/i.test(m[1])) {
      return m[1].replace(/&amp;/g, '&');
    }
  }
  return '';
}

function parseFeedXml(xml, source) {
  const items = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  const entryMatches = xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
  const blocks = itemMatches.length > 0 ? itemMatches : entryMatches;

  for (const block of blocks.slice(0, source.limit || 6)) {
    const title = extractTag(block, 'title');
    const link = extractTag(block, 'link') || extractAtomLink(block);
    const description =
      extractTag(block, 'description') ||
      extractTag(block, 'summary') ||
      extractTag(block, 'content:encoded') ||
      '';
    const pubDate = extractTag(block, 'pubDate') || extractTag(block, 'updated') || '';
    const imageUrl = extractImageUrl(block);

    if (!title || title.length < 6) continue;

    items.push({
      source: source.name,
      category: source.category,
      bias: source.bias,
      isFactCheck: Boolean(source.isFactCheck),
      title: title.slice(0, 180),
      snippet: description.slice(0, 320),
      url: link || source.url,
      imageUrl: imageUrl || undefined,
      pubDate
    });
  }
  return items;
}

async function fetchSource(source) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(source.url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'PulsoDiarioBot/1.0 (+https://github.com)'
      }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const xml = await res.text();
    const parsed = parseFeedXml(xml, source);
    console.log(`  ✓ ${source.name}: ${parsed.length} titulares`);
    return parsed;
  } catch (err) {
    console.warn(`  ✗ ${source.name} omitido (${err.message})`);
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

// ======================== PROMPT PARA GEMINI ========================
function buildPrompt(allItems, todayStr) {
  const grouped = {};
  for (const item of allItems) {
    if (!grouped[item.category]) grouped[item.category] = [];
    grouped[item.category].push({
      source: item.source,
      bias: item.bias,
      factCheck: item.isFactCheck || undefined,
      title: item.title,
      snippet: item.snippet,
      url: item.url,
      imageUrl: item.imageUrl
    });
  }

  return `Eres el editor jefe de "Pulso", un diario digital neutral estilo Apple News + Ground News para un lector en España que quiere estar 100% informado en 15-20 minutos al día sin caer en el scroll infinito ni en el clickbait de redes sociales.

Fecha de hoy: ${todayStr}.

A continuación tienes titulares reales descargados hoy de distintos medios RSS (cada uno incluye su etiqueta orientativa de espectro editorial: "left", "center", "right", su imagen si existe, y si es un verificador de bulos).

TU TAREA:
Crea la edición diaria en JSON estricto seleccionando y agrupando las noticias más relevantes en exactamente estas cantidades aproximadas (total 12 a 14 artículos):
- "espana": 4 artículos (incluye 1 bulo desmentido si aparece en Maldita/Newtral; agrupa noticias cubiertas por medios de izquierda, centro y derecha para comparar enfoques).
- "internacional": 3 artículos (IMPORTANTÍSIMO: para esta categoría "bilingual": true, debes redactar tanto "en" en inglés periodístico natural de nivel B2/C1 como "es" en castellano — incluyendo el artículo completo "fullArticle" en ambos idiomas — y añadir un array "vocab" con 3 palabras/expresiones útiles del texto en inglés y su significado en español).
- "viral": 2 artículos (tendencias reales de internet/Google Trends España/cultura digital, explicando de qué habla todo el mundo sin caer en el sensacionalismo).
- "gtavi": 2 artículos (prioriza cualquier noticia real sobre GTA VI / Rockstar; si hoy no hay 2 noticias nuevas de GTA VI, completa el segundo con la noticia más importante del día sobre videojuegos).
- "tecnologia": 2 artículos (IA, gadgets, ciencia/tech relevante).
- "deportes": 1 artículo (un único resumen muy breve con lo más destacado del día deportivo).

ESTILO PERIODÍSTICO COMPLETO (MUY IMPORTANTE):
- Además de las claves rápidas ("whatHappened", "whyItMatters", "perspectives"), DEBES redactar "fullArticle" como un array de 4 a 5 párrafos bien escritos, con estilo de periódico serio de toda la vida (narrativa fluida, contexto, datos de las fuentes, impacto y posturas enfrentadas explicadas con rigor). Que el lector sienta que está leyendo una noticia completa y bien escrita, nunca telegráfica ni robótica.
- No inventes datos ni cifras que no estén en los titulares/extractos; si falta un detalle oficial, dilo con transparencia.

REGLAS DE RIGOR Y NEUTRALIDAD:
1. Reescribe los titulares para que sean 100% neutrales, elegantes, periodísticos y SIN clickbait.
2. En "imageUrl", elige la mejor URL de imagen REAL ("imageUrl") de una de las fuentes agrupadas para ese artículo (si ninguna trae imagen, deja ""). NUNCA inventes URLs de imágenes.
3. En "biasDistribution", cuenta cuántas fuentes de tu array "sources" son "left", "center" y "right".
4. En "verdict", usa SOLO uno de estos 4 valores exactos:
   - "contrastado"
   - "opinativo"
   - "viral_sin_confirmar"
   - "bulo_desmentido"
5. En "biasAnalysis", explica en 2-3 frases directas si la información es sólida o si hay sesgo/manipulación/clickbait y cómo la encuadra cada lado.
6. Usa EXCLUSIVAMENTE URLs y nombres de fuentes que aparezcan en los datos de entrada.

FORMATO JSON EXACTO DE SALIDA:
{
  "date": "${todayStr}",
  "generatedAt": "${new Date().toISOString()}",
  "dailyDigest": "Resumen ejecutivo de 2 frases con el pulso general del día.",
  "articles": [
    {
      "id": "esp-1",
      "category": "espana",
      "importance": 5,
      "readMinutes": 3,
      "bilingual": false,
      "verdict": "opinativo",
      "imageUrl": "https://...",
      "biasDistribution": { "left": 1, "center": 1, "right": 1 },
      "biasAnalysis": "Explicación clara de sesgo, fiabilidad y encuadre.",
      "es": {
        "headline": "Titular periodístico neutral y elegante",
        "summary": "Entradilla de 1-2 frases para la portada.",
        "fullArticle": [
          "Primer párrafo periodístico (lead) con el núcleo de la noticia.",
          "Segundo párrafo con el contexto y los antecedentes clave.",
          "Tercer párrafo con los detalles y reacciones de las distintas partes.",
          "Cuarto párrafo con el impacto práctico y qué pasará a continuación."
        ],
        "whatHappened": "Resumen breve en 1-2 frases de los hechos.",
        "whyItMatters": "Por qué importa al ciudadano de a pie.",
        "perspectives": "Cómo lo cuenta la izquierda vs la derecha (o distintas posturas)."
      },
      "en": null,
      "vocab": [],
      "sources": [
        { "name": "Nombre medio", "bias": "left", "url": "https://...", "originalTitle": "Titular original del RSS" }
      ]
    }
  ]
}

DATOS RSS DE HOY:
${JSON.stringify(grouped, null, 0)}
`;
}

// ======================== LLAMADA A GEMINI API ========================
async function discoverFlashModels() {
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
      headers: { 'x-goog-api-key': GEMINI_API_KEY }
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.models || [])
      .filter(
        (m) =>
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent') &&
          /gemini.*flash/i.test(m.name) &&
          !/lite|8b|thinking|audio|image|live|tts/i.test(m.name)
      )
      .map((m) => m.name.replace(/^models\//, ''))
      .reverse();
  } catch {
    return [];
  }
}

async function callGemini(prompt) {
  if (!GEMINI_API_KEY) {
    throw new Error('Falta la variable de entorno GEMINI_API_KEY');
  }

  const discovered = await discoverFlashModels();
  const candidates = [...new Set([...GEMINI_MODELS, ...discovered])];

  let lastError = null;
  for (const model of candidates) {
    console.log(`🤖 Llamando a Gemini (${model})...`);
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': GEMINI_API_KEY
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.35,
            maxOutputTokens: 16384,
            responseMimeType: 'application/json'
          }
        })
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`HTTP ${res.status}: ${errText.slice(0, 220)}`);
      }

      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) throw new Error('Respuesta vacía de Gemini');

      const cleaned = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      const parsed = JSON.parse(cleaned);
      if (!Array.isArray(parsed.articles) || parsed.articles.length === 0) {
        throw new Error('El JSON devuelto no contiene artículos');
      }
      return parsed;
    } catch (err) {
      console.warn(`  ⚠ Falló ${model}: ${err.message}`);
      lastError = err;
    }
  }
  throw lastError;
}

// ======================== NORMALIZACIÓN Y GUARDADO ========================
function sanitizeImageUrl(url) {
  if (!url || typeof url !== 'string') return '';
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.href : '';
  } catch {
    return '';
  }
}

function normalizeEdition(edition, todayStr) {
  const validVerdicts = new Set(['contrastado', 'opinativo', 'viral_sin_confirmar', 'bulo_desmentido']);
  edition.date = todayStr;
  edition.generatedAt = new Date().toISOString();

  edition.articles = edition.articles.map((art, i) => {
    const sources = Array.isArray(art.sources) ? art.sources : [];
    const dist = { left: 0, center: 0, right: 0 };
    for (const s of sources) {
      if (s.bias === 'left') dist.left++;
      else if (s.bias === 'right') dist.right++;
      else dist.center++;
    }

    return {
      id: art.id || `art-${i + 1}`,
      category: art.category || 'espana',
      importance: Math.min(5, Math.max(1, Number(art.importance) || 3)),
      readMinutes: Math.min(5, Math.max(1, Number(art.readMinutes) || 2)),
      bilingual: Boolean(art.bilingual && art.en),
      verdict: validVerdicts.has(art.verdict) ? art.verdict : 'contrastado',
      imageUrl: sanitizeImageUrl(art.imageUrl),
      biasDistribution:
        dist.left + dist.center + dist.right > 0
          ? dist
          : art.biasDistribution || { left: 0, center: 1, right: 0 },
      biasAnalysis: art.biasAnalysis || 'Información recopilada de fuentes públicas.',
      es: art.es || { headline: 'Sin titular', summary: '', fullArticle: [] },
      ...(art.bilingual && art.en ? { en: art.en } : {}),
      ...(Array.isArray(art.vocab) && art.vocab.length ? { vocab: art.vocab } : {}),
      sources
    };
  });

  return edition;
}

async function main() {
  const todayStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid'
  }).format(new Date());

  console.log(`📰 Generando edición de Pulso para ${todayStr}...`);
  const results = await Promise.all(RSS_SOURCES.map(fetchSource));
  const allItems = results.flat();
  console.log(`📦 Total de titulares recogidos: ${allItems.length}`);

  if (allItems.length < 5) {
    throw new Error('Muy pocos titulares recogidos; abortando para no sobrescribir la edición actual.');
  }

  const prompt = buildPrompt(allItems, todayStr);
  const rawEdition = await callGemini(prompt);
  const finalEdition = normalizeEdition(rawEdition, todayStr);

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(finalEdition, null, 2), 'utf8');
  console.log(`✅ Edición guardada en ${OUTPUT_PATH} (${finalEdition.articles.length} artículos).`);
}

main().catch((err) => {
  console.error('❌ Error generando edición:', err);
  process.exit(1);
});
