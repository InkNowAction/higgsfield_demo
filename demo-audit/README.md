# demo-audit

Auditoría local de demos HTML de una sola página, para pasarla antes de cada entrega.

## Uso

Desde esta carpeta, con Node 18 o superior y Edge o Chrome instalados:

```powershell
npm install                                    # solo la primera vez
node audit.mjs ..\mi-demo.html out             # auditoría completa
node audit.mjs ..\mi-demo.html out --json      # lo mismo, con el JSON entero por pantalla
node jump.mjs ..\mi-demo.html                  # saltos bruscos de scroll
node shot.mjs ..\mi-demo.html out\tableta.png 768 1024
```

Si el navegador está en otra ruta, pásala como último argumento.

## Qué hace cada script

**`audit.mjs`** abre la página sin interfaz a 375, 390, 768 y 1280 px y guarda el informe completo en `out/report.json`:

- Desborde horizontal, elementos que se salen y texto recortado.
- Objetivos táctiles: menores de 24 px (falla el nivel AA) y de 44 px (recomendado).
- axe-core a 390 y 1280 px.
- Animaciones: cada bloque aparece al llegar a él y el parallax usa `transform`. Con `prefers-reduced-motion` no hay parallax.
- Menú móvil con teclado y foco visible.
- Video de portada: autoreproduce silenciado y el botón lo pausa y lo reanuda.
- Enlaces: que las anclas existan y que los enlaces y medios externos respondan.
- Errores de consola y de red. Las peticiones canceladas al cerrar la pestaña se cuentan aparte, porque no son fallos.
- SEO y seguridad: title, description, robots, encabezados, landmarks, scripts externos, manejadores inline y `key={lang}`.

También guarda capturas en `out/`.

**`jump.mjs`** hace saltos de scroll bruscos a 390, 768 y 1280 px. Marca `FALLO` cuando algo queda oculto estando completo en pantalla. Si solo asoma por el borde inferior lo indica como `asoma en el borde inferior`, que es normal hasta que se sigue bajando.

**`shot.mjs`** saca una captura de página completa después de recorrerla, para revisarla a ojo.

## Qué asume

Las comprobaciones de menú, animaciones y video usan las clases de la plantilla de demos: `.menu-btn`, `[data-reveal]`, `.clip-text`, `[data-parallax]` y `[data-video-toggle]`. Si la página no las tiene, esas comprobaciones se omiten. El resto es genérico.
