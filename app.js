/* ===========================================================
   Tecnologías Emergentes — Práctica de test 2026
   Lógica de la aplicación (vanilla JS, sin dependencias).
   =========================================================== */

"use strict";

const LS_KEY = "ca2026_progreso_v1";
const NUM_CAJAS = 5;            // cajas de Leitner
const APROBADO = 5.0;           // nota de corte sobre 10

const estado = {
  banco: null,        // { meta, preguntas }
  progreso: null,     // { version, progreso:{id:{...}}, examenes:[...] }
  sesion: null,       // sesión de quiz o examen en curso
};

/* ----------------------- Utilidades ----------------------- */

function $(sel) { return document.querySelector(sel); }
function $all(sel) { return Array.from(document.querySelectorAll(sel)); }

function barajar(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Elige un elemento de 'items' según pesos paralelos en 'pesos'
function elegirPonderado(items, pesos) {
  const total = pesos.reduce((s, p) => s + p, 0);
  let r = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= pesos[i];
    if (r <= 0) return i;
  }
  return items.length - 1;
}

function formateaSegundos(s) {
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  requestAnimationFrame(() => t.classList.add("ver"));
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    t.classList.remove("ver");
    setTimeout(() => { t.hidden = true; }, 250);
  }, 2600);
}

/* ----------------------- Persistencia ----------------------- */

function progresoVacio() {
  return { version: 1, progreso: {}, examenes: [] };
}

function cargarProgreso() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return progresoVacio();
    const obj = JSON.parse(raw);
    if (!obj.progreso) return progresoVacio();
    if (!obj.examenes) obj.examenes = [];
    return obj;
  } catch (e) {
    return progresoVacio();
  }
}

function guardarProgreso() {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(estado.progreso));
  } catch (e) {
    toast("No se pudo guardar el progreso en este navegador");
  }
}

function progresoDe(id) {
  if (!estado.progreso.progreso[id]) {
    estado.progreso.progreso[id] = { caja: 1, intentos: 0, aciertos: 0, fallos: 0, ultimaVez: 0 };
  }
  return estado.progreso.progreso[id];
}

// Motor Leitner. Acierto sube de caja, fallo devuelve a la primera.
function registrarRespuesta(id, acierto) {
  const p = progresoDe(id);
  p.intentos++;
  p.ultimaVez = Date.now();
  if (acierto) {
    p.aciertos++;
    p.caja = Math.min(NUM_CAJAS, p.caja + 1);
  } else {
    p.fallos++;
    p.caja = 1;
  }
  guardarProgreso();
}

/* ----------------------- Ponderación de selección -----------------------
   Combina la caja Leitner (cuánto fallas) con la frecuencia histórica
   (cuánto cae en examen). Las no confirmadas pesan algo menos.            */

const PESO_CAJA = { 1: 8, 2: 5, 3: 3, 4: 2, 5: 1 };

function pesoPregunta(q) {
  const p = progresoDe(q.id);
  const caja = PESO_CAJA[p.caja] || 1;
  // frecuencia 1..5 en examen, las de Kahoot reciben una base intermedia
  const freqBase = q.origen === "kahoot" ? 2 : (q.frecuencia || 1);
  const factorFreq = 1 + freqBase * 0.25;       // 1.25 .. 2.25
  const factorConf = q.confirmada ? 1 : 0.85;   // las dudosas salen algo menos
  return caja * factorFreq * factorConf;
}

/* ----------------------- Selección por modo ----------------------- */

function preguntasPorTemas(temas) {
  return estado.banco.preguntas.filter((q) => temas.includes(q.tema));
}

// test + desarrollo, para estadísticas y progreso
function bancoTodas() {
  return estado.banco.preguntas.concat(estado.banco.desarrollo || []);
}

// Examen con reparto proporcional al peso real de cada tema (mayor resto)
function seleccionExamen(n) {
  const temas = estado.banco.meta.temas;
  const totalBanco = estado.banco.meta.totalPreguntas;
  const cupos = temas.map((t) => ({ id: t.id, exacto: (t.total / totalBanco) * n }));
  cupos.forEach((c) => { c.base = Math.floor(c.exacto); c.resto = c.exacto - c.base; });
  let asignadas = cupos.reduce((s, c) => s + c.base, 0);
  cupos.sort((a, b) => b.resto - a.resto);
  let i = 0;
  while (asignadas < n) { cupos[i % cupos.length].base++; asignadas++; i++; }

  let seleccion = [];
  cupos.forEach((c) => {
    const delTema = estado.banco.preguntas.filter((q) => q.tema === c.id);
    seleccion = seleccion.concat(barajar(delTema).slice(0, c.base));
  });
  return barajar(seleccion).slice(0, n);
}

