# Equipo · Licencias y Home Office

🌐 **Demo online:** https://equipo-licencias-771709309271.southamerica-east1.run.app

> Es una versión de demostración: cargá solo datos de prueba, no información real del equipo.

Web interna para el equipo:

- **Licencias**: planilla para cargar licencias (vacaciones, enfermedad, estudio, etc.). Calcula los días hábiles sin contar fines de semana ni feriados, avisa si la licencia empieza o termina en un día no hábil, tiene un resumen anual por persona y exporta a CSV (abre bien en Excel).
- **Home Office**: días fijos de HO de cada persona, cambios puntuales por fecha, detalle semanal y alertas cuando alguien tiene HO en un feriado o va menos de 2 días presenciales por semana.
- **Feriados**: feriados nacionales de Argentina, más feriados o días no laborables extra que cargue el equipo (por ejemplo, el Día del Bancario, el 6/11).
- **Equipo**: agregar, editar y quitar personas.
- **Permisos**: cualquiera puede ver el calendario, el equipo y cargar licencias. Editar o borrar licencias, exportar el CSV, modificar el equipo y ver las pestañas **Home Office** y **Feriados** es solo para el administrador: se entra con el botón 🔒 Admin, arriba a la derecha.
- **Calendario**: vista mensual con todo junto.

| Capa | Tecnología |
|---|---|
| Backend | Go (`net/http`, sin frameworks) |
| Frontend | TypeScript + React + Vite |
| Datos en local | archivo JSON (`backend/data/data.json`) |
| Datos en GCP | Firestore (modo nativo) |
| Deploy | Cloud Run, con una sola imagen: Go sirve la API y el front ya compilado |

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
| `ADMIN_PASSWORD` | `admin` (solo en local) | Contraseña del administrador. Obligatoria con `STORE=firestore` |

## API

| Método | Ruta | |
|---|---|---|
| GET/POST | `/api/people` | listar / crear persona `{name, email, homeOfficeDays:[1..5]}` |
| PUT/DELETE | `/api/people/{id}` | editar / borrar (también borra sus licencias) |
| GET | `/api/leave-types` | tipos de licencia válidos |
| GET/POST | `/api/leaves` | listar / crear `{personId, type, from, to, notes}` |
| PUT/DELETE | `/api/leaves/{id}` | editar / borrar |
| GET | `/api/holidays?year=2026` | feriados nacionales y extra del año |
| POST | `/api/holidays/extra` | crear feriado extra `{date, name}` |
| DELETE | `/api/holidays/extra/{id}` | borrar feriado extra |
| GET | `/healthz` | health check |

Los tipos de licencia se editan en `backend/internal/model/model.go` (`LeaveTypes`).

## Deploy en GCP (Cloud Run + Firestore)

> ⚠️ **Importante:** la app no tiene login propio. **No la publiques con acceso público.** Más abajo explico cómo restringir el acceso con IAP o con IAM.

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

# 4) Guardar la contraseña de administrador en Secret Manager (no en el código)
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
  --no-allow-unauthenticated \
  --min-instances 0 --max-instances 2 --memory 256Mi
```

Con este tamaño de equipo, Cloud Run y Firestore suelen entrar en la capa gratuita, o costar muy poco.

### Restringir el acceso al equipo

- **Opción A, IAP (recomendada).** Identity-Aware Proxy pide login con cuenta Google o Workspace y permite solo a los usuarios o grupos que elijas. Se activa en el servicio de Cloud Run (`gcloud run services update $SERVICE --region $REGION --iap`) y después se da el rol `roles/iap.httpsResourceAccessor` a cada persona o al grupo del equipo. Si el banco tiene su propio proveedor de identidad o reglas de red, consultalo con el área de seguridad o infraestructura.
- **Opción B, IAM simple.** Se da `roles/run.invoker` a cada persona. Sirve para pruebas, pero el navegador necesita un token, así que para uso diario conviene IAP.

### Actualizar

Volvé a correr el mismo `gcloud run deploy ... --source .`.

### Respaldo de datos

```bash
gsutil mb -l $REGION gs://$PROJECT_ID-backups
gcloud firestore export gs://$PROJECT_ID-backups/$(date +%F)
```

## Flujo de trabajo con Git

- `main` es la rama estable: siempre compila y pasa los tests.
- Cada cambio se hace en una rama corta que sale de `main`, con un prefijo según el tipo: `feat/`, `fix/`, `docs/` o `chore/`.
- Los commits son chicos y describen qué cambia y por qué (por ejemplo, `fix: redondeo de importes negativos`).
- Se abre un Pull Request contra `main`. GitHub Actions corre `gofmt`, `go vet`, los tests del backend con `-race` y el build del frontend. Se mergea solo con el CI en verde.

```bash
git switch main && git pull
git switch -c feat/mi-cambio
# cambios + tests; antes de subir, lo mismo que corre el CI:
cd backend && gofmt -l . && go vet ./... && go test -race ./... && cd ..
cd frontend && npm ci && npm run build && cd ..
git add -A && git commit -m "feat: descripción del cambio"
git push -u origin feat/mi-cambio
gh pr create --fill
```

El despliegue es manual, con los comandos de la sección **Deploy en GCP**.
