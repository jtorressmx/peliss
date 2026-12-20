# Peliss

Diario personal de películas y series para Android.

[Descargar el APK para Android (ARM64)](https://github.com/jtorressmx/peliss/releases/latest)

## Desarrollo

Con Node.js 24 y npm, instala las dependencias con `npm ci` y abre la vista web con `npm run web`. Para ejecutar la app en Android, configura Android Studio y el SDK, y usa `npm run android`.

La app solicita tu clave de [TMDB](https://www.themoviedb.org/settings/api) al abrirla. Para usar Google Drive en una compilación propia, registra la huella SHA-1 de su firma para el identificador de la app en Google Cloud.

## Licencia

El código de Peliss se publica bajo la [licencia MIT](LICENSE). Los iconos de Lucide y Feather conservan sus [licencias](assets/icons/LICENSE). Peliss utiliza la API de TMDB. TMDB no avala ni certifica esta aplicación.
