/* GCP-Esteira: ilustrações, ícones e animações em SVG, desenhados no código (sem imagens).
 *
 * Carregado antes de app.js. Toda animação está em estilo.css e para quando o sistema pede
 * "reduzir movimento". Figuras decorativas levam aria-hidden; o que tem informação (anel da
 * etapa, medidor da zona, perfis de treino) também aparece em texto ou tabela na tela.
 */
"use strict";

const NS_VETOR = "http://www.w3.org/2000/svg";

/** Elemento SVG: vetor("circle", {cx: 4}, filhos...). Texto entra como nó de texto. */
function vetor(tag, attrs, ...filhos) {
  const el = document.createElementNS(NS_VETOR, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v !== undefined && v !== null) el.setAttribute(k, v);
  for (const f of filhos.flat()) {
    if (f === undefined || f === null || f === false) continue;
    el.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
  return el;
}

/** SVG decorativo: o leitor de tela pula. */
function figura(viewBox, classe, ...filhos) {
  return vetor("svg", { viewBox, class: classe, "aria-hidden": "true", focusable: "false" }, ...filhos);
}

/** Atraso negativo que mantém a fase da animação quando a tela é redesenhada (ao vivo: a cada 2 s). */
function faseContinua(periodoS) {
  return `-${((performance.now() / 1000) % periodoS).toFixed(3)}s`;
}

// ---------------------------------------------------------------------------
// Ícones de traço (24 × 24), no mesmo estilo das abas
// ---------------------------------------------------------------------------
const TRACOS_ICONE = {
  treinos: ["M8 6h12", "M8 12h12", "M8 18h12", "M4 6h.01", "M4 12h.01", "M4 18h.01"],
  relogio: ["M12 7v5l3 2", "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18"],
  alvo: ["M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18", "M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8", "M12 12h.01"],
  sino: ["M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z", "M10 21a2 2 0 0 0 4 0"],
  sinal: ["M4 19v-3", "M9 19v-7", "M14 19V9", "M19 19V5"],
  pulso: ["M3 12h4l3-8 4 16 3-8h4"],
  passos: ["M8 3c2 0 3 2.2 3 5s-1.3 4-3 4-3-1.2-3-4 1-5 3-5z", "M7 15h3.5", "M16 8c2 0 3 2.2 3 5s-1.3 4-3 4-3-1.2-3-4 1-5 3-5z", "M15 20h3.5"],
  velocidade: ["M4 17a8 8 0 1 1 16 0", "M12 17l4-5"],
};

function icone(nome, classe = "icone") {
  return figura("0 0 24 24", classe, (TRACOS_ICONE[nome] || []).map((d) => vetor("path", { d })));
}

const CAMINHO_CORACAO = "M12 21s-7.5-4.6-9.6-9.4C.9 8 3.1 4.5 6.6 4.5c2.1 0 3.9 1.2 5.4 3.1 1.5-1.9 3.3-3.1 5.4-3.1 3.5 0 5.7 3.5 4.2 7.1C19.5 16.4 12 21 12 21z";

// ---------------------------------------------------------------------------
// Ilustrações
// ---------------------------------------------------------------------------

/** Tela de entrada: corredor na esteira, com o pulso passando ao fundo. */
function ilustracaoEsteira() {
  const membro = (classe, d) => vetor("g", { class: `il-membro ${classe}` }, vetor("path", { d }));
  return figura("0 0 320 150", "ilustracao ilustracao-esteira",
    vetor("circle", { class: "il-fundo", cx: 160, cy: 84, r: 64 }),
    vetor("path", { class: "il-pulso-base", d: "M12 38H58l8-16 10 34 10-44 10 36 6-10H308" }),
    vetor("path", { class: "il-pulso", d: "M12 38H58l8-16 10 34 10-44 10 36 6-10H308", pathLength: 122 }),
    // esteira: coluna, painel com coração e a lona correndo
    vetor("path", { class: "il-coluna", d: "M252 126L240 76" }),
    vetor("rect", { class: "il-console", x: 222, y: 56, width: 34, height: 22, rx: 6 }),
    vetor("path", { class: "il-coracao-mini", d: "M239 73s-6-3.6-6-7.6c0-1.8 1.4-3.2 3.1-3.2 1.2 0 2.2.7 2.9 1.7.7-1 1.7-1.7 2.9-1.7 1.7 0 3.1 1.4 3.1 3.2 0 4-6 7.6-6 7.6z" }),
    vetor("rect", { class: "il-base", x: 66, y: 126, width: 196, height: 14, rx: 7 }),
    vetor("line", { class: "il-lona", x1: 76, y1: 133, x2: 252, y2: 133 }),
    // corredor (membros de trás mais claros, para dar profundidade)
    vetor("g", { class: "il-corredor" },
      membro("il-perna il-tras", "M150 84l4 20-4 20"),
      membro("il-braco il-tras", "M153 60l-3 12 9 8"),
      vetor("path", { class: "il-tronco", d: "M154 59L150 83" }),
      vetor("circle", { class: "il-cabeca", cx: 157, cy: 45, r: 9 }),
      membro("il-perna il-frente", "M150 84l4 20-4 20"),
      membro("il-braco il-frente", "M153 60l-3 12 9 8")));
}

/** Arte de fundo dos cartões em destaque: uma onda de pulso passando. */
function arteHeroi() {
  return figura("0 0 160 80", "heroi-arte",
    vetor("path", { class: "il-pulso-base", d: "M0 44H52l8-18 10 38 10-50 10 40 6-10H160" }),
    vetor("path", { class: "il-pulso", d: "M0 44H52l8-18 10 38 10-50 10 40 6-10H160", pathLength: 122 }));
}

/** Histórico vazio: uma folha de gráfico esperando a primeira linha. */
function ilustracaoVazio() {
  return figura("0 0 160 100", "ilustracao ilustracao-vazio",
    vetor("rect", { class: "il-folha", x: 20, y: 8, width: 120, height: 84, rx: 12 }),
    vetor("path", { class: "il-eixo", d: "M38 76H124M38 76V26" }),
    vetor("path", { class: "il-linha-vazia", d: "M42 68l18-10 16 6 18-18 16 8 12-16" }),
    vetor("circle", { class: "il-ponto", cx: 122, cy: 38, r: 5 }));
}

/** Check que se desenha: treino concluído, cadastro feito. */
function checkAnimado() {
  return figura("0 0 64 64", "check-animado",
    vetor("circle", { class: "check-circulo", cx: 32, cy: 32, r: 28, pathLength: 100 }),
    vetor("path", { class: "check-traco", d: "M20 33l8 8 16-17", pathLength: 100 }));
}

/** Durante a checagem: o painel emitindo ondas. */
function radarChecagem() {
  return figura("0 0 120 80", "radar",
    vetor("circle", { class: "radar-onda", cx: 60, cy: 40, r: 16 }),
    vetor("circle", { class: "radar-onda radar-onda-2", cx: 60, cy: 40, r: 16 }),
    vetor("circle", { class: "radar-onda radar-onda-3", cx: 60, cy: 40, r: 16 }),
    vetor("rect", { class: "radar-painel", x: 46, y: 29, width: 28, height: 22, rx: 4 }),
    vetor("path", { class: "radar-sinal", d: "M51 41h5l2-5 3 9 2-4h6" }));
}

// ---------------------------------------------------------------------------
// Vetores com informação (o mesmo dado também está em texto na tela)
// ---------------------------------------------------------------------------

/** Coração que bate no ritmo da FC lida (parado quando não há leitura). */
function coracao(bpm) {
  const el = figura("0 0 24 24", bpm ? "coracao" : "coracao parado", vetor("path", { d: CAMINHO_CORACAO }));
  if (bpm) {
    const periodo = Math.min(1.5, Math.max(0.3, 60 / bpm));
    el.style.animationDuration = `${periodo.toFixed(3)}s`;
    el.style.animationDelay = faseContinua(periodo);
  }
  return el;
}

/** Anel do tempo que resta na etapa; o texto do meio é o mesmo "restam" lido pelo leitor de tela. */
function anelEtapa(fracao, texto) {
  const progresso = vetor("circle", { class: "anel-progresso", cx: 36, cy: 36, r: 30, pathLength: 100, transform: "rotate(-90 36 36)" });
  const svg = figura("0 0 72 72", "anel-etapa",
    vetor("circle", { class: "anel-trilho", cx: 36, cy: 36, r: 30 }), progresso,
    vetor("text", { class: "anel-texto", x: 36, y: 41, "text-anchor": "middle" }, texto));
  atualizaAnel(svg, fracao, texto);
  return svg;
}

function atualizaAnel(svg, fracao, texto) {
  const progresso = svg.querySelector(".anel-progresso");
  progresso.setAttribute("visibility", fracao === null ? "hidden" : "visible");
  if (fracao !== null) progresso.setAttribute("stroke-dasharray", `${(Math.min(1, Math.max(0, fracao)) * 100).toFixed(2)} 100`);
  svg.querySelector(".anel-texto").textContent = texto;
}

/** Régua da FC: a faixa-alvo da etapa e onde a leitura está agora. */
function medidorZona(bpm, min, max, classe) {
  const lo = min - 30, hi = max + 30, W = 240;
  const X = (v) => 10 + ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (W - 20);
  const marca = bpm ? vetor("g", { class: `med-marca ${classe || ""}`, transform: `translate(${X(bpm).toFixed(1)} 15)` },
    vetor("circle", { class: "med-onda", r: 7, style: `animation-delay:${faseContinua(1.6)}` }),
    vetor("circle", { class: "med-ponto", r: 7 })) : null;
  return figura(`0 0 ${W} 42`, "medidor",
    vetor("rect", { class: "med-trilho", x: 10, y: 10, width: W - 20, height: 10, rx: 5 }),
    vetor("rect", { class: "med-faixa", x: X(min), y: 8, width: X(max) - X(min), height: 14, rx: 4 }),
    vetor("text", { class: "med-rotulo", x: X(min), y: 38, "text-anchor": "middle" }, min),
    vetor("text", { class: "med-rotulo", x: X(max), y: 38, "text-anchor": "middle" }, max),
    marca);
}

/** Miniatura de um treino: uma barra por etapa, largura = duração, altura e cor = zona. */
function perfilTreino(perfil) {
  if (!perfil || !perfil.length) return null;
  const W = 160, H = 30, total = perfil.reduce((soma, e) => soma + e.dur_s, 0) || 1;
  let x = 0;
  const barras = perfil.map((e, i) => {
    const w = (e.dur_s / total) * W, alt = 6 + ((e.zona - 1) / 4) * (H - 6);
    const barra = vetor("rect", { class: `zona-${e.zona}`, x: x.toFixed(2), y: (H - alt).toFixed(2), width: Math.max(1, w - 1.5).toFixed(2), height: alt.toFixed(2), rx: 1.5, style: `--i:${i}` });
    x += w;
    return barra;
  });
  return figura(`0 0 ${W} ${H}`, "perfil-treino", barras);
}

/** Plano do treino em degraus: largura = duração, altura = velocidade, cor = zona. */
function graficoPlano(etapas, casas = (v) => String(v)) {
  if (!etapas || !etapas.length) return null;
  const W = 320, H = 112, base = 90, topoBarras = 20;
  const total = etapas.reduce((soma, e) => soma + e.dur, 0) || 1;
  const vMax = Math.max(...etapas.map((e) => e.vel), 1);
  let x = 0;
  const partes = [];
  etapas.forEach((e, i) => {
    const w = (e.dur / total) * W, alt = Math.max(4, (e.vel / vMax) * (base - topoBarras));
    partes.push(vetor("rect", { class: `zona-${e.zona}`, x: x.toFixed(2), y: (base - alt).toFixed(2), width: Math.max(1, w - 1.5).toFixed(2), height: alt.toFixed(2), rx: 2, style: `--i:${i}` }));
    if (w >= 22) partes.push(vetor("text", { class: "plano-rotulo", x: (x + w / 2).toFixed(1), y: (base - alt - 5).toFixed(1), "text-anchor": "middle" }, casas(e.vel)));
    x += w;
  });
  partes.push(vetor("line", { class: "plano-eixo", x1: 0, x2: W, y1: base + 0.5, y2: base + 0.5 }),
    vetor("text", { class: "plano-rotulo", x: 0, y: H - 4 }, "0"),
    vetor("text", { class: "plano-rotulo", x: W, y: H - 4, "text-anchor": "end" }, `${Math.round(total / 60)} min`));
  return figura(`0 0 ${W} ${H}`, "grafico-plano", partes);
}

/** Legenda das cores de zona (as mesmas do perfil e da tabela de zonas). */
function legendaZonas() {
  return [1, 2, 3, 4, 5].map((z) => {
    const item = document.createElement("span");
    const amostra = document.createElement("i");
    amostra.className = `amostra z${z}`;
    item.append(amostra, `Z${z}`);
    return item;
  });
}
