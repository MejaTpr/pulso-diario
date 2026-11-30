// Catálogo de fuentes RSS públicas y gratuitas (0€)
// Orientación editorial orientativa para el termómetro de cobertura:
// 'left' (izquierda/centro-izquierda), 'center' (centro/agencia/especializado), 'right' (derecha/centro-derecha)

export const RSS_SOURCES = [
  // ======================== ESPAÑA ========================
  {
    name: 'El País',
    category: 'espana',
    bias: 'left',
    url: 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/espana/portada',
    limit: 8
  },
  {
    name: 'elDiario.es',
    category: 'espana',
    bias: 'left',
    url: 'https://www.eldiario.es/rss/',
    limit: 8
  },
  {
    name: '20Minutos Nacional',
    category: 'espana',
    bias: 'center',
    url: 'https://www.20minutos.es/rss/nacional/',
    limit: 8
  },
  {
    name: 'El Confidencial',
    category: 'espana',
    bias: 'center',
    url: 'https://rss.elconfidencial.com/espana/',
    limit: 8
  },
  {
    name: 'El Mundo',
    category: 'espana',
    bias: 'right',
    url: 'https://e00-elmundo.uecdn.es/elmundo/rss/espana.xml',
    limit: 8
  },
  {
    name: 'ABC',
    category: 'espana',
    bias: 'right',
    url: 'https://www.abc.es/rss/2.0/espana/',
    limit: 8
  },
  {
    name: 'Maldita.es (Verificación)',
    category: 'espana',
    bias: 'center',
    isFactCheck: true,
    url: 'https://maldita.es/feed/',
    limit: 5
  },
  {
    name: 'Newtral (Verificación)',
    category: 'espana',
    bias: 'center',
    isFactCheck: true,
    url: 'https://www.newtral.es/feed/',
    limit: 5
  },

  // ======================== INTERNACIONAL (EN/ES) ========================
  {
    name: 'BBC News World',
    category: 'internacional',
    bias: 'center',
    url: 'https://feeds.bbci.co.uk/news/world/rss.xml',
    limit: 8
  },
  {
    name: 'The Guardian World',
    category: 'internacional',
    bias: 'left',
    url: 'https://www.theguardian.com/world/rss',
    limit: 7
  },
  {
    name: 'The Telegraph World',
    category: 'internacional',
    bias: 'right',
    url: 'https://www.telegraph.co.uk/news/rss.xml',
    limit: 6
  },
  {
    name: 'DW World',
    category: 'internacional',
    bias: 'center',
    url: 'https://rss.dw.com/rdf/rss-en-world',
    limit: 6
  },

  // ======================== VIRAL / INTERNET ========================
  {
    name: 'Google Trends España',
    category: 'viral',
    bias: 'center',
    url: 'https://trends.google.es/trending/rss?geo=ES',
    limit: 10
  },
  {
    name: 'Xataka Magnet',
    category: 'viral',
    bias: 'center',
    url: 'https://www.xataka.com/tag/internet/rss2.xml',
    limit: 6
  },
  {
    name: '20Minutos Tendencias',
    category: 'viral',
    bias: 'center',
    url: 'https://www.20minutos.es/rss/gonzoo/',
    limit: 6
  },

  // ======================== GTA VI Y VIDEOJUEGOS ========================
  {
    name: 'Google News — GTA VI',
    category: 'gtavi',
    bias: 'center',
    url: 'https://news.google.com/rss/search?q=%22GTA+VI%22+OR+%22GTA+6%22+OR+%22Grand+Theft+Auto+VI%22&hl=es&gl=ES&ceid=ES:es',
    limit: 8
  },
  {
    name: 'Vandal',
    category: 'gtavi',
    bias: 'center',
    url: 'https://vandal.elespanol.com/xml.cgi',
    limit: 8
  },
  {
    name: '3DJuegos',
    category: 'gtavi',
    bias: 'center',
    url: 'https://www.3djuegos.com/feedburner.xml',
    limit: 8
  },
  {
    name: 'IGN Games',
    category: 'gtavi',
    bias: 'center',
    url: 'https://feeds.feedburner.com/ign/games-all',
    limit: 6
  },

  // ======================== TECNOLOGÍA ========================
  {
    name: 'Xataka',
    category: 'tecnologia',
    bias: 'center',
    url: 'https://www.xataka.com/index.xml',
    limit: 8
  },
  {
    name: 'The Verge',
    category: 'tecnologia',
    bias: 'center',
    url: 'https://www.theverge.com/rss/index.xml',
    limit: 6
  },

  // ======================== DEPORTES (Resumen breve) ========================
  {
    name: 'AS Deportes',
    category: 'deportes',
    bias: 'center',
    url: 'https://feeds.as.com/mrss-s/pages/as/site/as.com/portada/',
    limit: 5
  },
  {
    name: 'Marca',
    category: 'deportes',
    bias: 'center',
    url: 'https://e00-marca.uecdn.es/rss/portada.xml',
    limit: 5
  }
];
