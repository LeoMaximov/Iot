/* GCP-Esteira: telas do app (contrato em docs/app_api.md).
 *
 * Sem código: #/ (entrar) e #/cadastro. Depois de entrar, a área do participante tem
 * abas: #/ início, #/treino (e #/aovivo), #/historico (e #/sessao/<pasta>) e #/perfil.
 * Cada participante só vê o próprio cadastro, os próprios treinos e o próprio treino ao vivo.
 * Todo texto vindo do servidor entra por textContent (nunca innerHTML).
 * Só o código do participante fica guardado no aparelho (localStorage); nada de saúde.
 */
"use strict";

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
const TREINOS = {
  validacao: "Validação", progressivo: "Progressivo", hiit: "HIIT",
  continuo: "Contínuo", recuperacao: "Recuperação",
  teste_10min: "Teste 10 min", teste_5min: "Teste 5 min", teste_1min: "Teste 1 min",
};
const SITUACOES = {
  na_zona: { texto: "Na zona", icone: "✓", classe: "bom" },
  abaixo: { texto: "Abaixo da zona", icone: "↓", classe: "atencao" },
  acima: { texto: "Acima da zona", icone: "↑", classe: "critico" },
  sem_leitura: { texto: "Sem leitura", icone: "–", classe: "" },
};
const FASES = [
  ["preparando", "Preparando"], ["guia", "Treino"],
  ["exportando", "Exportando"], ["tratando", "Tratando dados"], ["concluida", "Concluída"],
];
const ESTADOS_SESSAO = {
  concluida: { texto: "Concluída", icone: "✓", classe: "bom" },
  interrompida: { texto: "Interrompida", icone: "!", classe: "atencao" },
  cancelada: { texto: "Cancelada", icone: "–", classe: "" },
  "em andamento": { texto: "Em andamento", icone: "…", classe: "" },
};

/** Cria um elemento: h("p", {class: "x"}, "texto", outroElemento). */
function h(tag, props, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const f of filhos.flat()) {
    if (f === undefined || f === null || f === false) continue;
    el.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
  return el;
}

const svgNS = "http://www.w3.org/2000/svg";
function s(tag, attrs) {
  const el = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  return el;
}

class ErroApi extends Error {
  constructor(status, corpo) {
    super((corpo && corpo.mensagem) || `Erro ${status}`);
    this.status = status;
    this.corpo = corpo || {};
  }
}

async function api(metodo, caminho, corpo) {
  let resposta;
  try {
    resposta = await fetch(caminho, {
      method: metodo,
      headers: corpo ? { "Content-Type": "application/json" } : {},
      body: corpo ? JSON.stringify(corpo) : undefined,
      cache: "no-store",
    });
  } catch {
    marcaConexao(false);
    throw new ErroApi(0, { erro: "sem_conexao", mensagem: "Sem conexão com o servidor. O notebook está ligado e o link continua o mesmo?" });
  }
  marcaConexao(true);
  if (resposta.status === 204) return null;
  let dados = null;
  try { dados = await resposta.json(); } catch { /* corpo vazio */ }
  if (!resposta.ok) throw new ErroApi(resposta.status, dados);
  return dados;
}

function marcaConexao(ok) {
  const el = document.getElementById("conexao");
  el.textContent = ok ? "" : "sem conexão";
  el.classList.toggle("fora", !ok);
}

function caixaErro(erro) {
  const caixa = h("div", { class: "erro-caixa", role: "alert" }, erro.message || String(erro));
  const c = erro.corpo || {};
  const extras = [...(c.problemas || []), ...(c.faltando || []).map((f) => `confirmar: ${ROTULO_CONFIRMACAO[f] || f}`)];
  if (extras.length) caixa.append(h("ul", {}, extras.map((p) => h("li", {}, p))));
  if (c.itens) caixa.append(listaChecagem(c.itens));
  if (c.console && c.console.length) caixa.append(h("details", { class: "console" }, h("summary", {}, "Saída da coleta"), h("pre", {}, c.console.join("\n"))));
  return caixa;
}

function mmss(segundos) {
  if (segundos === null || segundos === undefined || Number.isNaN(segundos)) return "–";
  const t = Math.max(0, Math.round(segundos));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}
function duracaoTexto(segundos) {
  if (!segundos && segundos !== 0) return "–";
  const m = Math.round(segundos / 60);
  return m < 1 ? `${Math.round(segundos)} s` : `${m} min`;
}
function dataTexto(iso) {
  if (!iso) return "–";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
function num(v, casas = 0) {
  return v === null || v === undefined || Number.isNaN(v) ? "–" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: casas, minimumFractionDigits: casas });
}
function rotuloEstado(info) {
  return h("span", { class: `estado ${info.classe}` }, h("span", { "aria-hidden": "true" }, info.icone), info.texto);
}
function bloco(rotulo, valor, unidade, nomeIcone) {
  return h("div", { class: "bloco" }, nomeIcone ? icone(nomeIcone) : null, h("div", { class: "rotulo" }, rotulo),
    h("div", { class: "valor" }, valor, unidade ? h("span", { class: "unidade" }, ` ${unidade}`) : null));
}
/** Título de cartão numerado (passos do novo treino). */
function tituloPasso(numero, texto) {
  return h("h2", { class: "titulo-cartao" }, h("span", { class: "numero", "aria-hidden": "true" }, numero), h("span", {}, texto));
}

const codigoAtual = () => localStorage.getItem("codigo");
function entra(codigo) { localStorage.setItem("codigo", codigo); }
function sai() { localStorage.removeItem("codigo"); navega("#/"); }
const doParticipante = (caminho = "") => `/api/participantes/${encodeURIComponent(codigoAtual())}${caminho}`;
const sessaoAtual = () => api("GET", `/api/sessoes/atual?${new URLSearchParams({ codigo: codigoAtual() || "" })}`);

// ---------------------------------------------------------------------------
// Roteamento
// ---------------------------------------------------------------------------
let limpezaTela = null;   // função para parar timers da tela anterior
let navegacao = 0;        // cada troca de tela incrementa; resultados atrasados são descartados

/** Vai para a tela; se já estiver nela, desenha de novo (o hash igual não dispara hashchange). */
function navega(hash) {
  if ((location.hash || "#/") === hash) rota(); else location.hash = hash;
}

// [função, precisa do código, aba destacada]
const TELAS = {
  "": [telaInicio, false, ""], cadastro: [telaCadastro, false, null],
  treino: [telaTreino, true, "treino"], aovivo: [telaAoVivo, true, "treino"],
  historico: [telaHistorico, true, "historico"], sessao: [telaSessao, true, "historico"],
  perfil: [telaPerfil, true, "perfil"],
};

async function rota() {
  if (limpezaTela) { limpezaTela(); limpezaTela = null; }
  const minha = ++navegacao;
  const [, nome = "", arg] = (location.hash || "#/").split("/");
  const [fn, precisaCodigo, aba] = TELAS[nome] || TELAS[""];
  if (precisaCodigo && !codigoAtual()) { navega("#/"); return; }
  atualizaAbas(aba);
  const tela = document.getElementById("tela");
  tela.replaceChildren(h("p", { class: "carregando" }, "Carregando…"));
  try {
    const conteudo = await fn(arg ? decodeURIComponent(arg) : undefined);
    if (minha !== navegacao) return;   // a pessoa já foi para outra tela
    tela.replaceChildren(conteudo);
  } catch (erro) {
    if (minha !== navegacao) return;
    tela.replaceChildren(h("h1", {}, "Algo deu errado"), caixaErro(erro), h("a", { href: "#/", class: "botao" }, "Voltar ao início"));
  }
  tela.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  atualizaFaixaSessao();
}