// Sesión espaciada: muestreo sin repetición ponderado por pesoPregunta
function seleccionEspaciada(n) {
  const pool = estado.banco.preguntas.slice();
  const elegidas = [];
  while (elegidas.length < n && pool.length) {
    const pesos = pool.map(pesoPregunta);
    const idx = elegirPonderado(pool, pesos);
    elegidas.push(pool[idx]);
    pool.splice(idx, 1);
  }
  return elegidas;
}

function seleccionAltaFrecuencia() {
  const alta = estado.banco.preguntas.filter((q) => (q.frecuencia || 0) >= 3);
  return barajar(alta);
}

/* ----------------------- Render de una pregunta -----------------------
   Baraja las opciones SIEMPRE, porque el orden cambia entre modelos.     */

function prepararPregunta(q) {
  const n = q.opciones.length;                       // 3 en este banco, admite 2-4
  const indices = barajar(Array.from({ length: n }, (_, i) => i));
  const opciones = indices.map((i) => q.opciones[i]);
  const correctaBarajada = indices.indexOf(q.correcta);
  return { q, opciones, correctaBarajada, indices };
}

function etiquetasPregunta(q) {
  const tags = [`<span class="q-etq tema">${q.temaNombre}</span>`];
  if (q.tipo === "desarrollo") {
    tags.push(`<span class="q-etq desarrollo">Desarrollo</span>`);
  } else if (q.origen === "kahoot") {
    tags.push(`<span class="q-etq freq">Repaso Kahoot</span>`);
  } else if (q.frecuencia) {
    tags.push(`<span class="q-etq freq">${q.frecuencia}× en examen</span>`);
  }
  if (!q.confirmada) tags.push(`<span class="q-etq aviso">⚠ sin confirmar</span>`);
  return `<div class="q-cabecera">${tags.join("")}</div>`;
}

/* ===========================================================
   QUIZ con feedback (repaso, espaciada, alta frecuencia)
   =========================================================== */

const ETIQUETA_MODO = {
  repaso: "Repaso por tema",
  espaciada: "Repetición espaciada",
  frecuencia: "Alta frecuencia",
};

function iniciarQuiz(modo, preguntas) {
  if (!preguntas.length) { toast("No hay preguntas para este modo"); return; }
  estado.sesion = { tipo: "quiz", modo, preguntas, idx: 0, aciertos: 0, respondida: false };
  $("#quiz-modo-etq").textContent = ETIQUETA_MODO[modo];
  mostrarVista("quiz");
  pintarQuiz();
}

function pintarQuiz() {
  const s = estado.sesion;
  const total = s.preguntas.length;
  const prep = prepararPregunta(s.preguntas[s.idx]);
  s.prep = prep;
  s.respondida = false;

  $("#quiz-progreso-txt").textContent = `${s.idx + 1} / ${total}`;
  $("#quiz-barra").style.width = `${(s.idx / total) * 100}%`;

  const letras = ["A", "B", "C", "D"];
  const opcionesHtml = prep.opciones.map((op, i) =>
    `<button class="opcion" data-i="${i}">
       <span class="letra">${letras[i]}</span><span>${op}</span>
     </button>`).join("");

  $("#quiz-tarjeta").innerHTML =
    etiquetasPregunta(prep.q) +
    `<div class="q-enunciado">${prep.q.enunciado}</div>
     <div class="opciones">${opcionesHtml}</div>
     <div id="quiz-feedback"></div>`;

  $all("#quiz-tarjeta .opcion").forEach((btn) => {
    btn.addEventListener("click", () => responderQuiz(parseInt(btn.dataset.i, 10)));
  });
}

