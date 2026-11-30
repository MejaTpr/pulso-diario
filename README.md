# Pulso — Tu Edición Diaria (0 €/mes)

Web app móvil instalable en iPhone (PWA) estilo **Apple News + Ground News**, diseñada para mantenerte informado en **15-20 minutos al día** sin scroll infinito ni ruido de redes sociales.

## Qué incluye
- **Estilo Apple News** con **Modo Claro / Oscuro / Sistema**.
- **Anti-scroll infinito**: edición diaria cerrada con barra de progreso y tiempo estimado (`5 min` exprés o `15 min` completa).
- **Termómetro de medios**: muestra qué medios cubren cada noticia (*Izquierda / Centro / Derecha*) y un análisis de sesgo y fiabilidad (*Hecho contrastado*, *Alta carga opinativa*, *Viral / Sin confirmar*, *Bulo desmentido*).
- **Internacional bilingüe (EN / ES)**: cambia con un toque entre inglés y castellano + caja de vocabulario clave para mejorar tu inglés.
- **Tu propio algoritmo**: ajusta el peso de *España*, *Internacional*, *Viral*, *GTA VI y Videojuegos*, *Tecnología* y *Deportes* (en "Poco" por defecto).
- **100 % gratis (0 €/mes)**: GitHub Pages + GitHub Actions + RSS públicos + Gemini API (capa gratuita).

---

## Puesta en marcha en 5 minutos (0 €)

### 1. Sube esta carpeta a un repositorio de GitHub
Crea un repositorio público nuevo en GitHub (por ejemplo `pulso-diario`) y sube estos archivos:
```bash
git init
git add .
git commit -m "feat: primera versión de Pulso Diario"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/pulso-diario.git
git push -u origin main
```

### 2. Activa GitHub Pages (gratis)
1. En tu repositorio de GitHub, ve a **Settings → Pages**.
2. En **Build and deployment → Source**, elige **Deploy from a branch**.
3. Selecciona la rama **`main`** y la carpeta **`/ (root)`** y pulsa **Save**.
4. En 1 minuto tendrás tu URL lista: `https://TU_USUARIO.github.io/pulso-diario/`.

### 3. Añade tu API Key gratuita de Gemini (para que se actualice sola cada día)
1. Entra en [Google AI Studio](https://aistudio.google.com/apikey) y crea una **API Key gratuita**.
2. En tu repositorio de GitHub, ve a **Settings → Secrets and variables → Actions**.
3. Pulsa **New repository secret**:
   - Name: `GEMINI_API_KEY`
   - Secret: pega tu clave de Gemini.
4. Ve a la pestaña **Actions → Actualizar Edición Diaria de Pulso** y pulsa **Run workflow** para generar tu primera edición real al instante.
   - A partir de ahí, se actualizará sola **todos los días por la mañana (~07:30) y por la tarde (~19:30)** hora de España.

### 4. Anclar en tu iPhone como una app nativa
1. Abre tu URL de GitHub Pages en **Safari** en tu iPhone.
2. Toca el botón **Compartir** (abajo en el centro).
3. Pulsa **«Añadir a pantalla de inicio»**.
4. ¡Listo! Ya tienes **Pulso** en tu pantalla de inicio a pantalla completa.