// Abas da área do participante: só aparecem depois de entrar com o código.
function atualizaAbas(aba) {
  const abas = document.getElementById("abas");
  abas.hidden = !codigoAtual();
  document.body.classList.toggle("com-abas", !abas.hidden);
  for (const a of abas.querySelectorAll("a")) {
    if (a.dataset.aba === aba) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
}

// Faixa no topo: o próprio treino em andamento, ou a esteira ocupada por outra pessoa.
async function atualizaFaixaSessao() {
  const faixa = document.getElementById("faixa-sessao");
  if (!codigoAtual() || location.hash.startsWith("#/aovivo")) { faixa.hidden = true; return; }
  try {
    const e = await sessaoAtual();
    if (!e || !e.sessao_ativa) { faixa.hidden = true; return; }
    faixa.replaceChildren(...(e.propria
      ? [h("span", {}, h("span", { class: "ponto-vivo", "aria-hidden": "true" }), "Seu treino está em andamento"), h("a", { href: "#/aovivo" }, "Acompanhar")]
      : [h("span", {}, "Esteira em uso por outro participante")]));
    faixa.classList.toggle("outra", !e.propria);
    faixa.hidden = false;
  } catch { faixa.hidden = true; }
}

// ---------------------------------------------------------------------------
// Início: entrar (sem código) ou painel do participante
// ---------------------------------------------------------------------------
async function telaInicio() {
  return codigoAtual() ? telaPainel() : telaEntrada();
}

function telaEntrada() {
  const campo = h("input", { id: "codigo", class: "codigo-campo", inputmode: "text", autocomplete: "off", autocapitalize: "characters", maxlength: "4", placeholder: "V03", required: true });
  const aviso = h("div");
  const form = h("form", {
    onsubmit: async (ev) => {
      ev.preventDefault();
      aviso.replaceChildren();
      try {
        const r = await api("POST", "/api/entrar", { codigo: campo.value });
        entra(r.codigo);
        navega("#/");
      } catch (erro) { aviso.replaceChildren(caixaErro(erro)); }
    },
  },
  h("label", { for: "codigo" }, "Seu código", h("span", { class: "dica" }, "O código que você recebeu no cadastro, como V03.")),
  campo, aviso,
  h("button", { class: "primario largo", type: "submit", style: "margin-top:12px" }, "Entrar"));

  return h("div", {},
    h("section", { class: "entrada-topo" },
      ilustracaoEsteira(),
      h("h1", {}, "Guia de cardio na esteira"),
      h("p", { class: "texto-2" }, "A braçadeira mede a frequência cardíaca; o guia ajusta a velocidade de cada etapa para manter você na zona certa.")),
    h("section", { class: "cartao" }, h("h2", {}, "Entrar"), form),
    h("section", { class: "cartao" },
      h("h2", {}, "Primeira vez?"),
      h("p", {}, "Faça o cadastro para receber o seu código. Ele é o único acesso aos seus treinos: anote."),
      h("a", { href: "#/cadastro", class: "botao largo" }, "Cadastrar participante")),
    instrucoesInstalar());
}

async function telaPainel() {
  const codigo = codigoAtual();
  const [atual, sessoes] = await Promise.all([sessaoAtual(), api("GET", doParticipante("/sessoes"))]);
  const concluidas = sessoes.filter((x) => x.estado === "concluida");
  let destaque;
  if (atual && atual.sessao_ativa && atual.propria) {
    destaque = h("section", { class: "cartao heroi" }, arteHeroi(),
      h("span", { class: "selo-vivo" }, h("span", { class: "ponto-vivo", "aria-hidden": "true" }), "Ao vivo"),
      h("h2", {}, "Seu treino está em andamento"),
      h("p", { class: "texto-2" }, `${TREINOS[atual.treino] || atual.treino}${atual.ensaio ? " · ensaio" : ""}`),
      h("a", { href: "#/aovivo", class: "botao primario largo" }, "Acompanhar ao vivo"));
  } else if (atual && atual.sessao_ativa) {
    destaque = h("section", { class: "cartao" },
      h("h2", {}, "Esteira em uso"),
      h("p", {}, "Outro participante está treinando agora. Espere terminar para começar o seu."));
  } else {
    destaque = h("section", { class: "cartao heroi" }, arteHeroi(),
      h("h2", {}, "Próximo treino"),
      h("p", { class: "texto-2" }, concluidas.length
        ? "Escolha o treino, confira o plano e o equipamento e comece."
        : "Comece pelo treino de Validação: ele sobe só até a zona 3 e mostra como o guia funciona."),
      h("a", { href: "#/treino", class: "botao primario largo" }, "Começar um treino"));
  }
  return h("div", {},
    h("div", { class: "saudacao" },
      h("span", { class: "avatar", "aria-hidden": "true" }, codigo),
      h("div", {}, h("p", { class: "texto-2" }, "Olá,"), h("h1", {}, codigo))),
    destaque,
    sessoes.length ? h("section", { class: "cartao" }, h("h2", {}, "Último treino"), h("ul", { class: "lista" }, h("li", {}, linhaSessao(sessoes[0])))) : null,
    sessoes.length ? h("section", {}, h("h2", {}, "Seus números"), resumoTreinos(sessoes),
      h("div", { class: "acoes" }, h("a", { href: "#/historico", class: "botao" }, "Ver histórico completo"))) : null);
}

function instrucoesInstalar() {
  if (matchMedia("(display-mode: standalone)").matches || navigator.standalone) return null;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  return h("details", { class: "cartao" },
    h("summary", {}, "Instalar na tela inicial"),
    ios
      ? h("ol", { class: "passos-instalar" }, h("li", {}, "Abra este link no Safari."), h("li", {}, "Toque em Compartilhar (quadrado com seta)."), h("li", {}, "Escolha “Adicionar à Tela de Início”."))
      : h("ol", { class: "passos-instalar" }, h("li", {}, "Abra este link no Chrome."), h("li", {}, "Toque no menu ⋮."), h("li", {}, "Escolha “Instalar app” ou “Adicionar à tela inicial”.")),
    h("p", { class: "pequeno texto-2" }, "O endereço é fixo: instale uma vez. O app só abre quando a equipe liga o servidor."));
}

// ---------------------------------------------------------------------------
// Cadastro
// ---------------------------------------------------------------------------
async function telaCadastro() {
  const campo = (id, rotulo, dica, attrs) => [
    h("label", { for: id }, rotulo, dica ? h("span", { class: "dica" }, dica) : null),
    h("input", { id, name: id, type: "number", inputmode: "decimal", required: true, ...attrs }),
  ];
  const aviso = h("div");
  const form = h("form", { onsubmit: envia },
    h("div", { class: "grade-2" },
      h("div", {}, campo("idade", "Idade", "anos", { min: 10, max: 80, step: 1, inputmode: "numeric" })),
      h("div", {},
        h("label", {}, "Sexo", h("span", { class: "dica" }, "para a FC máxima")),
        h("div", { class: "opcoes", role: "radiogroup" },
          h("label", {}, h("input", { type: "radio", name: "sexo", value: "M", required: true }), "M"),
          h("label", {}, h("input", { type: "radio", name: "sexo", value: "F" }), "F"))),
      h("div", {}, campo("peso_kg", "Peso", "kg", { min: 30, max: 150, step: 0.1 })),
      h("div", {}, campo("altura_cm", "Altura", "cm", { min: 120, max: 215, step: 1 })),
      h("div", {}, campo("fc_repouso", "FC de repouso", "BPM, sentado por 3 min", { min: 35, max: 110, step: 1, inputmode: "numeric" })),
      h("div", {}, campo("vel_max", "Velocidade máxima", "km/h que a pessoa aguenta", { min: 4, max: 20, step: 0.5, value: 12 }))),
    h("label", { class: "marcar" },
      h("input", { type: "checkbox", name: "consentimento", required: true }),
      h("span", {}, "A pessoa autorizou o uso dos dados do treino (frequência cardíaca, cadência e velocidade) na pesquisa da disciplina, identificada só pelo código. O nome não é registrado.")),
    aviso,
    h("button", { class: "primario largo", type: "submit" }, "Cadastrar"));

  async function envia(ev) {
    ev.preventDefault();
    aviso.replaceChildren();
    const f = new FormData(form);
    const corpo = {
      idade: Number(f.get("idade")), sexo: f.get("sexo"), peso_kg: Number(f.get("peso_kg")),
      altura_cm: Number(f.get("altura_cm")), fc_repouso: Number(f.get("fc_repouso")),
      vel_max: Number(f.get("vel_max")), consentimento: f.get("consentimento") === "on",
    };
    const botao = form.querySelector("button[type=submit]");
    botao.disabled = true;
    try {
      const r = await api("POST", "/api/voluntarios", corpo);
      entra(r.id);
      atualizaAbas(null);
      document.getElementById("tela").replaceChildren(h("div", {},
        h("h1", {}, "Cadastro feito"),
        h("section", { class: "cartao concluido" },
          checkAnimado(),
          h("p", {}, "Este é o seu código. Anote: ele é o único acesso aos seus treinos, neste e em outros celulares."),
          h("div", { class: "codigo-grande" }, r.id)),
        h("p", { class: "texto-2" }, "Este celular já entrou com ele."),
        h("div", { class: "acoes" },
          h("a", { href: "#/treino", class: "botao primario" }, "Começar um treino"),
          h("a", { href: "#/", class: "botao" }, "Ir para o início"))));
    } catch (erro) {
      aviso.replaceChildren(caixaErro(erro));
      botao.disabled = false;
    }
  }

  return h("div", {}, h("h1", {}, "Cadastrar participante"),
    codigoAtual() ? h("p", { class: "aviso" }, `Este celular está com o código ${codigoAtual()}. Ao cadastrar outra pessoa, ele passa a usar o código novo.`) : null,
    h("p", { class: "texto-2" }, "Os dados definem as zonas de frequência cardíaca e as velocidades do guia."),
    h("section", { class: "cartao" }, form));
}

// ---------------------------------------------------------------------------
// Histórico
// ---------------------------------------------------------------------------
function linhaSessao(x) {
  return h("a", { class: "linha", href: `#/sessao/${encodeURIComponent(x.sessao)}` },
    h("div", { class: "linha-topo" }, h("span", {}, TREINOS[x.treino] || x.treino), h("span", { class: "texto-2" }, dataTexto(x.data))),
    h("div", { class: "linha-base" },
      h("span", {}, duracaoTexto(x.duracao_s)),
      h("span", {}, `na zona ${x.tempo_na_zona_pct === null ? "–" : num(x.tempo_na_zona_pct) + "%"}`),
      h("span", {}, `leitura ${x.cobertura_bpm_pct === null ? "–" : num(x.cobertura_bpm_pct) + "%"}`),
      x.alertas ? h("span", {}, `${x.alertas} alerta(s)`) : null,
      rotuloEstado(ESTADOS_SESSAO[x.estado] || { texto: x.estado || "?", icone: "?", classe: "" })),
    // Tempo na zona também como barra (o número está logo acima).
    x.tempo_na_zona_pct === null || x.tempo_na_zona_pct === undefined ? null
      : h("span", { class: "mini-barra", "aria-hidden": "true" }, h("span", { style: `width:${Math.min(100, Math.max(0, x.tempo_na_zona_pct))}%` })));
}

function resumoTreinos(sessoes) {
  const naZona = sessoes.map((x) => x.tempo_na_zona_pct).filter((v) => v !== null && v !== undefined);
  const total = sessoes.reduce((soma, x) => soma + (x.duracao_s || 0), 0);
  return h("div", { class: "blocos" },
    bloco("Treinos", num(sessoes.length), "", "treinos"),
    bloco("Tempo total", num(total / 60), "min", "relogio"),
    bloco("Média na zona", naZona.length ? num(naZona.reduce((a, b) => a + b, 0) / naZona.length) : "–", naZona.length ? "%" : "", "alvo"),
    bloco("Alertas", num(sessoes.reduce((soma, x) => soma + (x.alertas || 0), 0)), "", "sino"));
}

async function telaHistorico() {
  const sessoes = await api("GET", doParticipante("/sessoes"));
  if (!sessoes.length) {
    return h("div", {}, h("h1", {}, "Histórico"),
      h("section", { class: "cartao vazio" }, ilustracaoVazio(),
        h("h2", {}, "Nenhum treino ainda"),
        h("p", { class: "texto-2" }, "Seus treinos aparecem aqui, com gráfico e etapas. Ensaios simulados não entram."),
        h("a", { href: "#/treino", class: "botao primario largo" }, "Começar um treino")));
  }
  return h("div", {},
    h("h1", {}, "Histórico"),
    resumoTreinos(sessoes),
    h("h2", {}, "Treinos"),
    h("section", { class: "cartao" }, h("ul", { class: "lista" }, sessoes.map((x) => h("li", {}, linhaSessao(x))))),
    h("p", { class: "pequeno texto-2" }, "Toque num treino para ver o gráfico, as etapas, as decisões do guia e baixar os dados."));
}

// ---------------------------------------------------------------------------
// Perfil: cadastro, zonas de FC, este aparelho e exclusão dos dados
// ---------------------------------------------------------------------------
const NOMES_ZONA = { 1: "Muito leve: aquecer e desaquecer", 2: "Leve", 3: "Moderada", 4: "Forte", 5: "Máxima: o guia não usa" };

async function telaPerfil() {
  const codigo = codigoAtual();
  const p = await api("GET", doParticipante());
  const areaZonas = h("div");
  const aviso = h("div");

  function desenhaZonas(perfil) {
    areaZonas.replaceChildren(
      h("p", {}, `FC máxima estimada: `, h("strong", {}, `${perfil.fc_max} BPM`), ` (208 − 0,7 × idade). O painel mostra “FC ALTA” acima de ${perfil.limite_alerta} BPM.`),
      h("div", { class: "tabela-rolagem" }, h("table", {},
        h("thead", {}, h("tr", {}, h("th", {}, "Zona"), h("th", { class: "num" }, "BPM"), h("th", {}, "Intensidade"))),
        h("tbody", {}, perfil.zonas.map((z) => h("tr", {},
          h("td", {}, h("i", { class: `amostra z${z.zona}`, "aria-hidden": "true" }), z.zona),
          h("td", { class: "num" }, `${z.bpm_min}–${z.bpm_max}`), h("td", {}, NOMES_ZONA[z.zona])))))),
      h("p", { class: "pequeno texto-2" }, `Calculadas pela reserva de FC (Karvonen), com FC de repouso de ${num(perfil.fc_repouso)} BPM.`));
  }

  const campo = (id, rotulo, dica, valor, attrs) => h("div", {},
    h("label", { for: id }, rotulo, h("span", { class: "dica" }, dica)),
    h("input", { id, name: id, type: "number", inputmode: "decimal", required: true, value: valor, ...attrs }));
  const form = h("form", {
    onsubmit: async (ev) => {
      ev.preventDefault();
      aviso.replaceChildren();
      const f = new FormData(form);
      const botao = form.querySelector("button[type=submit]");
      botao.disabled = true;
      try {
        const novo = await api("PATCH", doParticipante(), {
          peso_kg: Number(f.get("peso_kg")), fc_repouso: Number(f.get("fc_repouso")), vel_max: Number(f.get("vel_max")) });
        desenhaZonas(novo);
        aviso.replaceChildren(h("div", { class: "ok-caixa", role: "status" }, "Dados salvos. O próximo treino já usa os valores novos."));
      } catch (erro) { aviso.replaceChildren(caixaErro(erro)); }
      botao.disabled = false;
    },
  },
  h("div", { class: "grade-2" },
    campo("peso_kg", "Peso", "kg", p.peso_kg, { min: 30, max: 150, step: 0.1 }),
    campo("fc_repouso", "FC de repouso", "BPM, sentado por 3 min", p.fc_repouso, { min: 35, max: 110, step: 1, inputmode: "numeric" }),
    campo("vel_max", "Velocidade máxima", "km/h que você aguenta", p.vel_max, { min: 4, max: 20, step: 0.5 })),
  aviso,
  h("button", { class: "primario largo", type: "submit", style: "margin-top:12px" }, "Salvar alterações"));

  desenhaZonas(p);
  return h("div", {},
    h("div", { class: "saudacao" },
      h("span", { class: "avatar", "aria-hidden": "true" }, codigo),
      h("div", {}, h("p", { class: "texto-2" }, "Perfil"), h("h1", {}, codigo))),
    h("section", { class: "cartao" },
      h("h2", {}, "Seus dados"),
      h("dl", { class: "dados" },
        h("dt", {}, "Idade"), h("dd", {}, `${p.idade} anos`),
        h("dt", {}, "Sexo"), h("dd", {}, p.sexo),
        h("dt", {}, "Altura"), h("dd", {}, `${num(p.altura_cm)} cm`),
        h("dt", {}, "Autorização"), h("dd", {}, String(p.consentimento).split("-").reverse().join("/"))),
      h("h3", {}, "Atualizar"),
      h("p", { class: "pequeno texto-2" }, "Meça a FC de repouso sentado, depois de 3 min parado. Idade, sexo e altura só mudam com um novo cadastro."),
      form),
    h("section", { class: "cartao" }, h("h2", {}, "Suas zonas de frequência cardíaca"), areaZonas),
    instrucoesInstalar(),
    h("section", { class: "cartao" },
      h("h2", {}, "Este celular"),
      h("p", { class: "texto-2" }, `O código ${codigo} fica guardado neste aparelho até você sair. Em celular compartilhado, saia ao terminar.`),
      h("button", { class: "largo", onclick: sai }, "Sair")),
    zonaExclusao(codigo));
}

function zonaExclusao(codigo) {
  const campo = h("input", { class: "codigo-campo", maxlength: "4", autocomplete: "off", placeholder: codigo, "aria-label": `Digite ${codigo} para confirmar` });
  const aviso = h("div");
  return h("details", { class: "cartao" },
    h("summary", {}, "Apagar meus dados"),
    h("p", {}, `Apaga todos os treinos de ${codigo} neste notebook e o cadastro. Não dá para desfazer. A cópia no ThingsBoard expira sozinha em até 30 dias.`),
    h("label", {}, `Digite ${codigo} para confirmar`), campo, aviso,
    h("button", {
      class: "perigo largo", style: "margin-top:12px",
      onclick: async () => {
        aviso.replaceChildren();
        try {
          const r = await api("DELETE", `/api/participantes/${encodeURIComponent(codigo)}`, { confirmar: campo.value });
          localStorage.removeItem("codigo");
          atualizaAbas(null);
          document.getElementById("tela").replaceChildren(h("div", {}, h("h1", {}, "Dados apagados"),
            h("p", {}, `${r.apagadas} treino(s) apagado(s). ${r.aviso}.`), h("a", { href: "#/", class: "botao" }, "Início")));
        } catch (erro) { aviso.replaceChildren(caixaErro(erro)); }
      },
    }, "Apagar tudo"));
}

async function telaSessao(sessao) {
  const base = doParticipante(`/sessoes/${encodeURIComponent(sessao)}`);
  const d = await api("GET", base);
  const r = d.resumo;
  const q = r.qualidade || {};

  const tabelaEtapas = d.etapas.length ? h("div", { class: "tabela-rolagem" }, h("table", {},
    h("thead", {}, h("tr", {}, h("th", {}, "Etapa"), h("th", { class: "num" }, "Zona"), h("th", { class: "num" }, "km/h"), h("th", { class: "num" }, "FC média"), h("th", { class: "num" }, "Duração"))),
    h("tbody", {}, d.etapas.map((e) => h("tr", {},
      h("td", {}, `${e.etapa}. ${e.nome}`), h("td", { class: "num" }, e.zona), h("td", { class: "num" }, num(e.vel, 1)),
      h("td", { class: "num" }, num(e.fc)), h("td", { class: "num" }, mmss(e.duracao_s))))))) : h("p", { class: "texto-2" }, "Sem etapas tratadas.");

  return h("div", {},
    h("p", {}, h("a", { href: "#/historico", class: "voltar" }, "← Histórico")),
    h("h1", {}, `${TREINOS[r.treino] || r.treino} · ${dataTexto(r.data)}`),
    h("div", { class: "blocos" },
      bloco("Duração", mmss(r.duracao_s), "", "relogio"),
      bloco("Tempo na zona", r.tempo_na_zona_pct === null ? "–" : num(r.tempo_na_zona_pct), r.tempo_na_zona_pct === null ? "" : "%", "alvo"),
      bloco("Leitura de BPM", r.cobertura_bpm_pct === null ? "–" : num(r.cobertura_bpm_pct), r.cobertura_bpm_pct === null ? "" : "%", "sinal"),
      bloco("Alertas", num(r.alertas ?? 0), r.segundos_alerta_local ? `+ ${r.segundos_alerta_local} s no painel` : "", "sino")),
    !r.processada ? h("p", { class: "aviso" }, "Este treino ainda não foi tratado; o gráfico usa o registro do guia.") : null,
    graficosSessao(d.serie),
    h("h2", {}, "Etapas"), tabelaEtapas,
    d.eventos.length ? h("details", { class: "cartao" }, h("summary", {}, `Decisões do guia (${d.eventos.length})`),
      h("ul", { class: "lista pequeno" }, d.eventos.map((e) => h("li", { style: "padding:6px 0" }, h("strong", {}, mmss(e.t)), " ", e.texto)))) : null,
    q.perda_pacotes_pct !== undefined ? h("details", { class: "cartao" }, h("summary", {}, "Qualidade do sinal"),
      h("ul", { class: "pequeno" },
        h("li", {}, `Contato com a pele: ${num(q.contato_pct)}%`),
        h("li", {}, `Perda de pacotes braçadeira → painel: ${num(q.perda_pacotes_pct, 1)}%`),
        h("li", {}, `Latência mediana: ${num(q.latencia_mediana_ms, 1)} ms`),
        h("li", {}, `Origem do BPM: ${q.fonte_bpm || "–"}`))) : null,
    h("div", { class: "acoes" }, h("a", { class: "botao", href: `${base}/baixar`, download: `${sessao}.zip` }, "Baixar dados (ZIP)")));
}

// ---------------------------------------------------------------------------
// Gráficos (SVG, um eixo cada; BPM com a faixa-alvo, velocidade à parte)
// ---------------------------------------------------------------------------
function escalaBonita(min, max, passos = 4) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1, [0, 1]];
  if (max === min) { max += 1; min -= 1; }
  const bruto = (max - min) / passos;
  const mag = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((p) => p >= bruto);
  const ini = Math.floor(min / passo) * passo;
  const fim = Math.ceil(max / passo) * passo;
  const marcas = [];
  for (let v = ini; v <= fim + passo / 2; v += passo) marcas.push(+v.toFixed(6));
  return [ini, fim, marcas];
}

