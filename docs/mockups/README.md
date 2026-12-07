# Rediseño de cabecera + descripción + hero

Mockups de las 3 alternativas propuestas para dejar de apilar la descripción y el
progreso del proyecto, de modo que el tablero quede a la vista sin hacer scroll.

| Archivo | Opción | Idea |
| --- | --- | --- |
| `opcion-a.png` | A | Cabecera compacta + descripción recortada a 3 líneas con “Ver descripción completa” y hero convertido en franja horizontal. |
| `opcion-b.png` | B (elegida) | Un único panel de proyecto: descripción a la izquierda (scroll interno) con sus acciones Edit/Notes, y progreso compacto a la derecha; el tablero va justo debajo. |
| `opcion-c.png` | C | Cabecera + franja de progreso slim, y la descripción en un drawer lateral que se abre con el botón “Descripción”. |

## Cómo se generaron

Son renders HTML/CSS con los tokens reales del tema oscuro (`src/styles/themes.css`),
capturados a 1440×900 px con Electron (`capturePage`). El origen está en
`mockup.html`; para regenerar:

```sh
npx electron docs/mockups/capture.cjs   # escribe opcion-a/b/c.png en esta carpeta
```

El script abre `mockup.html?v=a|b|c` y guarda cada variante.

## Comparación rápida

| | Ahorro vertical | Clics extra | Esfuerzo | Cohesión visual |
| --- | --- | --- | --- | --- |
| **A** | ~200 px | 1 (ver descripción) | Bajo | Media |
| **B** | ~250 px | 0 | Medio-alto | Alta |
| **C** | ~340 px | 1 (abrir drawer) | Medio | Media |
