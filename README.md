# Calidad y Auditoría de los SI — Práctica de test 2026

Aplicación web estática para practicar el banco de preguntas de la asignatura. Funciona entera en el navegador, sin servidor ni base de datos, lista para publicar en GitHub Pages. Reutiliza la misma base que la app de Tecnologías Emergentes.

## Qué incluye

Cinco modos de estudio sobre un mismo banco: **150 preguntas de test** validadas (9 exámenes 2023-2025) y **14 preguntas de desarrollo** de las diapositivas.

- **Repaso por tema.** Eliges uno o varios de los 12 bloques y respondes con la respuesta breve y la fuente del material tras cada pregunta.
- **Repetición espaciada.** Un motor Leitner de cinco cajas prioriza lo que más fallas, ponderado por la frecuencia histórica en examen.
- **Examen simulado.** Selección proporcional al peso real de cada tema, cronómetro y nota final sobre 10, con revisión al terminar.
- **Alta frecuencia.** Solo las preguntas que han caído tres veces o más (70 de las 150).
- **Preguntas de desarrollo.** Las preguntas abiertas. Te autoevalúas marcando los puntos clave que cubriste y comparas con la respuesta modelo. El resultado alimenta las mismas cajas Leitner.

Registra tu progreso, el acierto por tema, las preguntas que más fallas y el historial de notas, y permite exportar e importar una copia.

## Cómo se practican las preguntas de desarrollo

No hay corrección automática ni IA: la app no puede leer tu redacción en un sitio estático. El sistema es de **autoevaluación honesta por puntos clave**:

1. Lees el enunciado y, si quieres, redactas tu respuesta de memoria en el recuadro.
2. Pulsas "Ver puntos clave y autoevaluarme".
3. Aparece la **lista de puntos clave** (la rúbrica de lo que debería contener una buena respuesta), la **respuesta modelo** y la **fuente**.
4. Marcas qué puntos cubriste. Un contador te dice cuántos de cuántos llevabas.
5. Te calificas: *La sabía* (sube de caja Leitner), *A medias* o *No la sabía* (vuelve a la caja 1, así reaparece pronto).

De las 14 de desarrollo, 4 traen la respuesta modelo tal cual figura en tus diapositivas (Temas 2 y 3) y 10 las redacté yo para que puedas practicar ya; estas últimas salen marcadas con un aviso de "pendiente de validar" para que las contrastes con el material.

## Archivos

```
index.html            Estructura de la interfaz
styles.css            Estilos (tema oscuro)
app.js                Toda la lógica
banco_ca_2026.json    120 test + 14 desarrollo (datos separados de la lógica)
```

Para corregir o añadir una pregunta solo tocas el JSON, nunca el código.

## Formato del banco

Pregunta de test:

```json
{
  "id": "CA-001", "tipo": "test", "tema": "1",
  "temaNombre": "Introducción a los SGSI",
  "enunciado": "…", "opciones": ["…","…","…"], "correcta": 0,
  "justificacion": "…", "fuente": "…",
  "examenes": "2023-A#36, 2024-A#36, …",
  "frecuencia": 6, "origen": "examen", "confirmada": true
}
```

`correcta` es el índice (0-2) de la opción correcta tal cual aparece aquí; la app baraja las opciones en cada presentación, así que el orden no importa.

Pregunta de desarrollo:

```json
{
  "id": "DES-001", "tipo": "desarrollo", "tema": "2",
  "temaNombre": "Planificación de la seguridad",
  "enunciado": "…",
  "puntosClave": ["…","…"],
  "respuestaModelo": "…",
  "fuente": "…", "origen": "diapositivas", "confirmada": false
}
```

`confirmada: false` marca las respuestas que redacté para el repaso y conviene validar con el material.

## Publicar en GitHub Pages

1. Sube los cuatro archivos (`index.html`, `styles.css`, `app.js`, `banco_ca_2026.json`) a la raíz de un repositorio.
2. Settings → Pages → Source: rama `main`, carpeta `/ (root)`, guarda.
3. Abre la URL `https://tu-usuario.github.io/tu-repo/`.

## Probar en local

El navegador bloquea la carga del JSON con doble clic. Arráncalo con un servidor:

```bash
python3 -m http.server 8000
```

Y abre `http://localhost:8000`.

## Dónde se guarda el progreso

En el `localStorage` de ese navegador (clave `ca2026_progreso_v1`, distinta de la de Tecnologías Emergentes para no mezclarlas). No se sincroniza entre equipos; usa exportar/importar en Ajustes para pasarlo de un dispositivo a otro.