function responderQuiz(eleccion) {
  const s = estado.sesion;
  if (s.respondida) return;
  s.respondida = true;
  const prep = s.prep;
  const acierto = eleccion === prep.correctaBarajada;
  if (acierto) s.aciertos++;
  registrarRespuesta(prep.q.id, acierto);

  $all("#quiz-tarjeta .opcion").forEach((btn, i) => {
    btn.classList.add("bloqueada");
    if (i === prep.correctaBarajada) btn.classList.add("correcta");
    else if (i === eleccion) btn.classList.add("fallada");
  });

  const ultima = s.idx === s.preguntas.length - 1;
  const avisoHtml = !prep.q.confirmada
    ? `<div class="feedback-aviso">Respuesta no contrastada al 100 % en el material. Conviene verificarla con los apuntes.</div>`
    : "";

  $("#quiz-feedback").innerHTML =
    `<div class="feedback">
       <div class="feedback-estado ${acierto ? "ok" : "ko"}">
         ${acierto ? "✓ Correcto" : "✗ Incorrecto"}
       </div>
       <div class="feedback-just">${prep.q.justificacion}</div>
       ${avisoHtml}
       <div class="feedback-fuente">Fuente · ${prep.q.fuente}</div>
       <div class="feedback-acciones">
         <button class="btn-primario" id="quiz-siguiente">${ultima ? "Ver resumen" : "Siguiente pregunta"}</button>
       </div>
     </div>`;

  $("#quiz-siguiente").addEventListener("click", () => {
    if (ultima) { finQuiz(); }
    else { s.idx++; pintarQuiz(); }
  });
}

function finQuiz() {
  const s = estado.sesion;
  const total = s.preguntas.length;
  const pct = Math.round((s.aciertos / total) * 100);
  $("#quiz-barra").style.width = "100%";
  $("#quiz-tarjeta").innerHTML =
    `<div style="text-align:center; padding: 18px 0;">
       <div class="nota-grande ${pct >= 50 ? "nota-aprob" : "nota-susp"}">${pct}<small>%</small></div>
       <div class="resultado-sub">${s.aciertos} de ${total} correctas</div>
       <div class="resultado-detalle">${ETIQUETA_MODO[s.modo]} · sesión completada</div>
       <div class="resultado-acciones">
         <button class="btn-primario" data-goto="inicio">Volver al inicio</button>
         <button class="btn-sec" id="quiz-repetir">Otra sesión</button>
       </div>
     </div>`;
  $("#quiz-tarjeta [data-goto]").addEventListener("click", () => mostrarVista("inicio"));
  const rep = $("#quiz-repetir");
  if (rep) rep.addEventListener("click", () => repetirModo(s.modo));
  refrescarResumen();
}

function repetirModo(modo) {
  if (modo === "espaciada") iniciarQuiz("espaciada", seleccionEspaciada(20));
  else if (modo === "frecuencia") iniciarQuiz("frecuencia", seleccionAltaFrecuencia());
  else mostrarVista("temas");
}

/* ===========================================================
   PREGUNTAS DE DESARROLLO (autoevaluación por puntos clave)
   Sin servidor ni IA: el alumno se autoevalúa marcando qué
   puntos clave cubrió y compara con la respuesta modelo. El
   resultado alimenta las mismas cajas Leitner que el test.
   =========================================================== */

function iniciarDesarrollo() {
  const pool = (estado.banco.desarrollo || []).slice();
  if (!pool.length) { toast("No hay preguntas de desarrollo"); return; }
  // lo que peor llevas (caja más baja) sale antes
  const orden = barajar(pool).sort((a, b) => progresoDe(a.id).caja - progresoDe(b.id).caja);
  estado.sesion = { tipo: "desarrollo", preguntas: orden, idx: 0, revelada: false };
  mostrarVista("desarrollo");
  pintarDesarrollo();
}

function pintarDesarrollo() {
  const s = estado.sesion;
  const q = s.preguntas[s.idx];
  const total = s.preguntas.length;
  s.revelada = false;
  $("#des-progreso-txt").textContent = `${s.idx + 1} / ${total}`;
  $("#des-barra").style.width = `${(s.idx / total) * 100}%`;

  $("#des-tarjeta").innerHTML =
    etiquetasPregunta(q) +
    `<div class="q-enunciado">${q.enunciado}</div>
     <p class="des-ayuda">Redacta tu respuesta de memoria (opcional). Cuando termines, revela los puntos clave y márcate.</p>
     <textarea class="des-textarea" id="des-respuesta" placeholder="Tu respuesta…"></textarea>
     <div class="feedback-acciones" style="margin-top:14px;">
       <button class="btn-primario" id="des-revelar">Ver puntos clave y autoevaluarme</button>
     </div>
     <div id="des-solucion"></div>`;
  $("#des-revelar").addEventListener("click", revelarDesarrollo);
}

