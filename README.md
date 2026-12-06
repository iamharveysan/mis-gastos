# Mis Gastos

App estática en HTML, CSS y JavaScript. Registra y edita gastos en COP, muestra el historial y lee las categorías de la hoja. Google Sheets conserva los gastos y calcula el tablero.

## Publicar en GitHub Pages

1. Crea un repositorio y sube el contenido de esta carpeta a la raíz de la rama `main`.
2. En GitHub abre **Settings → Pages**. Selecciona **Deploy from a branch**, rama `main` y carpeta `/(root)`. Guarda y toma nota de la URL publicada.
3. En Google Cloud crea o selecciona un proyecto y habilita **Google Sheets API**. Configura la pantalla de consentimiento. Si usas una cuenta personal y la aplicación está en modo de pruebas, agrega tu propia cuenta como usuario de prueba.
4. Crea un **ID de cliente OAuth** de tipo **Aplicación web**. En **Orígenes autorizados de JavaScript**, agrega `https://TU-USUARIO.github.io`, sin la ruta del repositorio. Si usas un dominio personalizado, agrega el origen de ese dominio.
5. Pega el ID del cliente en `clientId` y el ID de tu hoja en `spreadsheetId`, dentro de `config.js`. Mantén la hoja privada. Guarda y sube el cambio. No agregues un secreto de cliente ni un token.
6. Abre la página publicada, pulsa **Conectar con Google** y entra con la cuenta que tiene permiso de edición en la hoja. Guarda un gasto y comprueba que aparezca en **Historial** y en el **Tablero** de Sheets.

El sitio puede ser visible públicamente. Las filas de gastos se consultan con la cuenta autorizada por Google. Mantén privada la hoja de cálculo. El token se conserva en memoria y al recargar la página debes conectar de nuevo. Si la cuenta sigue en modo de pruebas y Google revoca la autorización, vuelve a conceder el acceso.

[Publicar desde una rama en GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

[Configurar OAuth y Google Sheets API](https://developers.google.com/workspace/sheets/api/quickstart/js)
