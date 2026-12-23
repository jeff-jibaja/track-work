# Firma y notarización de macOS

TrackWork se distribuye de dos formas distintas en macOS:

- **Build local de pruebas** (`npm run electron:dist`): firmado **ad-hoc**
  (sin certificado), solo para abrir y probar en este Mac.
- **Release pública** (`npm run electron:dist:mac`): firmada con
  **Developer ID Application**, con *hardened runtime* y notarizada por Apple.

## Por qué el build local necesita firma ad-hoc

En Apple Silicon (arm64) el kernel exige que **todo** binario ejecutable
lleve al menos una firma ad-hoc para poder arrancar — no es una advertencia
de Gatekeeper que se salte con clic derecho → **Abrir**: sin firma, el
sistema mata el proceso con `SIGKILL` (código de salida 137) antes de que
llegue a ejecutar una sola línea. `CSC_IDENTITY_AUTO_DISCOVERY=false` (lo que
usaba antes `electron:dist`) le dice a electron-builder que **no firme en
absoluto**, de ahí que el bundle resultante nunca arrancara en este equipo
— no es una regresión reciente, ningún instalador local había arrancado.

electron-builder soporta `identity: "-"` como forma explícita de pedir firma
ad-hoc (ver `mac.identity` en
`node_modules/app-builder-lib/out/options/macOptions.d.ts`). `electron:dist`
usa ahora `electron-builder.unsigned.yml`, que **extiende**
`electron-builder.yml` y solo añade `mac.identity: "-"`; el resto de la
configuración (hardened runtime, entitlements, iconos, target dmg/zip) se
hereda tal cual. `electron:dist:mac` sigue leyendo `electron-builder.yml`
directamente y no ve ese archivo, así que el camino de firma real con
`CSC_LINK`/`CSC_NAME` no cambia.

`hardenedRuntime: true` combinado con firma ad-hoc exige la entitlement
`com.apple.security.cs.disable-library-validation` para que el binario de
Electron, pre-firmado con otro Team ID, no sea rechazado al lanzarse — ya
estaba presente en `build/entitlements.mac.plist`/`.inherit.plist` para el
addon nativo `@journeyapps/sqlcipher`, así que no hizo falta tocarlos.

**Diferencia con la release firmada:** el build ad-hoc solo sirve para abrir
en *este* Mac (la identidad `-` no tiene Team ID ni cadena de confianza, así
que Gatekeeper no la acepta en otro equipo sin clic derecho → Abrir, y nunca
se notariza). La release firmada con Developer ID + notarización es la única
pensada para repartir a otros usuarios sin advertencias de Gatekeeper.

## Configuración ya incluida

- `electron-builder.yml`: `hardenedRuntime: true`, `gatekeeperAssess: false`,
  `entitlements` / `entitlementsInherit` y Electron Fuses. No hay `identity`
  fijada: electron-builder elige el certificado por `CSC_LINK`/`CSC_NAME` o el
  llavero de inicio de sesión.
- `electron-builder.unsigned.yml`: usado solo por `npm run electron:dist`
  (build local). Extiende `electron-builder.yml` y fija `mac.identity: "-"`
  para firmar ad-hoc.
- `build/entitlements.mac.plist` y `build/entitlements.mac.inherit.plist`:
  JIT y memoria ejecutable (Electron) y validación de librerías desactivada para
  el addon nativo `@journeyapps/sqlcipher` (también necesaria para la firma
  ad-hoc del build local, ver arriba).
- La notarización se activa automáticamente cuando existen las variables de
  entorno de Apple (electron-builder usa `@electron/notarize` + `notarytool`).

## Requisitos

1. Certificado **Developer ID Application** instalado en el llavero (o
   exportado como `.p12`).
2. Apple ID del equipo o una **App Store Connect API key**.

## Ejecutar

Opción recomendada (API key):

```bash
export CSC_LINK=/ruta/DeveloperIDApplication.p12
export CSC_KEY_PASSWORD='contraseña-del-p12'
export APPLE_API_KEY=/ruta/AuthKey_XXXXXXXXXX.p8
export APPLE_API_KEY_ID=XXXXXXXXXX
export APPLE_API_ISSUER=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
npm run electron:dist:mac
```

Alternativa con Apple ID:

```bash
export CSC_LINK=/ruta/DeveloperIDApplication.p12
export CSC_KEY_PASSWORD='contraseña-del-p12'
export APPLE_ID='tu-apple-id@example.com'
export APPLE_APP_SPECIFIC_PASSWORD='xxxx-xxxx-xxxx-xxxx'
export APPLE_TEAM_ID=XXXXXXXXXX
npm run electron:dist:mac
```

Si el certificado ya está en el llavero, basta `CSC_NAME="Developer ID Application: …"`.

## Verificar (release firmada y notarizada)

```bash
codesign --verify --deep --strict --verbose=2 release/mac*/TrackWork.app
spctl --assess --type execute --verbose=4 release/mac*/TrackWork.app
xcrun stapler validate release/TrackWork-*.dmg
```

`spctl` debe responder `accepted` con `source=Notarized Developer ID` y el DMG
debe llevar el ticket `stapled`. El CI puede construir una release firmada
inyectando esos secretos y ejecutando `npm run electron:dist:mac`; nunca
versionar el `.p12` ni las claves.

## Verificar (build local ad-hoc)

`spctl` rechazará la firma ad-hoc (`source=no usable signature`, es normal:
no tiene Team ID), así que la prueba que importa de verdad es que la app
arranque. No basta con `codesign -v` ni con mirar la versión empaquetada —
hay que lanzar el binario:

```bash
codesign --verify --verbose=2 release/mac*/TrackWork.app   # sin errores

# Monta el .dmg, copia el .app fuera del repo y lánzalo directamente
hdiutil attach -nobrowse release/TrackWork-*.dmg
cp -R "/Volumes/TrackWork */TrackWork.app" /tmp/trackwork-smoke/
hdiutil detach "/Volumes/TrackWork *"
/tmp/trackwork-smoke/TrackWork.app/Contents/MacOS/TrackWork &
sleep 5 && kill -0 $!   # debe seguir vivo (no 137/SIGKILL)
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:5177/mcp  # responde -> el main process arrancó entero
kill $!
```