function revelarDesarrollo() {
  const s = estado.sesion;
  if (s.revelada) return;
  s.revelada = true;
  const q = s.preguntas[s.idx];
  const ultima = s.idx === s.preguntas.length - 1;
  const total = q.puntosClave.length;

  const avisoConf = !q.confirmada
    ? `<div class="feedback-aviso">Respuesta modelo redactada para el repaso, pendiente de validar con el material UNIR. Contrástala con tus apuntes.</div>`
    : "";

  const puntos = q.puntosClave.map((p, i) =>
    `<label class="des-punto" data-i="${i}">
       <input type="checkbox" />
       <span><span class="des-marcador">${i + 1}.</span> ${p}</span>
     </label>`).join("");

  $("#des-solucion").innerHTML =
    `<div class="des-solucion">
       <div class="des-bloque-tit">Puntos clave — marca los que cubriste</div>
       <div class="des-puntos" id="des-puntos">${puntos}</div>
       <div class="des-modelo"><b>Respuesta modelo.</b> ${q.respuestaModelo}</div>
       ${avisoConf}
       <div class="feedback-fuente">Fuente · ${q.fuente}</div>
       <div class="des-autoeval">
         <div class="des-cobertura" id="des-cobertura">Has marcado 0 de ${total} puntos clave</div>
         <div class="des-rating">
           <button class="des-rate-btn r-bien" data-r="bien">La sabía<small>sube de caja</small></button>
           <button class="des-rate-btn r-medio" data-r="medio">A medias<small>vuelve a repaso</small></button>
           <button class="des-rate-btn r-mal" data-r="mal">No la sabía<small>vuelve a repaso</small></button>
         </div>
       </div>
     </div>`;

  const cob = $("#des-cobertura");
  $all("#des-puntos .des-punto").forEach((lab) => {
    lab.querySelector("input").addEventListener("change", (e) => {
      lab.classList.toggle("cubierto", e.target.checked);
      const m = $all("#des-puntos input:checked").length;
      cob.textContent = `Has marcado ${m} de ${total} puntos clave`;
    });
  });

  $all("#des-solucion .des-rate-btn").forEach((b) => {
    b.addEventListener("click", () => {
      const acierto = b.dataset.r === "bien";   // solo "la sabía" sube de caja
      registrarRespuesta(q.id, acierto);
      if (ultima) finDesarrollo();
      else { s.idx++; pintarDesarrollo(); }
    });
  });
}

function finDesarrollo() {
  const s = estado.sesion;
  $("#des-barra").style.width = "100%";
  const dominadas = s.preguntas.filter((q) => progresoDe(q.id).caja >= 4).length;
  $("#des-tarjeta").innerHTML =
    `<div style="text-align:center; padding:18px 0;">
       <div class="nota-grande nota-aprob">${s.preguntas.length}<small> hechas</small></div>
       <div class="resultado-sub">Sesión de desarrollo completada</div>
       <div class="resultado-detalle">${dominadas} en caja 4-5 · el resto volverá en próximas rondas</div>
       <div class="resultado-acciones">
         <button class="btn-primario" data-goto="inicio">Volver al inicio</button>
         <button class="btn-sec" id="des-repetir">Otra ronda</button>
       </div>
     </div>`;
  $("#des-tarjeta [data-goto]").addEventListener("click", () => mostrarVista("inicio"));
  $("#des-repetir").addEventListener("click", iniciarDesarrollo);
  refrescarResumen();
}

/* ===========================================================
   EXAMEN simulado (sin feedback hasta el final)
   =========================================================== */

function iniciarExamen(n, minutos) {
  const preguntas = seleccionExamen(n).map(prepararPregunta);
  estado.sesion = {
    tipo: "examen", preguntas, idx: 0,
    respuestas: new Array(preguntas.length).fill(null),
    minutos, inicio: Date.now(),
  };
  mostrarVista("examen");
  arrancarReloj();
  pintarExamen();
}

