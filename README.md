# Equipo · Licencias y Home Office

**Licencias y home office del equipo**: planilla de licencias con días hábiles y feriados de Argentina, días fijos de home office por persona, home office general, alertas de presencialidad y cupo de la oficina, y un calendario semanal. Backend en **Go**, frontend en **React + TypeScript**, desplegado en **Cloud Run + Firestore**, con **app Android** (Kotlin).

[![ci](https://github.com/facundogirardi/equipo-licencias/actions/workflows/ci.yml/badge.svg)](https://github.com/facundogirardi/equipo-licencias/actions/workflows/ci.yml)
[![android](https://github.com/facundogirardi/equipo-licencias/actions/workflows/android.yml/badge.svg)](https://github.com/facundogirardi/equipo-licencias/actions/workflows/android.yml)
![Go](https://img.shields.io/badge/Go-1.27+-00ADD8?logo=go&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-React_19-3178C6?logo=typescript&logoColor=white)
![Cloud Run](https://img.shields.io/badge/Cloud_Run-Firestore-4285F4?logo=googlecloud&logoColor=white)

🌐 **Web:** https://equipo-licencias-771709309271.southamerica-east1.run.app · 📱 **App Android:** [descargar el APK](https://github.com/facundogirardi/equipo-licencias/releases/latest/download/equipo-licencias.apk)

> Pide usuario y contraseña: las cuentas las crea un administrador (ver [Cómo ingresar](#cómo-ingresar)). Antes de cargar datos reales del equipo, validalo con el área de seguridad.

Web interna para el equipo:

- **Licencias**: planilla para cargar licencias (vacaciones, enfermedad, estudio, etc.). Calcula los días hábiles sin contar fines de semana ni feriados, avisa si la licencia empieza o termina en un día no hábil, incluye la vista rápida **Licencias del equipo** (semanal/mensual) y exporta a CSV (abre bien en Excel). Solo los **administradores** cargan, editan y borran licencias; los **miembros** las consultan.
- **Home Office**: días fijos de cada persona (**tildado = presencial / `Ofi`**, sin tildar = home office / `HO`), cambios puntuales por fecha con **motivo** (ej. *Licencia médica*) y **auditoría** (`updatedBy`), carga de **rangos de excepciones** (hasta 366 días, salteando fines de semana y feriados), botón **Eliminar todas**, detalle semanal y alertas cuando alguien va menos días presenciales de los que le tocan. Las semanas ya terminadas (sábado/domingo), las licencias en días presenciales y las excepciones de HO con motivo no generan alertas.
- **Deben días (admin)**: seguimiento de las últimas 4, 8 o 12 semanas con el balance por persona (*debidos*, *extra/recuperados* y *balance*) y detalle semana a semana. Se recomienda recuperar el día en la misma semana; si no es posible, se compensa con días extra en otra semana.
- **Equipo (miembros)**: para usuarios no administradores, la pestaña *Equipo* muestra una tabla semanal simple donde cualquier miembro puede modificar días por excepción respetando el cupo máximo de la oficina (los feriados y días de HO general quedan bloqueados salvo para el admin). Bajar del mínimo presencial no bloquea, pero muestra una alerta de que debe recuperar el día. Debajo incluye el cuadro **Días fijos (habituales)** con el esquema real de cada persona.
- **Modalidad por persona**: *Estándar* (mínimo 2 días presenciales), *Viene 1 día a la semana* o *100% home office*. Las alertas usan el mínimo de cada persona; a quien hace 100% home no se le avisa de feriados en días de HO.
- **Configuración recomendada, cupo y permitir alertas**: en *Días fijos y modalidad* se muestra la carga diaria con los días fijos y una propuesta recomendada que cumple el mínimo de cada persona y el máximo de la oficina (por defecto 6). Cada alerta se puede aceptar (*Permitir*) y deshacer.
- **Feriados y home office general**: feriados nacionales de Argentina más feriados extra del equipo, y días hábiles de **home office general** (si caen en un día presencial, esa semana alcanza con 1 día en la oficina).
- **Usuarios y permisos**: login con usuario y contraseña (sin registro abierto). Los **miembros** ven en orden **Calendario → Equipo → Licencias**, consultan licencias y modifican días por excepción. Los **administradores** además gestionan licencias, CSV, equipo, home office, **Deben días**, feriados y **Usuarios**.
- **Calendario**: lunes a viernes (sin sábados ni domingos), con **número de semana ISO** (`Sem. XX` / `SXX`), vista **semanal** por defecto y vista **mensual** con contadores `Lic / Ofi / HO`, feriados, home office general y barra de proporción oficina / home. En fin de semana arranca en la próxima semana laboral. Los miembros ven un aviso cuando hay cambios puntuales cargados por el equipo, y quienes están de licencia no suman en oficina ni en home office. La app refresca los datos automáticamente al volver a la pestaña o app.
- **App Android**: la misma web dentro de una app (ver [App Android](#app-android)). En el celular la navegación pasa a una barra inferior, y el diseño respeta el modo oscuro del sistema.

| Capa | Tecnología |
|---|---|
| Backend | Go (`net/http`, sin frameworks) |
| Frontend | TypeScript + React + Vite |
| Datos en local | archivo JSON (`backend/data/data.json`) |
| Datos en GCP | Firestore (modo nativo) |
| Deploy | Cloud Run, con una sola imagen: Go sirve la API y el front ya compilado |
| Android | Kotlin, WebView que abre la web desplegada (`android/`) |

Los feriados nacionales salen de la API pública de [ArgentinaDatos](https://argentinadatos.com/), que incluye los traslados y los días puente. Se guardan en caché 24 h. Si la API no responde, el backend calcula una lista aproximada (feriados fijos, Carnaval, Semana Santa y la regla de traslados de la Ley 27.399, sin puentes).

## Objetivo

- Reemplazar la planilla compartida del equipo por una web que **calcula sola los días hábiles**, cruza licencias con feriados y controla el home office.
- Corre en Cloud Run con Firestore, dentro de la capa gratuita de GCP.

## Estructura

```
backend/
  cmd/server/main.go          arranque y configuración
  internal/api/               handlers HTTP + servidor del front (SPA)
  internal/store/             persistencia: jsonfile.go (local) y firestore.go (GCP)
  internal/holidays/          feriados de Argentina (API + cálculo de respaldo)
  internal/model/             tipos de datos y tipos de licencia
frontend/
  src/pages/                  Calendario, Licencias, HomeOffice, Feriados, Equipo
  src/data.ts                 estado compartido y la lógica de "¿qué hace X tal día?"
android/                      app Android (WebView), compilada por GitHub Actions
Dockerfile                    build multi-etapa (Node, Go y distroless)
```

## Correr en local

Requisitos: Go 1.27 o superior y Node 22 o superior.

En una terminal, el backend:

```powershell
cd backend
go run ./cmd/server
```

En otra terminal, el frontend con recarga en caliente:

```powershell
cd frontend
npm install
npm run dev
```

Abrí http://localhost:5173. Vite redirige `/api` al backend en `:8080`.

Para probarlo como en producción, con un solo proceso:

```powershell
cd frontend; npm run build; cd ../backend; go run ./cmd/server
```

Después abrí http://localhost:8080.

### Variables de entorno

| Variable | Default | Descripción |
|---|---|---|
| `PORT` | `8080` | Puerto HTTP |
| `STORE` | `json` | `json` o `firestore` |
| `DATA_FILE` | `data/data.json` | Archivo de datos si `STORE=json` |
| `GOOGLE_CLOUD_PROJECT` | — | Proyecto de GCP (obligatorio si `STORE=firestore`) |
| `FIRESTORE_DATABASE` | `(default)` | ID de la base de Firestore |
| `STATIC_DIR` | `../frontend/dist` | Carpeta del front compilado |
| `ADMIN_USERNAME` | `admin` | Usuario del primer administrador, que se crea solo si todavía no hay usuarios |
| `ADMIN_PASSWORD` | `admin` (solo en local) | Contraseña **temporal** de ese primer administrador: se cambia en el primer ingreso. Obligatoria con `STORE=firestore` |
| `SESSION_SECRET` | derivado de `ADMIN_PASSWORD` | Clave para firmar las sesiones. Si cambia, se cierran todas las sesiones |

## Seguridad

- **Login con usuario y contraseña.** No hay registro abierto: un administrador crea cada usuario con una contraseña temporal, que se cambia obligatoriamente en el primer ingreso. Las contraseñas se guardan con **argon2id** y tienen al menos 10 caracteres.
- **Sesión** en una cookie `HttpOnly`, `Secure` y `SameSite=Strict`, firmada con HMAC y con vencimiento a las 12 horas (30 días con *Recordarme en este dispositivo*). Cambiar la contraseña, resetearla o deshabilitar al usuario cierra sus sesiones abiertas.
- **Toda la API exige sesión**, salvo `/api/me`, el login y el logout. Las rutas de administración devuelven 403 a los miembros.
- **Fuerza bruta:** después de 5 intentos fallidos para un usuario (o 20 desde una IP) el login se bloquea 15 minutos. El mensaje de error y el tiempo de respuesta son iguales exista o no el usuario.
- **CSRF:** las peticiones que modifican datos exigen el encabezado `X-Requested-With: equipo-licencias`, que un sitio ajeno no puede enviar.
- **Encabezados:** CSP sin scripts de terceros, `X-Frame-Options: DENY` y `nosniff`.
- Un administrador no puede borrarse, deshabilitarse ni quitarse el rol a sí mismo, así que siempre queda al menos uno.

## Cómo ingresar

1. **Primera vez:** entrar con el usuario `admin` (o el de `ADMIN_USERNAME`) y la contraseña de `ADMIN_PASSWORD`. En Cloud Run: `gcloud secrets versions access latest --secret equipo-admin-password`. La app pide elegir una contraseña nueva.
2. **Sumar al equipo:** en **Usuarios → Nuevo usuario** se crea cada cuenta con rol *Miembro* o *Administrador*. La app genera una contraseña temporal y la muestra una sola vez para pasársela a la persona por un canal privado.
3. **Recordarme:** en el ingreso, *Recordarme en este dispositivo* guarda el usuario y mantiene la sesión 30 días (si no, vence a las 12 horas). La contraseña la guarda el navegador si aceptás cuando lo ofrece.
4. **Olvido de contraseña:** un administrador usa **Resetear clave** y le pasa la nueva clave temporal.

## API

Todas las rutas, salvo las tres primeras, requieren sesión. Las que modifican datos requieren además el encabezado `X-Requested-With: equipo-licencias`.

| Método | Ruta | |
|---|---|---|
| GET | `/api/me` | usuario de la sesión, o `{"user": null}` |
| POST | `/api/auth/login` | `{username, password, remember}` |
| POST | `/api/auth/logout` | cierra la sesión |
| POST | `/api/auth/password` | cambiar la propia contraseña `{current, new}` |
| GET/POST | `/api/users` | listar / crear usuario `{username, name, role, password}` (admin) |
| PUT/DELETE | `/api/users/{username}` | editar `{name, role, disabled}` / borrar (admin) |
| POST | `/api/users/{username}/password` | resetear con una contraseña temporal `{password}` (admin) |
| GET/POST | `/api/people` | listar / crear persona `{name, email, homeOfficeDays:[1..5], workMode, inactive}` (`workMode`: `estandar`, `un-dia` o `remoto`; `inactive` es opcional y, si no viene, no cambia) |
| PUT/DELETE | `/api/people/{id}` | editar / borrar (también borra sus licencias) |
| GET | `/api/leave-types` | tipos de licencia válidos |
| GET/POST | `/api/leaves` | listar / crear `{personId, type, from, to, notes}` |
| PUT/DELETE | `/api/leaves/{id}` | editar / borrar |
| GET | `/api/holidays?year=2026` | feriados nacionales y extra del año |
| POST | `/api/holidays/extra` | crear feriado extra `{date, name, kind}` (`feriado` o `homeoffice`; este último llega en la lista con `type: "homeoffice"`) |
| DELETE | `/api/holidays/extra/{id}` | borrar feriado extra |
| GET/PUT | `/api/settings` | ajustes generales `{alertWeeks, maxOffice}` (`maxOffice` 0 = sin límite; cambiarlos: admin) |
| GET/PUT | `/api/alert-acks` | listar / permitir una alerta `{kind, personId, date, note}` (`kind`: `pocos-presenciales` u `oficina-llena`; `date`: lunes de la semana, o el día en `oficina-llena`) |
| DELETE | `/api/alert-acks/{id}` | deshacer una alerta permitida |
| GET/PUT | `/api/ho-exceptions` | listar / cargar un cambio puntual de HO `{personId, date, homeOffice, note}` (guarda `updatedBy`; miembros validan cupo y mínimo) |
| POST | `/api/ho-exceptions/range` | cargar un rango de excepciones `{personId, from, to, homeOffice, note}` salteando findes y feriados (admin) |
| DELETE | `/api/ho-exceptions/{id}` | borrar un cambio puntual |
| GET | `/healthz` | health check |

Los tipos de licencia se editan en `backend/internal/model/model.go` (`LeaveTypes`).

## Deploy en GCP (Cloud Run + Firestore)

> La app tiene login propio, así que puede publicarse con `--allow-unauthenticated`. Si además querés que solo llegue gente de tu organización, podés sumar IAP (ver más abajo).

```bash
PROJECT_ID=mi-proyecto
REGION=southamerica-east1          # São Paulo, la región más cercana
SERVICE=equipo-licencias

gcloud config set project $PROJECT_ID

# 1) Habilitar las APIs
gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
  artifactregistry.googleapis.com firestore.googleapis.com

# 2) Crear la base Firestore (modo nativo), una sola vez
gcloud firestore databases create --location=$REGION

# 3) Crear una cuenta de servicio para la app, con acceso solo a Firestore
gcloud iam service-accounts create $SERVICE --display-name="Equipo Licencias"
gcloud projects add-iam-policy-binding $PROJECT_ID \
  --member="serviceAccount:$SERVICE@$PROJECT_ID.iam.gserviceaccount.com" \
  --role="roles/datastore.user"

# 4) Guardar la contraseña temporal del primer administrador en Secret Manager (no en el código)
gcloud services enable secretmanager.googleapis.com
printf '%s' 'UNA-CONTRASEÑA-LARGA' | gcloud secrets create equipo-admin-password --data-file=-
gcloud secrets add-iam-policy-binding equipo-admin-password \
  --member="serviceAccount:$SERVICE@$PROJECT_ID.iam.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor"

# 5) Build y deploy desde el código (usa el Dockerfile de la raíz)
gcloud run deploy $SERVICE \
  --source . \
  --region $REGION \
  --service-account "$SERVICE@$PROJECT_ID.iam.gserviceaccount.com" \
  --set-env-vars "STORE=firestore,GOOGLE_CLOUD_PROJECT=$PROJECT_ID" \
  --set-secrets "ADMIN_PASSWORD=equipo-admin-password:latest" \
  --allow-unauthenticated \
  --min-instances 0 --max-instances 2 --memory 256Mi
```

Con este tamaño de equipo, Cloud Run y Firestore suelen entrar en la capa gratuita, o costar muy poco.

### Restringir el acceso a la red o a la organización (opcional)

El login de la app alcanza para uso normal. Si la política de seguridad pide además que la app no sea accesible desde Internet:


- **Opción A, IAP (recomendada).** Identity-Aware Proxy pide login con cuenta Google o Workspace y permite solo a los usuarios o grupos que elijas. Se activa en el servicio de Cloud Run (`gcloud run services update $SERVICE --region $REGION --iap`) y después se da el rol `roles/iap.httpsResourceAccessor` a cada persona o al grupo del equipo. Si el banco tiene su propio proveedor de identidad o reglas de red, consultalo con el área de seguridad o infraestructura.
- **Opción B, IAM simple.** Se da `roles/run.invoker` a cada persona. Sirve para pruebas, pero el navegador necesita un token, así que para uso diario conviene IAP.

### Actualizar

Volvé a correr el mismo `gcloud run deploy ... --source .`.

### Respaldo de datos

```bash
gsutil mb -l $REGION gs://$PROJECT_ID-backups
gcloud firestore export gs://$PROJECT_ID-backups/$(date +%F)
```

## App Android

La app está en `android/`. Es una app nativa liviana que abre la web desplegada en Cloud Run dentro de un WebView. La sesión (*Recordarme*) se guarda en el teléfono, el botón Atrás vuelve a la sección anterior, los enlaces a otros sitios se abren en el navegador y, sin conexión, muestra un aviso con *Reintentar*. Como muestra la web en vivo, cada deploy de la web llega solo a la app.

- **Descargar:** cada push a `main` que toque `android/` compila el APK en GitHub Actions y lo publica como release. Enlace fijo a la última versión: https://github.com/facundogirardi/equipo-licencias/releases/latest/download/equipo-licencias.apk. En el teléfono hay que permitir instalar apps de esa fuente.
- **Firma:** sin los secretos `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD` y `ANDROID_KEY_ALIAS`, el APK se firma con una clave de debug. Funciona, pero para actualizar hay que desinstalar la versión anterior.
- **URL:** se define en `android/app/build.gradle.kts` (`APP_URL`).

## CI/CD y workflows (GitHub Actions)

El repositorio tiene tres workflows en `.github/workflows/`:

| Workflow | Archivo | Cuándo corre | Qué hace |
|---|---|---|---|
| **CI** | `.github/workflows/ci.yml` | `push` a `main`/`master` y `pull_request` | Valida backend (Go) y frontend (Node 24) |
| **Android APK** | `.github/workflows/android.yml` | `push` a `main` y `pull_request` en `android/**` o `android.yml`, o manual (`workflow_dispatch`) | Compila el APK release, sube artefacto y publica GitHub Release en `main` |
| **Deploy GCP** | `.github/workflows/deploy.yml` | `push` a `main` en `backend/**`, `frontend/**` o `Dockerfile`, o manual (`workflow_dispatch`) | Autentica con Workload Identity Federation y despliega en Cloud Run |

### 1. CI (`ci.yml`)

- **Backend** (`backend/`): `gofmt -l .`, `go vet ./...`, `go test -race ./...` y `go build ./...` usando la versión de `backend/go.mod`.
- **Frontend** (`frontend/`): Node 24, `npm ci --no-audit --no-fund`, `npm test` y `npm run build`.

### 2. Compilación de la APK (`android.yml`)

- **Entorno:** Ubuntu con Java **Temurin 21** y **Gradle 9.9.3**.
- **Versionado automático:** `VERSION_CODE=${{ github.run_number }}` y `VERSION_NAME=1.0.${{ github.run_number }}`.
- **Firma:**
  - Si existen los secretos `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD` y `ANDROID_KEY_ALIAS`, decodifica el `.p12` en `$RUNNER_TEMP/release.p12` y firma con la **clave de release** (permite actualizar la app encima sin desinstalar).
  - Si no están configurados, firma con clave de **debug** (para actualizar hay que desinstalar la versión anterior).
- **Compilación y empaquetado:** ejecuta `gradle -p android :app:assembleRelease --no-daemon --stacktrace`, copia el APK generado a `equipo-licencias.apk` y lo sube como artefacto (`equipo-licencias-<VERSION_NAME>`).
- **Publicación:** solo en `push` a `main` (o `workflow_dispatch` sobre `main`), crea el release `android-v<VERSION_NAME>` marcado como `--latest`, disponible en `https://github.com/facundogirardi/equipo-licencias/releases/latest/download/equipo-licencias.apk`.

Para compilar localmente (con JDK 21 y Android SDK):

```powershell
gradle -p android :app:assembleRelease --no-daemon --stacktrace
```

### 3. Deploy en GCP (`deploy.yml`)

El despliegue automático es **opcional** y se activa únicamente si está configurada la variable `GCP_WIF_PROVIDER` en GitHub (**Settings → Secrets and variables → Actions → Variables**):

| Variable de repositorio | Requerida | Descripción |
|---|---|---|
| `GCP_WIF_PROVIDER` | Sí | Provider de Workload Identity Federation (si está vacío, el job se omite) |
| `GCP_DEPLOY_SA` | Sí | Service Account de despliegue en GCP |
| `GCP_PROJECT_ID` | No | ID del proyecto GCP (default: `equipo-licencias-713140`) |

Cuando se dispara, el workflow:
1. Hace checkout del repo y autentica en GCP con `google-github-actions/auth@v2` (OIDC, sin claves JSON).
2. Instala `gcloud` con `google-github-actions/setup-gcloud@v2`.
3. Ejecuta `gcloud run deploy equipo-licencias` desde el `Dockerfile` (`--source=.`) en `southamerica-east1`, usando la service account `equipo-licencias@$PROJECT_ID.iam.gserviceaccount.com`, `STORE=firestore`, `GOOGLE_CLOUD_PROJECT=$PROJECT_ID`, el secreto `ADMIN_PASSWORD=equipo-admin-password:latest`, `--allow-unauthenticated`, `--min-instances=0`, `--max-instances=2` y `--memory=256Mi`.

## Flujo de trabajo con Git

- `main` es la rama estable: siempre compila y pasa los tests.
- Cada cambio se hace en una rama corta que sale de `main`, con un prefijo según el tipo: `feat/`, `fix/`, `docs/` o `chore/`.
- Los commits son chicos y describen qué cambia y por qué (por ejemplo, `fix: redondeo de importes negativos`).
- Se abre un Pull Request contra `main`. GitHub Actions corre `gofmt`, `go vet`, los tests del backend con `-race`, los tests del frontend y el build del frontend. Se mergea solo con el CI en verde.

```bash
git switch main && git pull
git switch -c feat/mi-cambio
# cambios + tests; antes de subir, lo mismo que corre el CI:
cd backend && gofmt -l . && go vet ./... && go test -race ./... && cd ..
cd frontend && npm ci && npm test && npm run build && cd ..
git add -A && git commit -m "feat: descripción del cambio"
git push -u origin feat/mi-cambio
gh pr create --fill
```

Al mergear a `main`, si están configuradas las variables de Workload Identity Federation, `deploy.yml` despliega automáticamente en Cloud Run; si no, se puede desplegar manualmente con los comandos de la sección **Deploy en GCP (Cloud Run + Firestore)**.
