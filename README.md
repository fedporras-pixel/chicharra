# PC Fútbol
Cronómetro de entrenamientos de carrera por series, con GPS y registro de progreso. Es una web app sin dependencias ni compilación.

- `engine.js`: entrenamientos, medición por GPS y comparaciones (`node test.js`)
- `app.js`, `style.css`, `index.html`: la interfaz
- `sw.js`, `manifest.webmanifest`: instalable y sin conexión

El GPS necesita que se sirva por HTTPS (o `localhost`).

Cada cambio en `main` corre las pruebas y, si pasan, publica la app en GitHub Pages (`.github/workflows/pages.yml`).
Para activarlo una sola vez: Settings, Pages, Source: GitHub Actions.