function arrancarReloj() {
  const s = estado.sesion;
  const limite = s.minutos * 60;
  function tick() {
    const transcurrido = Math.floor((Date.now() - s.inicio) / 1000);
    if (limite > 0) {
      const restante = Math.max(0, limite - transcurrido);
      $("#examen-reloj").textContent = formateaSegundos(restante);
      if (restante <= 0) { finalizarExamen(); return; }
    } else {
      $("#examen-reloj").textContent = formateaSegundos(transcurrido);
    }
    s.reloj = requestAnimationFrame(() => setTimeout(tick, 250));
  }
  tick();
}

function pararReloj() {
  const s = estado.sesion;
  if (s && s.reloj) cancelAnimationFrame(s.reloj);
}

function pintarExamen() {
  const s = estado.sesion;
  const total = s.preguntas.length;
  const prep = s.preguntas[s.idx];
  const elegida = s.respuestas[s.idx];

  $("#examen-progreso-txt").textContent = `${s.idx + 1} / ${total}`;
  $("#examen-barra").style.width = `${((s.idx + 1) / total) * 100}%`;

  const letras = ["A", "B", "C", "D"];
  const opcionesHtml = prep.opciones.map((op, i) =>
    `<button class="opcion ${elegida === i ? "seleccion-examen" : ""}" data-i="${i}">
       <span class="letra">${letras[i]}</span><span>${op}</span>
     </button>`).join("");

  $("#examen-tarjeta").innerHTML =
    etiquetasPregunta(prep.q) +
    `<div class="q-enunciado">${prep.q.enunciado}</div>
     <div class="opciones">${opcionesHtml}</div>`;

  $all("#examen-tarjeta .opcion").forEach((btn) => {
    btn.addEventListener("click", () => {
      s.respuestas[s.idx] = parseInt(btn.dataset.i, 10);
      pintarExamen();
    });
  });

  $("#examen-anterior").disabled = s.idx === 0;
  const ultima = s.idx === total - 1;
  $("#examen-siguiente").hidden = ultima;
  $("#examen-finalizar").hidden = !ultima;
}

function finalizarExamen() {
  const s = estado.sesion;
  if (s.finalizado) return;
  s.finalizado = true;
  pararReloj();

  let aciertos = 0;
  s.preguntas.forEach((prep, i) => {
    const acierto = s.respuestas[i] === prep.correctaBarajada;
    if (acierto) aciertos++;
    registrarRespuesta(prep.q.id, acierto);   // el examen también alimenta Leitner
  });
  const total = s.preguntas.length;
  const nota = Math.round((aciertos / total) * 100) / 10;   // sobre 10, un decimal
  const segundos = Math.floor((Date.now() - s.inicio) / 1000);

  estado.progreso.examenes.unshift({
    fecha: Date.now(), total, aciertos, nota, segundos,
  });
  estado.progreso.examenes = estado.progreso.examenes.slice(0, 30);
  guardarProgreso();

  estado.ultimoExamen = s;
  pintarResultado(nota, aciertos, total, segundos);
  mostrarVista("resultado");
  refrescarResumen();
}

function pintarResultado(nota, aciertos, total, segundos) {
  const aprob = nota >= APROBADO;
  $("#resultado-cab").innerHTML =
    `<div class="nota-grande ${aprob ? "nota-aprob" : "nota-susp"}">${nota.toFixed(1)}<small>/10</small></div>
     <div class="resultado-sub">${aprob ? "Aprobado" : "A seguir trabajando"}</div>
     <div class="resultado-detalle">${aciertos} de ${total} correctas · ${formateaSegundos(segundos)}</div>`;
  $("#resultado-revision").hidden = true;
  $("#resultado-revision").innerHTML = "";
  $("#resultado-revisar").textContent = "Revisar respuestas";
}

function pintarRevision() {
  const s = estado.ultimoExamen;
  const letras = ["A", "B", "C", "D"];
  const html = s.preguntas.map((prep, i) => {
    const tuya = s.respuestas[i];
    const acierto = tuya === prep.correctaBarajada;
    const tuyaTxt = tuya === null ? "Sin responder"
      : `${letras[tuya]}. ${prep.opciones[tuya]}`;
    const buenaTxt = `${letras[prep.correctaBarajada]}. ${prep.opciones[prep.correctaBarajada]}`;
    return `<div class="rev-item ${acierto ? "ok" : "ko"}">
        <div class="rev-q">${i + 1}. ${prep.q.enunciado}</div>
        ${acierto
          ? `<div class="rev-linea rev-buena"><span class="et">Correcta</span>${buenaTxt}</div>`
          : `<div class="rev-linea rev-tuya ko"><span class="et">Tu respuesta</span>${tuyaTxt}</div>
             <div class="rev-linea rev-buena"><span class="et">Correcta</span>${buenaTxt}</div>`}
        <div class="rev-linea" style="color:var(--txt-2); margin-top:6px;">${prep.q.justificacion}</div>
      </div>`;
  }).join("");
  $("#resultado-revision").innerHTML = html;
}

