# Guía de Despliegue en GitHub Codespaces (Modo Webhook HTTPS)

Esta guía explica cómo levantar una instancia independiente de **PictaBot** en **GitHub Codespaces** usando **Webhook HTTPS de Telegram**, asistente interactivo `.env` en consola y ejecución en segundo plano con auto-reinicio.

> **Importante sobre seguridad:** Nunca escribas tu token de Telegram ni tu usuario o contraseña de Picta dentro de archivos del repositorio. El archivo `.env` está excluido en `.gitignore` y se crea únicamente dentro de tu Codespace privado con permisos `0600`.

---

## 1. Abrir el proyecto en GitHub Codespaces

1. Sube este proyecto a **tu propio repositorio privado** en GitHub.
2. Haz clic en **Code → Codespaces → Create codespace on main**.
3. Espera unos segundos a que termine la preparación inicial (`.devcontainer/devcontainer.json`):
   - Instala automáticamente **Node.js 22**, `ffmpeg`, `unzip` y `tar`.
   - Crea las carpetas locales persistentes `data/bot_state` y `data/scratch`.
   - Ejecuta `npm install && npm run build`.

---

## 2. Configurar tus credenciales por consola (`.env`)

En la terminal de Codespaces ejecuta:

```bash
npm run setup
```

*(También se abrirá automáticamente si ejecutas `npm start` por primera vez sin `.env`.)*

El asistente te pedirá paso a paso:
1. **`TELEGRAM_BOT_TOKEN`**: el token de tu bot creado con `@BotFather`.
2. **`MASTER_ADMIN_CHAT_ID`**: tu ID numérico de Telegram (puedes verlo con `@userinfobot`).
3. **`PICTA_USERNAME`** y **`PICTA_PASSWORD`**: tu usuario o teléfono y contraseña de tu cuenta de Picta.
4. **`WEBHOOK_DOMAIN`**: presiona **Enter** para que el bot detecte automáticamente la URL HTTPS de tu Codespace (`https://<nombre-codespace>-3000.app.github.dev`).
5. **Opcionales**: `TELEGRAM_API_ID` y `TELEGRAM_API_HASH` (de `my.telegram.org`, recomendados para archivos > 20 MB), ID de tu canal en Picta (Enter = autodetectar) y `TMDB_API_KEY`.

Al terminar, se generan automáticamente las llaves internas `VAULT_ENCRYPTION_KEY` y `TELEGRAM_WEBHOOK_SECRET` en tu `.env`.

---

## 3. Verificar que el puerto `3000` sea Público (obligatorio para Webhook)

Para que los servidores de Telegram puedan enviar mensajes a `/api/telegram/webhook`:

1. En la parte inferior de Codespaces abre la pestaña **Ports** (Puertos).
2. Busca el puerto **3000** (`PictaBot Webhook & Health`).
3. Verifica que la columna **Visibility** diga **`Public`**.
   - Si dice `Private`, haz clic derecho sobre la fila → **Port Visibility → Public** (o ejecuta en terminal: `gh codespace ports visibility 3000:public -c "$CODESPACE_NAME"`).

> El bot protege automáticamente el endpoint `/api/telegram/webhook` validando el `secret_token` oficial de Telegram y bloquea el acceso remoto a las rutas internas (`/api/live-state`, `/api/picta/*`, `/api/jobs/*`) para que solo puedan consultarse localmente dentro del Codespace.

---

## 4. Iniciar y gestionar el bot en segundo plano

Una vez creado `.env` y con el puerto `3000` en `Public`, arranca el bot en segundo plano:

```bash
npm run start:bg
```

Comandos diarios disponibles:
- **Ver estado, modo Webhook y URL activa**:
  ```bash
  npm run status:bg
  ```
- **Ver los últimos registros en consola** (o añadir `-- -f` para seguirlos en vivo):
  ```bash
  npm run logs:bg
  ```
- **Reiniciar o detener el bot**:
  ```bash
  npm run restart:bg
  npm run stop:bg
  ```
- **Reconfigurar credenciales en cualquier momento**:
  ```bash
  npm run setup
  ```

---

## 5. Notas importantes sobre GitHub Codespaces

- **Auto-reinicio del supervisor**: Si el proceso sufre una caída puntual o ejecutas `/actualizar` en Telegram, el supervisor integrado relanza el bot automáticamente con espera progresiva.
- **Suspensión por inactividad**: GitHub Codespaces suspende el contenedor tras un tiempo sin actividad en el navegador/editor (por defecto ~30 minutos en planes gratuitos, configurable hasta 240 minutos en la configuración de GitHub Codespaces). Cuando el Codespace se suspende, el Webhook no responde hasta volver a abrir el Codespace y ejecutar `npm run start:bg` si fue apagado.
- **Respaldo en la nube**: Tu instancia cuenta con su propia bóveda cifrada independiente en Telegram (`/restaurar_nube`) asociada a tu `TELEGRAM_BOT_TOKEN` y `MASTER_ADMIN_CHAT_ID`.
