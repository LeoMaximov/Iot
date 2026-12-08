"""Servidor do aplicativo GCP-Esteira: API e telas, no notebook ligado ao painel.

O contrato das rotas está em docs/app_api.md. O servidor só orquestra: o cadastro
é tools/voluntarios.py, a checagem é tools/teste_esteira.py e cada treino é um
processo filho tools/coletar_sessao.py, que grava o estado em arquivos lidos aqui.

As credenciais do ThingsBoard (TB_URL, TB_USUARIO, TB_SENHA) vêm do terminal que
inicia o servidor, como na coleta pelo terminal. Ensaios não precisam delas.

Uso:
  python app/servidor.py                  # http://127.0.0.1:8000 (o Tailscale Funnel publica)
  python app/servidor.py --rede           # também pelo IP do notebook no hotspot
  python app/servidor.py --raiz C:/tmp/x  # outra pasta de dados (testes)
"""

import argparse
import csv
import io
import json
import math
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import zipfile
from datetime import datetime
from pathlib import Path
from typing import Literal, Optional

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "tools"))
sys.path.insert(0, str(RAIZ / "guia"))

from fastapi import FastAPI, Request, Response  # noqa: E402
from fastapi.exceptions import RequestValidationError  # noqa: E402
from fastapi.responses import JSONResponse  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402
from pydantic import BaseModel, Field  # noqa: E402
from starlette.exceptions import HTTPException as StarletteHTTPException  # noqa: E402

import teste_esteira  # noqa: E402
import voluntarios as cadastro  # noqa: E402
from nucleo import LIMITE_SEGURANCA, TREINOS, TREINOS_PERSONALIZADOS, ModeloFC, Perfil, gerar_plano  # noqa: E402

PASTA_WEB = Path(__file__).resolve().parent / "web"
mimetypes.add_type("application/manifest+json", ".webmanifest")
COLETA = RAIZ / "tools" / "coletar_sessao.py"

CODIGO = re.compile(r"^V\d{2,3}$")
# O nome do treino pode ter dígitos e "_" (teste_5min, teste_10min).
SESSAO = re.compile(r"^\d{8}_\d{6}_(V\d{2,3})_[a-z][a-z0-9_]*$")
FASES_FINAIS = ("concluida", "cancelada", "erro")
VALIDADE_CHECAGEM_S = 120   # uma checagem aprovada vale para iniciar por 2 min
MAX_PONTOS_SERIE = 1200
LINHAS_CONSOLE = 20
PROGRESSO_ATRASADO_S = 5    # o guia grava a cada segundo; mais que isto é atraso


class ErroApi(Exception):
    """Erro com o formato do contrato: {"erro": código, "mensagem": texto para a tela}."""

    def __init__(self, status, codigo, mensagem, **extra):
        super().__init__(mensagem)
        self.status, self.codigo, self.mensagem, self.extra = status, codigo, mensagem, extra


# ---------------------------------------------------------------------------
# Corpos das requisições
# ---------------------------------------------------------------------------
class Entrada(BaseModel):
    codigo: str = Field(max_length=8)


class NovoVoluntario(BaseModel):
    idade: int
    sexo: Literal["M", "F"]
    peso_kg: float
    altura_cm: float
    fc_repouso: float
    vel_max: float = 12.0
    consentimento: bool = False


class MudancaVoluntario(BaseModel):
    peso_kg: Optional[float] = None
    fc_repouso: Optional[float] = None
    vel_max: Optional[float] = None


class Confirmacoes(BaseModel):
    acompanhante: bool = False
    botao_parada: bool = False
    clipe: bool = False


class NovaSessao(BaseModel):
    voluntario: str = Field(max_length=8)
    treino: str = Field(max_length=20)
    fc_repouso: Optional[float] = None
    nota: str = Field(default="", max_length=200)
    ensaio: bool = False
    escala: float = Field(default=1.0, ge=0.05, le=1.0)
    confirmacoes: Confirmacoes = Confirmacoes()


class ConfirmaExclusao(BaseModel):
    confirmar: str = Field(max_length=8)