/* ===========================================================
   ESTADÍSTICAS
   =========================================================== */

function calcularStats() {
  const prog = estado.progreso.progreso;
  const ids = Object.keys(prog);
  let intentos = 0, aciertos = 0, dominadas = 0;
  ids.forEach((id) => {
    const p = prog[id];
    intentos += p.intentos; aciertos += p.aciertos;
    if (p.caja >= 4) dominadas++;
  });

  // por tema
  const porTema = {};
  estado.banco.meta.temas.forEach((t) => { porTema[t.id] = { nombre: t.nombre, intentos: 0, aciertos: 0, total: t.total }; });
  bancoTodas().forEach((q) => {
    const p = prog[q.id];
    if (p && p.intentos && porTema[q.tema]) { porTema[q.tema].intentos += p.intentos; porTema[q.tema].aciertos += p.aciertos; }
  });

  // más falladas
  const falladas = bancoTodas()
    .map((q) => ({ q, p: prog[q.id] }))
    .filter((x) => x.p && x.p.fallos > 0)
    .sort((a, b) => b.p.fallos - a.p.fallos || (b.p.fallos / b.p.intentos) - (a.p.fallos / a.p.intentos))
    .slice(0, 6);

  return {
    intentos, aciertos, dominadas, vistas: ids.filter((id) => prog[id].intentos > 0).length,
    pct: intentos ? Math.round((aciertos / intentos) * 100) : 0,
    porTema, falladas,
  };
}

function pintarStats() {
  const tieneDatos = Object.values(estado.progreso.progreso).some((p) => p.intentos > 0)
    || estado.progreso.examenes.length > 0;
  $("#stats-vacio").hidden = tieneDatos;
  $("#stats-contenido").hidden = !tieneDatos;
  if (!tieneDatos) return;

  const s = calcularStats();
  $("#stats-tarjetas").innerHTML = `
    <div class="stat-card acento"><div class="stat-valor">${s.pct}%</div><div class="stat-etq">Acierto global</div></div>
    <div class="stat-card"><div class="stat-valor">${s.vistas}<small style="font-size:.5em;color:var(--txt-3)"> / ${estado.banco.meta.totalPreguntas}</small></div><div class="stat-etq">Preguntas practicadas</div></div>
    <div class="stat-card violeta"><div class="stat-valor">${s.dominadas}</div><div class="stat-etq">Dominadas (caja 4-5)</div></div>
    <div class="stat-card"><div class="stat-valor">${s.intentos}</div><div class="stat-etq">Respuestas totales</div></div>`;

  const temasHtml = estado.banco.meta.temas.map((t) => {
    const d = s.porTema[t.id];
    const pct = d.intentos ? Math.round((d.aciertos / d.intentos) * 100) : 0;
    const sinDatos = d.intentos === 0;
    return `<div class="tema-fila">
        <div class="nom">${d.nombre}<small> ${sinDatos ? "sin practicar" : d.aciertos + "/" + d.intentos}</small></div>
        <div class="pct">${sinDatos ? "—" : pct + "%"}</div>
        <div class="tema-bar"><span style="width:${pct}%; ${pct < 50 && !sinDatos ? "background:linear-gradient(90deg,var(--fallo),#f43f5e)" : ""}"></span></div>
      </div>`;
  }).join("");
  $("#stats-temas").innerHTML = temasHtml;

  $("#stats-falladas").innerHTML = s.falladas.length
    ? s.falladas.map((x) =>
        `<div class="mini-item"><span class="txt">${x.q.enunciado}</span><span class="dato">${x.p.fallos} fallo${x.p.fallos > 1 ? "s" : ""}</span></div>`).join("")
    : `<div class="mini-vacio">Todavía no has fallado ninguna. Buen trabajo.</div>`;

  const ex = estado.progreso.examenes;
  $("#stats-examenes").innerHTML = ex.length
    ? ex.slice(0, 6).map((e) => {
        const f = new Date(e.fecha);
        const fecha = `${String(f.getDate()).padStart(2, "0")}/${String(f.getMonth() + 1).padStart(2, "0")}`;
        return `<div class="mini-item"><span class="txt">${fecha} · ${e.aciertos}/${e.total}</span><span class="dato ${e.nota >= APROBADO ? "ok" : ""}">${e.nota.toFixed(1)} / 10</span></div>`;
      }).join("")
    : `<div class="mini-vacio">Aún no has hecho ningún examen simulado.</div>`;
}

