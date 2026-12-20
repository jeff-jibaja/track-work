# Firma y notarización de macOS

TrackWork puede distribuirse sin firma (`npm run electron:dist`, el usuario abre
con clic derecho → **Open**), pero una release pública debe ir firmada con
**Developer ID Application**, con *hardened runtime* y notarizada por Apple.

## Configuración ya incluida

- `electron-builder.yml`: `hardenedRuntime: true`, `gatekeeperAssess: false`,
  `entitlements` / `entitlementsInherit` y Electron Fuses. No hay `identity`
  fijada: electron-builder elige el certificado por `CSC_LINK`/`CSC_NAME` o el
  llavero de inicio de sesión.
- `build/entitlements.mac.plist` y `build/entitlements.mac.inherit.plist`:
  JIT y memoria ejecutable (Electron) y validación de librerías desactivada para
  el addon nativo `@journeyapps/sqlcipher`.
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

## Verificar

```bash
codesign --verify --deep --strict --verbose=2 release/mac*/TrackWork.app
spctl --assess --type execute --verbose=4 release/mac*/TrackWork.app
xcrun stapler validate release/TrackWork-*.dmg
```

`spctl` debe responder `accepted` con `source=Notarized Developer ID` y el DMG
debe llevar el ticket `stapled`. El CI puede construir una release firmada
inyectando esos secretos y ejecutando `npm run electron:dist:mac`; nunca
versionar el `.p12` ni las claves.