# ---------------------------------------------------------------------------
# Utilidades
# ---------------------------------------------------------------------------
def processo_vivo(pid, iniciado_em=None):
    """O processo existe, não terminou e é o mesmo que gravou a trava?

    iniciado_em (epoch) é o instante em que o servidor criou a coleta. Depois de um
    reboot o PID pode ter sido herdado por outro programa: se o processo atual foi
    criado longe desse instante, não é a coleta. (No Windows, os.kill(pid, 0) MATA.)
    """
    if not pid:
        return False
    if os.name == "nt":
        import ctypes
        from ctypes import wintypes
        kernel32 = ctypes.windll.kernel32
        alca = kernel32.OpenProcess(0x1000, False, int(pid))   # PROCESS_QUERY_LIMITED_INFORMATION
        if not alca:
            return False
        try:
            codigo = wintypes.DWORD()
            if not kernel32.GetExitCodeProcess(alca, ctypes.byref(codigo)) or codigo.value != 259:
                return False   # 259 = STILL_ACTIVE
            if iniciado_em is None:
                return True
            criacao, fim_, nucleo, usuario = (wintypes.FILETIME() for _ in range(4))
            if not kernel32.GetProcessTimes(alca, ctypes.byref(criacao), ctypes.byref(fim_),
                                            ctypes.byref(nucleo), ctypes.byref(usuario)):
                return True
            criado = ((criacao.dwHighDateTime << 32) | criacao.dwLowDateTime) / 1e7 - 11644473600
            return abs(criado - float(iniciado_em)) < 60
        finally:
            kernel32.CloseHandle(alca)
    try:
        os.kill(int(pid), 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def le_json(caminho):
    """Conteúdo do JSON, ou None se não existe, está sendo trocado ou está incompleto."""
    try:
        return json.loads(Path(caminho).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def ultimas_linhas(caminho, n=LINHAS_CONSOLE, bytes_max=64_000):
    try:
        with open(caminho, "rb") as f:
            f.seek(0, os.SEEK_END)
            tamanho = f.tell()
            f.seek(max(0, tamanho - bytes_max))
            texto = f.read().decode("utf-8", errors="replace")
    except OSError:
        return []
    linhas = [l.rstrip() for l in texto.splitlines() if l.strip()]
    return linhas[-n:]


def numero(texto):
    """Float de uma célula de CSV, ou None (vazio, NaN, texto)."""
    try:
        valor = float(texto)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(valor) else valor


def le_csv(caminho):
    try:
        with open(caminho, newline="", encoding="utf-8") as f:
            return list(csv.DictReader(f))
    except OSError:
        return []


def versao_codigo():
    try:
        return subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=RAIZ, capture_output=True,
                              text=True, timeout=5).stdout.strip() or None
    except (OSError, subprocess.SubprocessError):
        return None


CAMPOS_PERFIL = ("id", "idade", "sexo", "peso_kg", "altura_cm", "fc_repouso", "vel_max", "consentimento")


def perfil_completo(v):
    """O cadastro do próprio participante, com FC máxima e zonas calculadas como no guia."""
    p = Perfil(v["idade"], v["fc_repouso"], v["sexo"], v["peso_kg"], v["altura_cm"], v["vel_max"])
    return {**{k: v[k] for k in CAMPOS_PERFIL}, "fc_max": round(p.fc_max),
            "limite_alerta": round(LIMITE_SEGURANCA * p.fc_max),
            "zonas": [{"zona": k, "bpm_min": round(p.zona(k)[0]), "bpm_max": round(p.zona(k)[1])}
                      for k in range(1, 6)]}


# ---------------------------------------------------------------------------
# Estado do servidor
# ---------------------------------------------------------------------------
class Servidor:
    def __init__(self, raiz):
        self.raiz = Path(raiz)
        self.raiz.mkdir(parents=True, exist_ok=True)
        self.arquivo_estado = self.raiz / ".sessao_atual.json"
        self.arquivo_trava = self.raiz / ".trava"
        self.arquivo_parar = self.raiz / ".parar"
        self.arquivo_progresso = self.raiz / ".progresso.json"
        self.arquivo_console = self.raiz / ".console_coleta.log"
        self.trava_cadastro = threading.Lock()
        self.trava_sessao = threading.Lock()
        self.trava_checagem = threading.Lock()
        self.processo = None
        self.ultima_checagem = None
        self._modelo = None
        self.versao = versao_codigo()

    @property
    def modelo(self):
        if self._modelo is None:
            self._modelo = ModeloFC()
        return self._modelo

    # --- cadastro -----------------------------------------------------------
    def voluntario(self, codigo):
        """Registro do código, ou 404 (também para códigos fora do padrão)."""
        codigo = (codigo or "").strip().upper()
        v = cadastro.carrega(self.raiz).get(codigo) if CODIGO.match(codigo) else None
        if v is None:
            raise ErroApi(404, "codigo_inexistente", f"O código {codigo or '(vazio)'} não está cadastrado.")
        return v

    def voluntario_utilizavel(self, codigo):
        v = self.voluntario(codigo)
        problemas = cadastro.valida(v)
        if problemas:
            raise ErroApi(422, "cadastro_invalido", f"O cadastro de {v['id']} precisa de correção: "
                          + "; ".join(problemas), problemas=problemas)
        return v

    # --- sessão -------------------------------------------------------------
    def sessao_ativa(self):
        """Há uma coleta rodando? Limpa a trava de uma coleta que já terminou."""
        if self.processo is not None:
            if self.processo.poll() is None:
                return True
            self.processo = None
        trava = le_json(self.arquivo_trava)
        estado = le_json(self.arquivo_estado) or {}
        if (trava and estado.get("fase") not in FASES_FINAIS
                and processo_vivo(trava.get("pid"), trava.get("inicio_epoch"))):
            return True   # coleta iniciada por um servidor anterior, ainda rodando
        self.arquivo_trava.unlink(missing_ok=True)
        return False

    def estado_atual(self, codigo=None):
        """Estado da última sessão. Só o próprio participante (pelo código) vê os detalhes;
        para os outros, só se a esteira está em uso."""
        estado = le_json(self.arquivo_estado)
        if estado is None:
            return None
        ativa = self.sessao_ativa()
        if (codigo or "").strip().upper() != (estado.get("voluntario") or ""):
            return {"sessao_ativa": ativa, "propria": False} if ativa else None
        if not ativa and estado.get("fase") not in FASES_FINAIS:
            estado["fase"] = "erro"
            estado["mensagem"] = estado.get("mensagem") or "a coleta parou sem concluir; veja o console"
        resposta = {
            "propria": True,
            "sessao": estado.get("sessao"),
            "fase": estado.get("fase"),
            "voluntario": estado.get("voluntario"),
            "treino": estado.get("treino"),
            "ensaio": estado.get("ensaio", False),
            "inicio": estado.get("inicio"),
            "sessao_ativa": ativa,
            "parada_pedida": ativa and self.arquivo_parar.exists(),
            "mensagem": estado.get("mensagem"),
            "avisos": estado.get("avisos", []),
        }
        progresso = le_json(self.arquivo_progresso)
        if progresso:
            atraso = max(0.0, time.time() - progresso.get("atualizado_ms", 0) / 1000)
            for chave in ("t", "etapa", "bpm", "spm", "situacao", "alerta_guia", "alerta_local",
                          "painel_online", "painel_ultimo_s", "ultimo_evento"):
                resposta[chave] = progresso.get(chave)
            if resposta["fase"] == "guia" and atraso > PROGRESSO_ATRASADO_S:
                # O guia parou de escrever: a idade da telemetria cresce com o atraso.
                ultimo = progresso.get("painel_ultimo_s")
                resposta["painel_ultimo_s"] = round((ultimo or 0) + atraso, 1)
                resposta["painel_online"] = False
                resposta["alerta_local"] = False
            resposta["progresso_atraso_s"] = round(atraso, 1)
        resposta["console"] = ultimas_linhas(self.arquivo_console)
        return resposta

    def checa(self, codigo):
        """Roda as verificações do teste na esteira e guarda o resultado.

        O painel não precisa estar no USB: braçadeira e contato vêm da telemetria do ThingsBoard.
        """
        if not self.trava_checagem.acquire(blocking=False):
            raise ErroApi(409, "checagem_em_andamento", "Já há uma checagem em andamento; aguarde.")
        try:
            itens, _ = teste_esteira.checagem(codigo, None, self.raiz, tentativas_tb=3)
        finally:
            self.trava_checagem.release()
        pode = teste_esteira.passou(itens)
        self.ultima_checagem = {"voluntario": codigo, "quando": time.monotonic(),
                                "pode_iniciar": pode}
        return {"itens": itens, "pode_iniciar": pode}

    def checagem_recente_ok(self, codigo):
        c = self.ultima_checagem
        return bool(c and c["voluntario"] == codigo and c["pode_iniciar"]
                    and time.monotonic() - c["quando"] < VALIDADE_CHECAGEM_S)

    def inicia(self, pedido: NovaSessao):
        if self.sessao_ativa():
            raise ErroApi(409, "sessao_ativa", "Já há um treino em andamento. Encerre-o antes de iniciar outro.")
        v = self.voluntario_utilizavel(pedido.voluntario)
        if pedido.treino not in TREINOS:
            raise ErroApi(422, "treino_invalido", f"Treino desconhecido: {pedido.treino}.")
        if pedido.fc_repouso is not None and not 35 <= pedido.fc_repouso <= 110:
            raise ErroApi(422, "fc_repouso_invalida", "A FC de repouso deve estar entre 35 e 110 BPM.")
        if not pedido.ensaio:
            faltando = [nome for nome, ok in pedido.confirmacoes.model_dump().items() if not ok]
            if faltando:
                raise ErroApi(422, "confirmacao_faltando", "Confirme os itens de segurança antes de "
                              "iniciar.", faltando=faltando)
            if not self.checagem_recente_ok(v["id"]):
                resultado = self.checa(v["id"])
                if not resultado["pode_iniciar"]:
                    raise ErroApi(422, "checagem_falhou", "A checagem falhou; corrija os itens e tente "
                                  "de novo.", itens=resultado["itens"])

        for arquivo in (self.arquivo_parar, self.arquivo_progresso, self.arquivo_estado):
            arquivo.unlink(missing_ok=True)
        comando = [sys.executable, str(COLETA), "--voluntario", v["id"], "--treino", pedido.treino,
                   "--raiz", str(self.raiz), "--estado", str(self.arquivo_estado),
                   "--parar-se-existir", str(self.arquivo_parar),
                   "--progresso", str(self.arquivo_progresso),
                   "--escala", str(pedido.escala),
                   "--nota", ("app; " + pedido.nota.strip()).strip("; ")]
        if pedido.fc_repouso is not None:
            comando += ["--fc-repouso", str(pedido.fc_repouso)]
        if pedido.ensaio:
            comando += ["--ensaio"]
        ambiente = {**os.environ, "PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8"}
        with open(self.arquivo_console, "wb") as console:
            self.processo = subprocess.Popen(comando, stdout=console, stderr=subprocess.STDOUT,
                                             stdin=subprocess.DEVNULL, cwd=RAIZ, env=ambiente)
        self.arquivo_trava.write_text(json.dumps({"pid": self.processo.pid, "inicio_epoch": time.time(),
                                                  "inicio": datetime.now().isoformat(timespec="seconds")}),
                                      encoding="utf-8")
        print(f"[app] coleta iniciada: {v['id']} {pedido.treino}"
              + (" (ensaio)" if pedido.ensaio else ""), flush=True)

        # Espera a coleta criar a pasta (ou falhar logo de início, por exemplo sem credenciais).
        limite = time.monotonic() + 15
        while time.monotonic() < limite:
            estado = le_json(self.arquivo_estado) or {}
            if estado.get("sessao"):
                return estado["sessao"]
            if self.processo.poll() is not None:
                estado = le_json(self.arquivo_estado) or {}
                raise ErroApi(422, "coleta_falhou", estado.get("mensagem")
                              or "A coleta encerrou ao iniciar; veja o console.",
                              console=ultimas_linhas(self.arquivo_console))
            time.sleep(0.2)
        return None   # ainda preparando; o app acompanha por /api/sessoes/atual

    # --- histórico ----------------------------------------------------------
    def pastas_de(self, codigo):
        """Pastas de sessão (sem ensaios) do código, mais recentes primeiro."""
        pastas = [p for p in self.raiz.iterdir()
                  if p.is_dir() and (m := SESSAO.match(p.name)) and m.group(1) == codigo]
        return sorted(pastas, key=lambda p: p.name, reverse=True)

    def pasta_sessao(self, codigo, sessao):
        m = SESSAO.match(sessao or "")
        pasta = self.raiz / sessao if m and m.group(1) == codigo else None
        if pasta is None or not pasta.is_dir():
            raise ErroApi(404, "sessao_inexistente", "Sessão não encontrada.")
        return pasta

    @staticmethod
    def resumo(pasta):
        meta = le_json(pasta / "metadados.json") or {}
        q = le_json(pasta / "processado" / "qualidade.json")
        serie = le_csv(pasta / "processado" / "serie_1hz.csv")
        com_bpm = [(numero(l.get("bpm_valido")), numero(l.get("bpm_min")), numero(l.get("bpm_max")))
                   for l in serie]
        com_bpm = [x for x in com_bpm if None not in x and x[0] > 0]
        na_zona = sum(1 for bpm, lo, hi in com_bpm if lo <= bpm <= hi)
        return {
            "sessao": pasta.name,
            "data": meta.get("inicio"),
            "treino": meta.get("treino"),
            "duracao_s": (q or {}).get("duracao_s") or meta.get("duracao_guia_s"),
            "cobertura_bpm_pct": (q or {}).get("cobertura_bpm_pct"),
            "tempo_na_zona_pct": round(100 * na_zona / len(com_bpm), 1) if com_bpm else None,
            "alertas": (q or {}).get("alertas_guia"),
            "segundos_alerta_local": (q or {}).get("segundos_alerta_local"),
            "estado": meta.get("estado"),
            "processada": q is not None,
        }

    @staticmethod
    def detalhe(pasta):
        meta = le_json(pasta / "metadados.json") or {}
        q = le_json(pasta / "processado" / "qualidade.json") or {}
        etapas = [{"etapa": int(numero(l["etapa"]) or 0), "nome": l.get("nome"),
                   "zona": int(numero(l.get("zona")) or 0), "t_inicio": numero(l.get("t_inicio")),
                   "t_fim": numero(l.get("t_fim")), "duracao_s": numero(l.get("duracao_s")),
                   "vel": numero(l.get("vel")), "fc": numero(l.get("fc")), "spm": numero(l.get("spm")),
                   "cobertura": numero(l.get("cobertura")),
                   "em_regime": l.get("uso_treino") == "True",
                   "motivo_exclusao": l.get("motivo_exclusao") or None}
                  for l in le_csv(pasta / "processado" / "etapas.csv")]

        linhas = le_csv(pasta / "processado" / "serie_1hz.csv")
        if linhas:
            pontos = [(numero(l.get("t")), numero(l.get("bpm_valido")), numero(l.get("vel")),
                       numero(l.get("bpm_min")), numero(l.get("bpm_max"))) for l in linhas]
        else:   # sessão ainda sem tratamento: usa o registro do guia
            guia = next(iter(sorted(pasta.glob("*_sessao.csv"))), None)
            pontos = [(numero(l.get("t")), numero(l.get("bpm")), numero(l.get("vel")),
                       numero(l.get("bpm_min")), numero(l.get("bpm_max")))
                      for l in (le_csv(guia) if guia else [])]
        pontos = [p for p in pontos if p[0] is not None]
        passo = max(1, math.ceil(len(pontos) / MAX_PONTOS_SERIE))
        pontos = pontos[::passo]
        serie = {"t": [], "bpm": [], "vel": [], "bpm_min": [], "bpm_max": []}
        for t, bpm, vel, lo, hi in pontos:
            serie["t"].append(t)
            serie["bpm"].append(bpm if bpm and bpm > 0 else None)
            serie["vel"].append(vel)
            serie["bpm_min"].append(lo)
            serie["bpm_max"].append(hi)

        arquivo_eventos = next(iter(sorted(pasta.glob("*_eventos.csv"))), None)
        eventos = [{"t": numero(l.get("t")), "tipo": l.get("tipo"), "texto": l.get("texto")}
                   for l in (le_csv(arquivo_eventos) if arquivo_eventos else [])][:300]
        return {
            "sessao": pasta.name,
            "metadados": {k: meta.get(k) for k in ("inicio", "fim", "treino", "escala", "estado",
                                                   "nota", "duracao_s")},
            "resumo": Servidor.resumo(pasta) | {"qualidade": q},
            "etapas": etapas,
            "serie": serie,
            "eventos": eventos,
        }

    def apaga(self, codigo):
        estado = le_json(self.arquivo_estado) or {}
        if self.sessao_ativa() and estado.get("voluntario") == codigo:
            raise ErroApi(409, "sessao_ativa", "Há um treino desta pessoa em andamento; encerre-o antes.")
        # Todas as pastas da pessoa, ensaios incluídos.
        padrao = re.compile(rf"^\d{{8}}_\d{{6}}_{codigo}_")
        pastas = [p for p in self.raiz.iterdir() if p.is_dir() and padrao.match(p.name)]
        for pasta in pastas:
            shutil.rmtree(pasta)
        with self.trava_cadastro:
            cadastro.remove(codigo, self.raiz)
        # As tabelas consolidadas também tinham linhas dessa pessoa.
        try:
            from preparar_dados_reais import consolida
            if consolida(self.raiz) is None:
                for nome in ("etapas_todas.csv", "qualidade_sessoes.csv", "tabela_treino.csv"):
                    (self.raiz / nome).unlink(missing_ok=True)
        except Exception as erro:   # não desfaz a exclusão; só avisa
            print(f"[app] consolidação após excluir {codigo} falhou: {erro!r}", flush=True)
        print(f"[app] dados de {codigo} apagados ({len(pastas)} pastas)", flush=True)
        return len(pastas)


# ---------------------------------------------------------------------------
# Aplicação
# ---------------------------------------------------------------------------
def cria_app(raiz=cadastro.PASTA_REAIS):
    srv = Servidor(raiz)
    app = FastAPI(title="GCP-Esteira", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.srv = srv

    @app.exception_handler(ErroApi)
    async def _erro_api(_request, erro: ErroApi):
        return JSONResponse({"erro": erro.codigo, "mensagem": erro.mensagem, **erro.extra},
                            status_code=erro.status)

    @app.exception_handler(RequestValidationError)
    async def _erro_validacao(_request, erro: RequestValidationError):
        campos = [".".join(str(x) for x in e["loc"] if x not in ("body", "query", "path")) or "corpo"
                  for e in erro.errors()]
        return JSONResponse({"erro": "entrada_invalida",
                             "mensagem": "Dados inválidos: " + ", ".join(dict.fromkeys(campos)) + ".",
                             "campos": list(dict.fromkeys(campos))}, status_code=422)

    @app.exception_handler(PermissionError)
    async def _arquivo_em_uso(_request, erro: PermissionError):
        # Windows: o CSV do cadastro (ou outro arquivo) está aberto no Excel.
        return JSONResponse({"erro": "arquivo_em_uso",
                             "mensagem": f"Um arquivo está aberto em outro programa ({Path(erro.filename or '').name or 'dados'}). "
                                         "Feche-o (por exemplo, o cadastro no Excel) e tente de novo."},
                            status_code=503)

    @app.exception_handler(StarletteHTTPException)
    async def _erro_http(_request, erro: StarletteHTTPException):
        codigo = {404: "nao_encontrado", 405: "metodo_nao_permitido"}.get(erro.status_code,
                                                                          f"http_{erro.status_code}")
        mensagem = {404: "Não encontrado."}.get(erro.status_code, str(erro.detail))
        return JSONResponse({"erro": codigo, "mensagem": mensagem}, status_code=erro.status_code)

    @app.middleware("http")
    async def _sem_cache_na_api(request: Request, chamar):
        resposta = await chamar(request)
        if request.url.path.startswith("/api/"):
            resposta.headers["Cache-Control"] = "no-store"
        else:
            # Telas: o navegador sempre confere se mudaram (ETag), então uma correção chega na hora.
            resposta.headers["Cache-Control"] = "no-cache"
        return resposta

    # --- entrada ------------------------------------------------------------
    @app.post("/api/entrar")
    def entrar(corpo: Entrada):
        return {"codigo": srv.voluntario(corpo.codigo)["id"]}

    @app.get("/api/estado")
    def estado():
        return {"servidor": "ok", "sessao_ativa": srv.sessao_ativa(), "versao_codigo": srv.versao,
                "credenciais_tb": all(os.environ.get(v) for v in ("TB_URL", "TB_USUARIO", "TB_SENHA"))}

    # --- cadastro -----------------------------------------------------------
    @app.post("/api/voluntarios", status_code=201)
    def cadastra(corpo: NovoVoluntario):
        if not corpo.consentimento:
            raise ErroApi(422, "sem_consentimento", "Sem a autorização registrada não há cadastro.")
        with srv.trava_cadastro:
            novo = {"id": cadastro.proximo_codigo(srv.raiz), "idade": corpo.idade, "sexo": corpo.sexo,
                    "peso_kg": corpo.peso_kg, "altura_cm": corpo.altura_cm,
                    "fc_repouso": corpo.fc_repouso, "vel_max": corpo.vel_max,
                    "consentimento": datetime.now().date().isoformat(), "observacao": "cadastro pelo app"}
            problemas = cadastro.valida(novo)
            if problemas:
                raise ErroApi(422, "cadastro_invalido", "Corrija: " + "; ".join(problemas) + ".",
                              problemas=problemas)
            cadastro.adiciona(novo, srv.raiz)
        print(f"[app] {novo['id']} cadastrado", flush=True)
        return {"id": novo["id"]}

    @app.get("/api/participantes/{codigo}")
    def perfil(codigo: str):
        return perfil_completo(srv.voluntario(codigo))

    @app.patch("/api/participantes/{codigo}")
    def altera(codigo: str, corpo: MudancaVoluntario):
        v = srv.voluntario(codigo)
        campos = {k: val for k, val in corpo.model_dump().items() if val is not None}
        with srv.trava_cadastro:
            registro, problemas = cadastro.atualiza(v["id"], campos, srv.raiz)
        if problemas:
            raise ErroApi(422, "cadastro_invalido", "Corrija: " + "; ".join(problemas) + ".",
                          problemas=problemas)
        print(f"[app] {v['id']} atualizou o perfil: {', '.join(campos) or 'nada'}", flush=True)
        return perfil_completo(registro)

    # --- treino -------------------------------------------------------------
    @app.get("/api/treinos")
    def treinos():
        return [{"id": nome, "personalizado": nome in TREINOS_PERSONALIZADOS,
                 "etapas": len(etapas), "duracao_s": sum(d for _, _, d in etapas),
                 "zona_max": max(z for _, z, _ in etapas),
                 "perfil": [{"zona": z, "dur_s": d} for _, z, d in etapas]}
                for nome, etapas in sorted(TREINOS.items())]

    @app.get("/api/checagem")
    def checagem(voluntario: str):
        if srv.sessao_ativa():
            raise ErroApi(409, "sessao_ativa", "Já há um treino em andamento; a checagem é feita "
                          "antes de iniciar.")
        v = srv.voluntario(voluntario)
        return srv.checa(v["id"])

    @app.get("/api/plano")
    def plano(voluntario: str, treino: str, fc_repouso: Optional[float] = None):
        v = srv.voluntario_utilizavel(voluntario)
        if treino not in TREINOS:
            raise ErroApi(422, "treino_invalido", f"Treino desconhecido: {treino}.")
        if fc_repouso is not None and not 35 <= fc_repouso <= 110:
            raise ErroApi(422, "fc_repouso_invalida", "A FC de repouso deve estar entre 35 e 110 BPM.")
        perfil = Perfil(v["idade"], fc_repouso or v["fc_repouso"], v["sexo"], v["peso_kg"],
                        v["altura_cm"], v["vel_max"])
        etapas, inicio = [], 0
        for i, e in enumerate(gerar_plano(perfil, treino, srv.modelo), 1):
            etapas.append({"i": i, "nome": e.nome, "zona": e.zona, "vel": e.vel, "dur": e.duracao,
                           "bpm_min": round(e.bpm_min), "bpm_max": round(e.bpm_max), "inicio_s": inicio})
            inicio += e.duracao
        return {"fc_max": round(perfil.fc_max), "limite_alerta": round(LIMITE_SEGURANCA * perfil.fc_max),
                "fc_repouso": perfil.fc_repouso, "duracao_s": inicio, "etapas": etapas}

    @app.post("/api/sessoes", status_code=202)
    def inicia(corpo: NovaSessao):
        with srv.trava_sessao:
            return {"sessao": srv.inicia(corpo)}

    @app.get("/api/sessoes/atual")
    def sessao_atual(codigo: str = ""):
        estado_atual = srv.estado_atual(codigo)
        return Response(status_code=204) if estado_atual is None else estado_atual

    @app.post("/api/sessoes/atual/encerrar", status_code=202)
    def encerra(corpo: Entrada):
        if not srv.sessao_ativa():
            raise ErroApi(409, "sem_sessao_ativa", "Não há treino em andamento.")
        dono = (le_json(srv.arquivo_estado) or {}).get("voluntario")
        if corpo.codigo.strip().upper() != dono:
            raise ErroApi(403, "outra_pessoa", "Este treino é de outro participante; só ele pode "
                          "encerrar pelo app. Na esteira, use o botão de parada.")
        srv.arquivo_parar.touch()
        fase = (le_json(srv.arquivo_estado) or {}).get("fase")
        print("[app] encerramento pedido pelo app", flush=True)
        return {"mensagem": "O treino encerra em instantes; os dados são salvos."
                if fase in (None, "preparando", "gravando_serial", "guia")
                else "O treino já terminou; a coleta está finalizando."}

    # --- histórico ----------------------------------------------------------
    @app.get("/api/participantes/{codigo}/sessoes")
    def sessoes(codigo: str):
        v = srv.voluntario(codigo)
        return [srv.resumo(p) for p in srv.pastas_de(v["id"])]

    @app.get("/api/participantes/{codigo}/sessoes/{sessao}")
    def sessao(codigo: str, sessao: str):
        v = srv.voluntario(codigo)
        return srv.detalhe(srv.pasta_sessao(v["id"], sessao))

    @app.get("/api/participantes/{codigo}/sessoes/{sessao}/baixar")
    def baixa(codigo: str, sessao: str):
        v = srv.voluntario(codigo)
        pasta = srv.pasta_sessao(v["id"], sessao)
        memoria = io.BytesIO()
        with zipfile.ZipFile(memoria, "w", zipfile.ZIP_DEFLATED) as z:
            for arquivo in sorted(pasta.rglob("*")):
                if arquivo.is_file() and not arquivo.name.startswith("."):
                    z.write(arquivo, Path(pasta.name) / arquivo.relative_to(pasta))
        return Response(memoria.getvalue(), media_type="application/zip",
                        headers={"Content-Disposition": f'attachment; filename="{pasta.name}.zip"'})

    @app.delete("/api/participantes/{codigo}")
    def apaga(codigo: str, corpo: ConfirmaExclusao):
        v = srv.voluntario(codigo)
        if corpo.confirmar.strip().upper() != v["id"]:
            raise ErroApi(422, "confirmacao_incorreta", f"Digite {v['id']} para confirmar a exclusão.")
        return {"apagadas": srv.apaga(v["id"]),
                "aviso": "a cópia no ThingsBoard expira em até 30 dias"}

    # --- telas --------------------------------------------------------------
    if PASTA_WEB.is_dir():
        app.mount("/", StaticFiles(directory=PASTA_WEB, html=True), name="web")
    return app


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--rede", action="store_true",
                    help="escuta em 0.0.0.0: qualquer aparelho na mesma rede acessa (plano B sem túnel)")
    ap.add_argument("--porta-http", type=int, default=8000)
    ap.add_argument("--raiz", default=str(cadastro.PASTA_REAIS), help="pasta dos dados reais")
    args = ap.parse_args()
    sys.stdout.reconfigure(errors="replace")

    import uvicorn
    host = "0.0.0.0" if args.rede else "127.0.0.1"
    app = cria_app(args.raiz)
    faltando = [v for v in ("TB_URL", "TB_USUARIO", "TB_SENHA") if not os.environ.get(v)]
    print(f"GCP-Esteira: http://127.0.0.1:{args.porta_http}  (dados em {Path(args.raiz).resolve()})",
          flush=True)
    if args.rede:
        print("  --rede: aberto a qualquer aparelho nesta rede, sem senha. Use só numa rede de confiança (hotspot da equipe).",
              flush=True)
    if faltando:
        print(f"  Sem {', '.join(faltando)} neste terminal: só ensaios funcionam. Defina e reinicie.",
              flush=True)
    uvicorn.run(app, host=host, port=args.porta_http, log_level="warning")


if __name__ == "__main__":
    main()