function refrescarResumen() {
  const m = estado.banco.meta;
  const s = calcularStats();
  $("#resumen-cinta").innerHTML = `
    <span class="resumen-chip"><b>${m.totalPreguntas}</b> preguntas</span>
    <span class="resumen-chip"><b>${m.temas.length}</b> bloques temáticos</span>
    <span class="resumen-chip"><b>${(estado.banco.desarrollo||[]).length}</b> de desarrollo</span>
    <span class="resumen-chip"><b>${s.vistas}</b> practicadas</span>
    <span class="resumen-chip">Acierto <b>${s.pct}%</b></span>`;
}

/* ===========================================================
   NAVEGACIÓN entre vistas
   =========================================================== */

function mostrarVista(nombre) {
  if (estado.sesion && estado.sesion.tipo === "examen" && nombre !== "examen") pararReloj();
  $all(".vista").forEach((v) => v.classList.remove("activa"));
  const v = $(`#vista-${nombre}`);
  if (v) v.classList.add("activa");
  $all(".nav-btn").forEach((b) => b.classList.toggle("activa", b.dataset.goto === nombre));
  if (nombre === "estadisticas") pintarStats();
  if (nombre === "inicio") refrescarResumen();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ===========================================================
   Selector de temas
   =========================================================== */

function pintarSelectorTemas() {
  const html = estado.banco.meta.temas.map((t) =>
    `<label class="tema-check" data-tema="${t.id}">
       <input type="checkbox" value="${t.id}" />
       <span class="tema-nombre">${t.nombre}<small>${t.total} preguntas</small></span>
     </label>`).join("");
  $("#temas-grid").innerHTML = html;

  $all("#temas-grid input").forEach((chk) => {
    chk.addEventListener("change", () => {
      chk.closest(".tema-check").classList.toggle("marcada", chk.checked);
      actualizarBotonTemas();
    });
  });
}

function temasMarcados() {
  return $all("#temas-grid input:checked").map((c) => c.value);
}

function actualizarBotonTemas() {
  $("#temas-empezar").disabled = temasMarcados().length === 0;
  const total = $all("#temas-grid input").length;
  $("#temas-todos").checked = temasMarcados().length === total;
}

/* ===========================================================
   Exportar / importar / borrar
   =========================================================== */

function exportarProgreso() {
  const blob = new Blob([JSON.stringify(estado.progreso, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const hoy = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `progreso_ca_${hoy}.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast("Copia descargada");
}

function importarProgreso(file) {
  const lector = new FileReader();
  lector.onload = (e) => {
    try {
      const obj = JSON.parse(e.target.result);
      if (!obj.progreso) throw new Error("formato");
      if (!obj.examenes) obj.examenes = [];
      estado.progreso = obj;
      guardarProgreso();
      refrescarResumen();
      toast("Progreso importado correctamente");
    } catch (err) {
      toast("El archivo no tiene el formato esperado");
    }
  };
  lector.readAsText(file);
}

function borrarProgreso() {
  if (!confirm("¿Seguro que quieres borrar todo el progreso de este navegador? No se puede deshacer.")) return;
  estado.progreso = progresoVacio();
  guardarProgreso();
  refrescarResumen();
  pintarStats();
  toast("Progreso borrado");
}

/* ===========================================================
   Arranque y enlace de eventos
   =========================================================== */

function enlazarEventos() {
  // navegación general
  $all("[data-goto]").forEach((el) => {
    el.addEventListener("click", () => mostrarVista(el.dataset.goto));
    if (el.classList.contains("brand")) {
      el.addEventListener("keydown", (e) => { if (e.key === "Enter") mostrarVista("inicio"); });
    }
  });

  // tarjetas de modo
  $all(".modo").forEach((btn) => {
    btn.addEventListener("click", () => {
      const modo = btn.dataset.modo;
      if (modo === "repaso") mostrarVista("temas");
      else if (modo === "examen") mostrarVista("config-examen");
      else if (modo === "espaciada") iniciarQuiz("espaciada", seleccionEspaciada(20));
      else if (modo === "frecuencia") iniciarQuiz("frecuencia", seleccionAltaFrecuencia());
      else if (modo === "desarrollo") iniciarDesarrollo();
    });
  });

  // selector de temas
  $("#temas-todos").addEventListener("change", (e) => {
    $all("#temas-grid input").forEach((chk) => {
      chk.checked = e.target.checked;
      chk.closest(".tema-check").classList.toggle("marcada", e.target.checked);
    });
    actualizarBotonTemas();
  });
  $("#temas-empezar").addEventListener("click", () => {
    const temas = temasMarcados();
    iniciarQuiz("repaso", barajar(preguntasPorTemas(temas)));
  });
  $("#quiz-salir").addEventListener("click", () => mostrarVista("inicio"));
  $("#des-salir").addEventListener("click", () => mostrarVista("inicio"));

  // config examen
  $("#examen-n").addEventListener("click", (e) => {
    if (!e.target.dataset.n) return;
    $all("#examen-n .opt-btn").forEach((b) => b.classList.remove("activa"));
    e.target.classList.add("activa");
  });
  $("#examen-tiempo").addEventListener("click", (e) => {
    if (e.target.dataset.min === undefined) return;
    $all("#examen-tiempo .opt-btn").forEach((b) => b.classList.remove("activa"));
    e.target.classList.add("activa");
  });
  $("#examen-empezar").addEventListener("click", () => {
    const n = parseInt($("#examen-n .activa").dataset.n, 10);
    const min = parseInt($("#examen-tiempo .activa").dataset.min, 10);
    iniciarExamen(n, min);
  });

  // navegación dentro del examen
  $("#examen-anterior").addEventListener("click", () => { if (estado.sesion.idx > 0) { estado.sesion.idx--; pintarExamen(); } });
  $("#examen-siguiente").addEventListener("click", () => { if (estado.sesion.idx < estado.sesion.preguntas.length - 1) { estado.sesion.idx++; pintarExamen(); } });
  $("#examen-finalizar").addEventListener("click", () => {
    const sinResp = estado.sesion.respuestas.filter((r) => r === null).length;
    if (sinResp && !confirm(`Quedan ${sinResp} preguntas sin responder. ¿Finalizar de todos modos?`)) return;
    finalizarExamen();
  });
  $("#examen-abandonar").addEventListener("click", () => {
    if (confirm("¿Salir del examen? Se perderá el progreso de este intento.")) { pararReloj(); estado.sesion = null; mostrarVista("inicio"); }
  });

  // resultado
  $("#resultado-revisar").addEventListener("click", () => {
    const rev = $("#resultado-revision");
    if (rev.hidden) { pintarRevision(); rev.hidden = false; $("#resultado-revisar").textContent = "Ocultar revisión"; }
    else { rev.hidden = true; $("#resultado-revisar").textContent = "Revisar respuestas"; }
  });

  // ajustes
  $("#btn-exportar").addEventListener("click", exportarProgreso);
  $("#input-importar").addEventListener("change", (e) => { if (e.target.files[0]) importarProgreso(e.target.files[0]); e.target.value = ""; });
  $("#btn-borrar").addEventListener("click", borrarProgreso);
}

async function arrancar() {
  estado.progreso = cargarProgreso();
  try {
    const resp = await fetch("banco_ca_2026.json");
    if (!resp.ok) throw new Error("http " + resp.status);
    estado.banco = await resp.json();
  } catch (e) {
    $("#carga-msg").innerHTML =
      "No se pudo cargar el banco de preguntas.<br><br>" +
      "Si has abierto el archivo con doble clic, el navegador bloquea la carga local. " +
      "Súbelo a GitHub Pages, o arráncalo en local con un servidor, por ejemplo " +
      "<code style='font-family:var(--mono)'>python3 -m http.server</code> y abre " +
      "<code style='font-family:var(--mono)'>http://localhost:8000</code>.";
    $("#vista-carga .spinner").style.display = "none";
    return;
  }
  pintarSelectorTemas();
  refrescarResumen();
  enlazarEventos();
  mostrarVista("inicio");
}

document.addEventListener("DOMContentLoaded", arrancar);