/**
 * Um gráfico de linha. series: {t[], y[], min[]?, max[]?}; opcoes: {titulo, unidade, classe, degrau, casas}.
 * Devolve {el, mostra(i), esconde()} para sincronizar a mira entre gráficos.
 */
function grafico(serie, opcoes) {
  // Desenhado na largura real (cartão = tela - 66 px): o texto dos eixos fica do tamanho certo.
  const W = Math.round(Math.max(300, Math.min(660, document.documentElement.clientWidth - 66)));
  const H = Math.round(W < 480 ? 170 : 210), m = { e: 34, d: 8, c: 8, b: 22 };
  const { t, y } = serie;
  const valores = y.concat(serie.min || [], serie.max || []).filter((v) => v !== null && v !== undefined);
  const [y0, y1, marcasY] = escalaBonita(Math.min(...valores), Math.max(...valores));
  const tMax = Math.max(...t, 1);
  const passoMin = tMax > 1800 ? 10 : tMax > 600 ? 5 : tMax > 180 ? 2 : 0.5;
  const X = (v) => m.e + (v / tMax) * (W - m.e - m.d);
  const Y = (v) => m.c + (1 - (v - y0) / (y1 - y0 || 1)) * (H - m.c - m.b);

  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${opcoes.titulo} ao longo do treino` });
  const grade = s("g", { class: "grade" });
  const eixo = s("g", { class: "eixo" });
  for (const v of marcasY) {
    grade.append(s("line", { x1: m.e, x2: W - m.d, y1: Y(v), y2: Y(v) }));
    const txt = s("text", { x: m.e - 6, y: Y(v) + 4, "text-anchor": "end" });
    txt.textContent = num(v, opcoes.casas || 0);
    eixo.append(txt);
  }
  for (let mi = 0; mi * 60 <= tMax; mi += passoMin) {
    const txt = s("text", { x: X(mi * 60), y: H - 8, "text-anchor": "middle" });
    txt.textContent = `${num(mi, passoMin < 1 ? 1 : 0)} min`;
    eixo.append(txt);
  }
  svg.append(grade);

  // Faixa-alvo da etapa (degraus), atrás da linha.
  if (serie.min && serie.max) {
    let d = "";
    const topo = [], base = [];
    let anterior = -1;
    for (let i = 0; i < t.length; i++) {
      if (serie.min[i] === null || serie.max[i] === null) continue;
      if (anterior >= 0) {   // degrau: a faixa muda de uma vez na troca de etapa
        topo.push(`${X(t[i])},${Y(serie.max[anterior])}`);
        base.unshift(`${X(t[i])},${Y(serie.min[anterior])}`);
      }
      topo.push(`${X(t[i])},${Y(serie.max[i])}`);
      base.unshift(`${X(t[i])},${Y(serie.min[i])}`);
      anterior = i;
    }
    if (topo.length) d = `M${topo.join("L")}L${base.join("L")}Z`;
    svg.append(s("path", { d, class: "banda" }));
  }

  // Linha, com falhas onde não há leitura.
  let d = "", aberto = false;
  for (let i = 0; i < t.length; i++) {
    if (y[i] === null || y[i] === undefined) { aberto = false; continue; }
    if (opcoes.degrau && aberto && i > 0 && y[i - 1] !== null) d += `H${X(t[i])}V${Y(y[i])}`;
    else d += `${aberto ? "L" : "M"}${X(t[i])},${Y(y[i])}`;
    aberto = true;
  }
  // animar: a linha se desenha ao abrir (pathLength 1 para o traço tracejado de 0 a 1).
  svg.append(s("path", opcoes.animar ? { d, class: `${opcoes.classe} animar`, pathLength: 1 } : { d, class: opcoes.classe }), eixo);

  const mira = s("line", { class: "mira", y1: m.c, y2: H - m.b, visibility: "hidden" });
  const ponto = s("circle", { r: 5, class: "ponto", fill: `var(--serie-${opcoes.classe === "linha-vel" ? "vel" : "bpm"})`, visibility: "hidden" });
  svg.append(mira, ponto);

  const caixa = h("div", { class: "grafico" }, h("p", { class: "grafico-titulo" }, opcoes.titulo), svg);
  const dica = h("div", { class: "dica-grafico", hidden: true });
  caixa.append(dica);

  function mostra(i) {
    if (i < 0 || i >= t.length) return;
    const x = X(t[i]);
    mira.setAttribute("x1", x); mira.setAttribute("x2", x); mira.setAttribute("visibility", "visible");
    if (y[i] !== null && y[i] !== undefined) {
      ponto.setAttribute("cx", x); ponto.setAttribute("cy", Y(y[i])); ponto.setAttribute("visibility", "visible");
    } else ponto.setAttribute("visibility", "hidden");
    dica.replaceChildren(h("strong", {}, y[i] === null || y[i] === undefined ? "sem leitura" : `${num(y[i], opcoes.casas || 0)} ${opcoes.unidade}`),
      h("span", { class: "texto-2" }, `  ${mmss(t[i])}`),
      ...(serie.min && serie.min[i] !== null ? [h("div", { class: "texto-2" }, `faixa ${num(serie.min[i])}–${num(serie.max[i])}`)] : []));
    dica.hidden = false;
    const largura = caixa.clientWidth;
    const px = (x / W) * largura;
    dica.style.left = `${Math.min(Math.max(px + 10, 0), largura - dica.offsetWidth)}px`;
    dica.style.top = "24px";
  }
  function esconde() {
    mira.setAttribute("visibility", "hidden"); ponto.setAttribute("visibility", "hidden"); dica.hidden = true;
  }
  const indice = (ev) => {
    const r = svg.getBoundingClientRect();
    const tv = (((ev.clientX - r.left) / r.width) * W - m.e) / (W - m.e - m.d) * tMax;
    let melhor = 0;
    for (let i = 1; i < t.length; i++) if (Math.abs(t[i] - tv) < Math.abs(t[melhor] - tv)) melhor = i;
    return melhor;
  };
  const api_ = { el: caixa, mostra, esconde, aoPassar: null };
  svg.addEventListener("pointermove", (ev) => { const i = indice(ev); mostra(i); api_.aoPassar && api_.aoPassar(i); });
  svg.addEventListener("pointerleave", () => { esconde(); api_.aoPassar && api_.aoPassar(-1); });
  return api_;
}

function graficosSessao(serie) {
  if (!serie || !serie.t.length) return h("p", { class: "texto-2" }, "Sem série registrada.");
  const bpm = grafico({ t: serie.t, y: serie.bpm, min: serie.bpm_min, max: serie.bpm_max },
    { titulo: "Frequência cardíaca (BPM)", unidade: "BPM", classe: "linha-bpm", animar: true });
  const vel = grafico({ t: serie.t, y: serie.vel }, { titulo: "Velocidade do guia (km/h)", unidade: "km/h", classe: "linha-vel", degrau: true, casas: 1, animar: true });
  // A mira anda junto nos dois gráficos.
  bpm.aoPassar = (i) => (i < 0 ? vel.esconde() : vel.mostra(i));
  vel.aoPassar = (i) => (i < 0 ? bpm.esconde() : bpm.mostra(i));
  return h("section", { class: "cartao" },
    h("div", { class: "legenda" }, h("span", {}, h("i", { style: "background:var(--banda-zona)" }), "faixa-alvo da etapa")),
    bpm.el, vel.el);
}

// ---------------------------------------------------------------------------
// Novo treino
// ---------------------------------------------------------------------------
const ROTULO_CONFIRMACAO = {
  acompanhante: "Alguém acompanha ao lado da esteira",
  botao_parada: "O botão de parada da esteira está ao alcance",
  clipe: "A chave de segurança (clipe) está presa na roupa de quem corre",
};

const ORDEM_TREINOS = ["validacao", "recuperacao", "continuo", "progressivo", "hiit", "teste_1min", "teste_5min", "teste_10min"];
const DESCRICAO_TREINO = {
  validacao: "Sobe até a zona 3 e volta. Comece por este.",
  recuperacao: "Leve e contínuo, na zona 1. Para o dia seguinte a um treino forte.",
  continuo: "20 min em ritmo constante na zona 3, com aquecimento e desaquecimento.",
  progressivo: "Sobe zona a zona até a 4, com etapas longas.",
  hiit: "6 tiros de 1 min na zona 4, com 1 min e meio de recuperação entre eles.",
  teste_1min: "3 etapas de 20 s, só para testar o fluxo do app e do painel.",
  teste_5min: "Treino curto de 5 min, para testar o app.",
  teste_10min: "Treino de 10 min, com uma etapa na zona 4, para testar o app.",
};

// Cartões de treino; os personalizados (teste) ganham um subtítulo próprio.
function cartoesTreino(radios) {
  const cartoes = [];
  let subtituloPosto = false;
  for (const [t, el] of radios) {
    if (t.personalizado && !subtituloPosto) {
      cartoes.push(h("p", { class: "grupo-treino" }, "Treinos personalizados (teste)"));
      subtituloPosto = true;
    }
    cartoes.push(h("label", { class: "opcao-treino" }, el, h("span", {},
      h("strong", {}, TREINOS[t.id] || t.id), h("span", { class: "texto-2 pequeno" }, ` · ${Math.round(t.duracao_s / 60)} min · até zona ${t.zona_max}`),
      h("span", { class: "dica" }, DESCRICAO_TREINO[t.id] || ""),
      perfilTreino(t.perfil))));
  }
  return cartoes;
}

async function telaTreino() {
  const codigo = codigoAtual();
  const [treinos, atual] = await Promise.all([api("GET", "/api/treinos"), sessaoAtual()]);
  if (atual && atual.sessao_ativa) {
    return atual.propria
      ? h("div", {}, h("h1", {}, "Seu treino já está em andamento"), h("a", { href: "#/aovivo", class: "botao primario largo" }, "Acompanhar ao vivo"))
      : h("div", {}, h("h1", {}, "Esteira em uso"), h("p", {}, "Outro participante está treinando agora. Espere terminar para começar o seu."),
        h("a", { href: "#/", class: "botao" }, "Voltar ao início"));
  }

  const ordenados = [...treinos].sort((a, b) => ORDEM_TREINOS.indexOf(a.id) - ORDEM_TREINOS.indexOf(b.id));
  const radiosTreino = ordenados.map((t) => [t, h("input", { type: "radio", name: "treino", value: t.id, checked: t.id === "validacao" })]);
  const treinoEscolhido = () => (radiosTreino.find(([, el]) => el.checked) || radiosTreino[0])[0].id;
  const fc = h("input", { id: "fc", type: "number", inputmode: "numeric", min: 35, max: 110, placeholder: "a do perfil" });
  const escala = h("select", { id: "escala" }, h("option", { value: "1" }, "completo"), h("option", { value: "0.25" }, "1/4 do tempo"), h("option", { value: "0.1", selected: true }, "1/10 do tempo"));
  const modo = { real: h("input", { type: "radio", name: "modo", value: "real", checked: true }), ensaio: h("input", { type: "radio", name: "modo", value: "ensaio" }) };
  const confirmacoes = Object.fromEntries(Object.keys(ROTULO_CONFIRMACAO).map((k) => [k, h("input", { type: "checkbox", name: k })]));
  const areaPlano = h("div", {}, h("p", { class: "carregando" }, "Calculando o plano…"));
  const areaChecagem = h("div");
  const aviso = h("div");
  const botaoChecar = h("button", { type: "button", class: "largo" }, "Checar equipamento");
  const botaoIniciar = h("button", { type: "button", class: "primario largo" }, "Iniciar treino");
  const dicaIniciar = h("p", { class: "pequeno texto-2", style: "text-align:center" });
  let checagemOk = false;
  const ehEnsaio = () => modo.ensaio.checked;

  const passoEquipamento = h("section", { class: "cartao" },
    tituloPasso(3, "Cheque o equipamento"),
    h("p", { class: "pequeno texto-2" }, "Painel ligado e no Wi-Fi (ponto do MQTT verde) e braçadeira no braço de quem vai correr, parado por 20 s."),
    botaoChecar, areaChecagem);
  const passoSeguranca = h("section", { class: "cartao" },
    tituloPasso(4, "Segurança"),
    Object.entries(confirmacoes).map(([k, el]) => h("label", { class: "marcar" }, el, h("span", {}, ROTULO_CONFIRMACAO[k]))),
    h("p", { class: "pequeno texto-2" }, "A velocidade da esteira é ajustada à mão, seguindo o painel. Se o painel mostrar “FC ALTA”, ou se houver tontura, dor no peito ou falta de ar fora do normal, reduza na hora."));
  const passoEnsaio = h("section", { class: "cartao", hidden: true },
    tituloPasso(3, "Ensaio"),
    h("p", { class: "aviso" }, "Um usuário simulado treina em tempo real, sem esteira, painel nem ThingsBoard. Não entra no histórico."),
    h("label", { for: "escala" }, "Duração"), escala);

  function atualizaBotao() {
    const confirmado = Object.values(confirmacoes).every((c) => c.checked);
    botaoIniciar.disabled = !ehEnsaio() && !(checagemOk && confirmado);
    passoEquipamento.hidden = passoSeguranca.hidden = ehEnsaio();
    passoEnsaio.hidden = !ehEnsaio();
    botaoIniciar.textContent = ehEnsaio() ? "Iniciar ensaio" : "Iniciar treino";
    dicaIniciar.textContent = ehEnsaio() ? "" : !checagemOk ? "Falta a checagem do equipamento (passo 3)." : !confirmado ? "Faltam as confirmações de segurança (passo 4)." : "";
  }

  let pedidoPlano = 0;   // trocas rápidas de treino: só a resposta do último pedido aparece
  async function atualizaPlano() {
    const meu = ++pedidoPlano;
    const p = new URLSearchParams({ voluntario: codigo, treino: treinoEscolhido() });
    if (fc.value) p.set("fc_repouso", fc.value);
    areaPlano.replaceChildren(h("p", { class: "carregando" }, "Calculando o plano…"));
    try {
      const plano = await api("GET", `/api/plano?${p}`);
      if (meu !== pedidoPlano) return;
      areaPlano.replaceChildren(
        h("p", {}, `${duracaoTexto(plano.duracao_s)} · FC máx. estimada ${plano.fc_max} BPM · alerta acima de ${plano.limite_alerta} BPM`),
        graficoPlano(plano.etapas, (v) => num(v, 1)),
        h("p", { class: "legenda-zonas", "aria-hidden": "true" }, "km/h por etapa; cor = zona:", legendaZonas()),
        h("div", { class: "tabela-rolagem" }, h("table", {},
          h("thead", {}, h("tr", {}, h("th", {}, "Etapa"), h("th", { class: "num" }, "km/h"), h("th", { class: "num" }, "Tempo"), h("th", { class: "num" }, "BPM alvo"))),
          h("tbody", {}, plano.etapas.map((e) => h("tr", {}, h("td", {}, e.nome), h("td", { class: "num" }, num(e.vel, 1)),
            h("td", { class: "num" }, mmss(e.dur)), h("td", { class: "num" }, `${e.bpm_min}–${e.bpm_max}`)))))),
        h("p", { class: "pequeno texto-2" }, "O guia muda as velocidades durante o treino, conforme a FC medida."));
    } catch (erro) { if (meu === pedidoPlano) areaPlano.replaceChildren(caixaErro(erro)); }
  }

  botaoChecar.addEventListener("click", async () => {
    checagemOk = false; atualizaBotao();
    botaoChecar.disabled = true;
    areaChecagem.replaceChildren(h("div", { class: "checando", role: "status" }, radarChecagem(),
      h("p", {}, "Checando painel, braçadeira e ThingsBoard pela nuvem…")));
    try {
      const r = await api("GET", `/api/checagem?${new URLSearchParams({ voluntario: codigo })}`);
      checagemOk = r.pode_iniciar;
      areaChecagem.replaceChildren(listaChecagem(r.itens),
        h("p", { class: r.pode_iniciar ? "ok-caixa" : "erro-caixa", role: "status" }, r.pode_iniciar ? "Tudo certo. A checagem vale por 2 minutos." : "Corrija os itens com falha e cheque de novo."));
    } catch (erro) { areaChecagem.replaceChildren(caixaErro(erro)); }
    botaoChecar.disabled = false;
    atualizaBotao();
  });

  botaoIniciar.addEventListener("click", async () => {
    aviso.replaceChildren();
    botaoIniciar.disabled = true;
    botaoIniciar.textContent = "Iniciando…";
    const corpo = {
      voluntario: codigo, treino: treinoEscolhido(),
      fc_repouso: fc.value ? Number(fc.value) : null,
      ensaio: ehEnsaio(), escala: ehEnsaio() ? Number(escala.value) : 1,
      confirmacoes: Object.fromEntries(Object.entries(confirmacoes).map(([k, c]) => [k, c.checked])),
    };
    try {
      await api("POST", "/api/sessoes", corpo);
      navega("#/aovivo");
    } catch (erro) {
      aviso.replaceChildren(caixaErro(erro));
      atualizaBotao();
    }
  });

  for (const [, el] of radiosTreino) el.addEventListener("change", atualizaPlano);
  fc.addEventListener("change", atualizaPlano);
  for (const el of [...Object.values(modo), ...Object.values(confirmacoes)]) el.addEventListener("change", atualizaBotao);
  atualizaPlano();
  atualizaBotao();

  return h("div", {},
    h("h1", {}, "Novo treino"),
    h("section", { class: "cartao" },
      tituloPasso(1, "Escolha o treino"),
      h("div", { class: "opcoes-treino", role: "radiogroup", "aria-label": "Treino" }, cartoesTreino(radiosTreino)),
      h("p", { class: "legenda-zonas", "aria-hidden": "true" }, "Barras: etapas, altura e cor pela zona:", legendaZonas()),
      h("label", {}, "Onde"),
      h("div", { class: "opcoes", role: "radiogroup", "aria-label": "Modo" }, h("label", {}, modo.real, "Na esteira"), h("label", {}, modo.ensaio, "Ensaio simulado")),
      h("details", { class: "ajuste" },
        h("summary", {}, "Ajustar a FC de repouso de hoje"),
        h("label", { for: "fc" }, "FC de repouso hoje", h("span", { class: "dica" }, "opcional: medida sentado por 3 min; sem ela, vale a do perfil")), fc)),
    h("section", { class: "cartao" }, tituloPasso(2, "Confira o plano"), areaPlano),
    passoEquipamento, passoSeguranca, passoEnsaio,
    aviso, botaoIniciar, dicaIniciar);
}

function listaChecagem(itens) {
  const ICONES = { ok: ["✓", "bom", "ok"], aviso: ["!", "atencao", "aviso"], falha: ["✕", "critico", "falha"] };
  return h("ul", { class: "lista checagem" }, itens.map((i, n) => {
    const [icone, classe, texto] = ICONES[i.estado] || ["?", "", i.estado];
    return h("li", { style: `--i:${n}` }, h("span", { class: `estado ${classe}` }, h("span", { "aria-hidden": "true" }, icone), texto), h("span", {}, i.texto));
  }));
}

// ---------------------------------------------------------------------------
// Ao vivo
// ---------------------------------------------------------------------------
async function telaAoVivo() {
  const raiz = h("div", { class: "ao-vivo" });
  const historicoBpm = { t: [], y: [], min: [], max: [] };
  let ultimo = null, recebidoEm = 0, timer = null, relogio = null, travaTela = null, sessaoVista = null, alertaAntes = false;
  let encerrada = false;
  // Registrada antes do primeiro await: se a pessoa sair enquanto carrega, nada fica rodando.
  limpezaTela = () => {
    encerrada = true;
    clearInterval(timer); clearInterval(relogio);
    document.removeEventListener("visibilitychange", aoVoltar);
    if (travaTela) travaTela.release().catch(() => {});
    travaTela = null;
  };

  async function pedeTelaLigada() {
    try {
      if (encerrada || !("wakeLock" in navigator) || travaTela) return;
      const trava = await navigator.wakeLock.request("screen");
      if (encerrada) trava.release().catch(() => {}); else travaTela = trava;
    } catch { /* sem suporte */ }
  }
  const aoVoltar = () => { if (document.visibilityState === "visible") { travaTela = null; pedeTelaLigada(); consulta(); } };
  document.addEventListener("visibilitychange", aoVoltar);

  async function consulta() {
    if (encerrada) return;
    try {
      const e = await sessaoAtual();
      ultimo = e; recebidoEm = Date.now();
      raiz.querySelector(".erro-conexao")?.remove();   // o redesenho pode ser pulado
      if (e && !e.propria) { desenha(); return; }
      if (e && e.sessao !== sessaoVista) { sessaoVista = e.sessao; historicoBpm.t.length = historicoBpm.y.length = historicoBpm.min.length = historicoBpm.max.length = 0; }
      if (e && e.t !== undefined && e.etapa && (historicoBpm.t.at(-1) ?? -1) < e.t) {
        historicoBpm.t.push(e.t); historicoBpm.y.push(e.bpm); historicoBpm.min.push(e.etapa.bpm_min); historicoBpm.max.push(e.etapa.bpm_max);
      }
      desenha();
      if (e && e.sessao_ativa) pedeTelaLigada();
    } catch (erro) {
      raiz.querySelector(".erro-conexao")?.remove();
      raiz.prepend(h("div", { class: "erro-caixa erro-conexao", role: "alert" }, erro.message));
    }
  }

  let desenhado = null;
  function desenha() {
    const e = ultimo;
    // Sessão parada não muda: redesenhar a cada 2 s só repetiria as animações.
    const chave = JSON.stringify(e, (k, v) => (k === "progresso_atraso_s" ? undefined : v));   // este cresce sozinho
    if (!(e && e.sessao_ativa) && chave === desenhado) return;
    desenhado = chave;
    if (!e) {
      raiz.replaceChildren(h("h1", {}, "Nenhum treino"), h("p", {}, "Você não tem treino em andamento nem recente."), h("a", { href: "#/treino", class: "botao primario largo" }, "Começar um treino"));
      return;
    }
    if (!e.propria) {
      raiz.replaceChildren(h("h1", {}, "Esteira em uso"), h("p", {}, "Outro participante está treinando agora. Espere terminar para começar o seu."), h("a", { href: "#/", class: "botao" }, "Voltar ao início"));
      return;
    }
    const decorrido = (Date.now() - recebidoEm) / 1000;
    const ativa = e.sessao_ativa;
    const filhos = [];
    filhos.push(h("p", { class: "texto-2 pequeno" }, `${TREINOS[e.treino] || e.treino || ""}${e.ensaio ? " · ENSAIO (simulado)" : ""}`));
    filhos.push(linhaFases(e.fase));

    if (e.fase === "guia" && e.etapa) {
      const alertaAgora = Boolean(e.alerta_local || e.alerta_guia);
      if (alertaAgora) {
        filhos.push(h("div", { class: "alerta-forte", role: "alert" }, e.alerta_local ? "FC ALTA: REDUZA O RITMO" : "ALERTA: RECUPERAÇÃO IMEDIATA"));
        if (!alertaAntes && navigator.vibrate) navigator.vibrate([300, 150, 300]);
      }
      alertaAntes = alertaAgora;
      if (!e.painel_online) {
        filhos.push(h("div", { class: "erro-caixa", role: "alert" }, h("strong", {}, `Painel sem conexão há ${num((e.painel_ultimo_s ?? 0) + (ativa ? decorrido : 0))} s.`),
          " Sem leitura de BPM, o guia não ajusta a velocidade. Confira o Wi-Fi do painel (ponto do MQTT verde)."));
      }
      const sit = SITUACOES[e.situacao] || SITUACOES.sem_leitura;
      const restante = Math.max(0, (e.etapa.restante_s ?? 0) - (ativa ? decorrido : 0));
      // Coletas antigas não mandam dur_s: o anel fica só com o texto.
      const fracao = e.etapa.dur_s ? restante / e.etapa.dur_s : null;
      filhos.push(
        h("div", { class: "barra-etapas", role: "img", "aria-label": `Etapa ${e.etapa.i} de ${e.etapa.n}` },
          Array.from({ length: e.etapa.n }, (_, k) => k + 1 === e.etapa.i
            ? h("span", { class: "atual", style: `animation-delay:${faseContinua(2.4)}` })
            : h("span", { class: k + 1 < e.etapa.i ? "feita" : "" }))),
        h("div", { class: "principal" },
          h("div", { class: "bloco cartao-vel" },
            h("div", {},
              h("div", { class: "etapa-nome" }, `${e.etapa.i}/${e.etapa.n} · ${e.etapa.nome}`),
              h("div", { class: "velocidade" }, num(e.etapa.vel, 1), h("small", {}, " km/h")),
              h("div", { class: "so-leitor restam" }, `restam ${mmss(restante)}`)),
            h("div", { class: "anel-caixa" }, anelEtapa(fracao, mmss(restante)), h("span", { class: "texto-2 pequeno", "aria-hidden": "true" }, "restam"))),
          h("div", { class: "bloco" },
            h("div", { class: "rotulo" }, "Frequência cardíaca"),
            h("div", { class: "bpm-linha" }, coracao(e.bpm),
              h("div", { class: "bpm" }, e.bpm ? num(e.bpm) : "–", h("span", { class: "unidade" }, " BPM"))),
            medidorZona(e.bpm, e.etapa.bpm_min, e.etapa.bpm_max, sit.classe),
            h("div", { class: "texto-2 pequeno" }, `alvo ${e.etapa.bpm_min}–${e.etapa.bpm_max} BPM`),
            h("div", { style: "margin-top:6px" }, rotuloEstado(sit)))),
        h("div", { class: "blocos", style: "margin-top:8px" },
          bloco("Tempo", mmss((e.t ?? 0) + (ativa ? decorrido : 0)), "", "relogio"),
          bloco("Cadência", e.spm ? num(e.spm) : "–", "passos/min", "passos")));
      if (e.ultimo_evento) filhos.push(h("p", { class: "pequeno" }, h("strong", {}, "Guia: "), e.ultimo_evento));
      if (historicoBpm.t.length > 2) {
        filhos.push(h("section", { class: "cartao" }, grafico(historicoBpm, { titulo: "Frequência cardíaca (BPM)", unidade: "BPM", classe: "linha-bpm" }).el));
      }
    } else if (ativa) {
      const textos = { preparando: "Preparando a sessão…", gravando_serial: "Ligando a gravação do painel (cerca de 20 s)…", guia: "O guia está começando…",
        exportando: "Treino terminado. Exportando os dados do ThingsBoard…", tratando: "Tratando os dados da sessão…" };
      filhos.push(h("div", { class: "cartao checando", role: "status" }, radarChecagem(), h("p", {}, textos[e.fase] || "Em andamento…")));
    }

    if (!ativa) {
      if (e.fase === "concluida") {
        filhos.push(h("section", { class: "cartao concluido", role: "status" }, checkAnimado(),
          h("h2", {}, e.ensaio ? "Ensaio concluído" : "Treino concluído"),
          h("p", { class: "texto-2" }, e.ensaio ? "Ensaios simulados não entram no histórico." : "Os dados foram salvos no seu histórico.")));
        if (!e.ensaio && e.sessao) {
          filhos.push(h("a", { class: "botao primario largo", href: `#/sessao/${encodeURIComponent(e.sessao)}` }, "Ver o resultado"));
        }
      } else if (e.fase === "cancelada") {
        filhos.push(h("div", { class: "aviso" }, "Sessão cancelada antes de o treino começar."));
      } else {
        filhos.push(h("div", { class: "erro-caixa", role: "alert" }, h("strong", {}, "A sessão terminou com erro. "), e.mensagem || ""));
      }
      filhos.push(h("div", { class: "acoes" }, h("a", { href: "#/treino", class: "botao" }, "Novo treino"), h("a", { href: "#/historico", class: "botao" }, "Histórico")));
    }
    if (e.avisos && e.avisos.length) filhos.push(h("div", { class: "aviso" }, h("ul", {}, e.avisos.map((a) => h("li", {}, a)))));

    if (ativa) {
      filhos.push(h("button", {
        class: "perigo largo", style: "margin-top:12px", disabled: e.parada_pedida || ["exportando", "tratando"].includes(e.fase),
        onclick: async (ev) => {
          if (!confirm("Encerrar o treino agora? O que já foi registrado é salvo.")) return;
          ev.currentTarget.disabled = true;
          try { await api("POST", "/api/sessoes/atual/encerrar", { codigo: codigoAtual() }); consulta(); } catch (erro) { alert(erro.message); }
        },
      }, e.parada_pedida ? "Encerrando…" : "Encerrar treino"));
    }
    const aberto = raiz.querySelector("details.console")?.open || (!ativa && e.fase === "erro");
    if (e.console && e.console.length) {
      filhos.push(h("details", { class: "console cartao", open: aberto }, h("summary", {}, "Saída da coleta"), h("pre", {}, e.console.join("\n"))));
    }
    raiz.replaceChildren(...filhos);
  }

  await consulta();
  if (encerrada) return raiz;
  timer = setInterval(consulta, 2000);
  relogio = setInterval(() => { if (ultimo && ultimo.sessao_ativa && ultimo.fase === "guia") atualizaRelogios(); }, 1000);
  // Entre consultas, só os relógios andam (sem redesenhar a tela toda).
  function atualizaRelogios() {
    const decorrido = (Date.now() - recebidoEm) / 1000;
    const e = ultimo;
    if (!e.etapa) return;
    const restante = Math.max(0, (e.etapa.restante_s ?? 0) - decorrido);
    const texto = raiz.querySelector(".principal .restam");
    if (texto) texto.textContent = `restam ${mmss(restante)}`;
    const anel = raiz.querySelector(".principal .anel-etapa");
    if (anel) atualizaAnel(anel, e.etapa.dur_s ? restante / e.etapa.dur_s : null, mmss(restante));
  }
  return raiz;
}

function linhaFases(fase) {
  const ordem = FASES.map(([k]) => k);
  // gravando_serial só existe em coletas iniciadas pelo terminal com o painel no USB.
  const atual = ordem.indexOf(fase === "gravando_serial" ? "preparando" : fase);
  return h("ol", { class: "fases", "aria-label": "Fases da sessão" }, FASES.map(([k, rotulo], i) =>
    h("li", { class: i < atual ? "feita" : i === atual ? "atual" : "", "aria-current": i === atual ? "step" : null }, rotulo)));
}

// ---------------------------------------------------------------------------
window.addEventListener("hashchange", rota);
window.addEventListener("DOMContentLoaded", () => {
  rota();
  setInterval(() => { if (!location.hash.startsWith("#/aovivo")) atualizaFaixaSessao(); }, 10000);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
});
