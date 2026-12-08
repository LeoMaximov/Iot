"""Teste real na esteira: confere tudo, mostra o plano, pede a confirmação de
segurança e roda a coleta completa (tools/coletar_sessao.py).

Verificações antes de começar (o teste só segue se todas passarem):
  1. TB_URL, TB_USUARIO e TB_SENHA definidas neste terminal;
  2. voluntário cadastrado, com data de consentimento;
  3. o ThingsBoard está recebendo telemetria recente do painel;
  4. o painel está recebendo a braçadeira, com contato na pele e BPM válido
     (pela telemetria do ThingsBoard; com --porta, pela serial do painel, que
     também confere se a placa na porta é o PAINEL e não a braçadeira).

Protocolo padrão: "validacao" (17 min): aquecer 3 min (zona 1), leve 4 min
(zona 2), moderado 4 min (zona 3), leve 3 min (zona 2), desaquecer 3 min.
Não passa da zona 3. Use --treino progressivo (21 min, com zona 4) só depois
de um teste de validação sem problemas.

Uso:
  python tools/teste_esteira.py --voluntario V01 --fc-repouso 64
  python tools/teste_esteira.py --voluntario V01 --treino progressivo
  python tools/teste_esteira.py --voluntario V01 --porta COM8   # painel no USB: cópia em 10 Hz
  python tools/teste_esteira.py --voluntario V01 --so-checar      # só as verificações
"""

import argparse
import os
import subprocess
import sys
import time
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
FERRAMENTAS = RAIZ / "tools"
sys.path.insert(0, str(FERRAMENTAS))
sys.path.insert(0, str(RAIZ / "guia"))

import voluntarios as cadastro  # noqa: E402
from nucleo import LIMITE_SEGURANCA, TREINOS, ModeloFC, Perfil, gerar_plano  # noqa: E402

OK, AVISO, FALHA = "ok", "aviso", "falha"
ROTULOS = {OK: "[ OK ]", AVISO: "[AVISO]", FALHA: "[FALHA]"}


def item(nome, estado, texto):
    """Um resultado de verificação, no formato que o app também recebe."""
    return {"item": nome, "estado": estado, "texto": texto}


def imprime(itens):
    for i in itens:
        print(f"  {ROTULOS[i['estado']]} {i['texto']}")


def passou(itens):
    return all(i["estado"] != FALHA for i in itens)


# ---------------------------------------------------------------------------
# Verificações (cada uma devolve uma lista de itens; nada é impresso aqui)
# ---------------------------------------------------------------------------
def checa_credenciais():
    faltando = [v for v in ("TB_URL", "TB_USUARIO", "TB_SENHA") if not os.environ.get(v)]
    if faltando:
        return [item("credenciais", FALHA, "credenciais do ThingsBoard faltando no terminal que "
                                           f"rodou o programa: {', '.join(faltando)}")]
    if "localhost" in os.environ["TB_URL"]:
        return [item("credenciais", FALHA, "TB_URL aponta para localhost; use https://thingsboard.cloud")]
    return [item("credenciais", OK, f"credenciais definidas ({os.environ['TB_URL']})")]


def checa_cadastro(id_voluntario, raiz):
    """(itens, registro ou None)."""
    voluntarios = cadastro.carrega(raiz)
    if id_voluntario not in voluntarios:
        return [item("cadastro", FALHA, f"{id_voluntario} não está cadastrado")], None
    v = voluntarios[id_voluntario]
    problemas = cadastro.valida(v)
    if problemas:
        return [item("cadastro", FALHA, f"{id_voluntario} não pode ser usado: " + "; ".join(problemas))], None
    return [item("cadastro", OK, f"voluntário {v['id']} cadastrado, consentimento em "
                                 f"{v['consentimento']}")], v


def checa_porta(porta, segundos=10.0):
    """Lê a serial sem acionar o reset e diz qual placa é e se a braçadeira chega.

    Devolve (itens, último BPM ou None).
    """
    try:
        import serial
        from serial.tools import list_ports
    except ImportError:
        return [item("painel", FALHA, "falta o pyserial (pip install -r tools/requirements.txt)")], None
    disponiveis = [p.device for p in list_ports.comports()]
    if porta not in disponiveis:
        return [item("painel", FALHA, f"{porta} não existe. Portas: {', '.join(disponiveis) or 'nenhuma'} "
                                      "(o cabo transmite dados?)")], None

    s = serial.Serial()
    s.port, s.baudrate, s.timeout = porta, 115200, 0.5
    s.dtr = False   # nas placas ESP32 comuns, DTR/RTS acionam o reset ao abrir a porta
    s.rts = False
    try:
        s.open()
    except serial.SerialException as erro:
        return [item("painel", FALHA, f"não consegui abrir {porta} ({erro}). Feche o monitor serial "
                                      "do Arduino ou outro programa usando a porta.")], None
    linhas, fim = [], time.monotonic() + segundos
    try:
        while time.monotonic() < fim:
            bruto = s.readline()
            if bruto:
                linhas.append(bruto.decode("utf-8", errors="replace").strip())
    except (serial.SerialException, OSError) as erro:
        return [item("painel", FALHA, f"a porta {porta} caiu durante a leitura ({erro}). "
                                      "Confira o cabo.")], None
    finally:
        s.close()

    reiniciou = any("POWERON_RESET" in l or "=== GCP-Esteira" in l for l in linhas)
    pacotes_r = [l.split(",") for l in linhas if l.startswith("CSV,R,")]
    if any(l.startswith("CSV,E,") or "Bracadeira" in l for l in linhas):
        return [item("painel", FALHA, f"{porta} é a BRAÇADEIRA. Conecte o painel no cabo de dados.")], None
    if not pacotes_r and not any(l.startswith("CSV,M,") for l in linhas):
        return [item("painel", FALHA, f"{porta} não enviou dados do painel em {segundos:.0f} s. "
                                      "A placa está ligada e com o firmware do painel?")], None
    itens = [item("painel", OK, f"{porta} é o painel" + (" (ele reiniciou ao abrir a porta; normal)"
                                                          if reiniciou else ""))]

    if not pacotes_r:
        itens.append(item("bracadeira", FALHA, "o painel não está recebendo a braçadeira (nenhum pacote "
                                               "ESP-NOW). Ela está ligada e perto do painel?"))
        return itens, None
    # Campos de CSV,R: t_rx_ms,seq,t_tx_ms,dt,rssi,perdidos,bpm,spm,passos,ir,contato,...
    try:
        contato = [int(p[12]) for p in pacotes_r]
        bpm = [float(p[8]) for p in pacotes_r]
        rssi = [int(p[6]) for p in pacotes_r]
    except (IndexError, ValueError):
        itens.append(item("bracadeira", AVISO, "pacotes da braçadeira em formato inesperado"))
        return itens, None
    taxa = len(pacotes_r) / segundos
    frac_contato = sum(contato) / len(contato)
    ultimo_bpm = bpm[-1]
    itens.append(item("bracadeira", OK if taxa >= 7 else AVISO,
                      f"braçadeira chegando ao painel: {taxa:.1f} pacotes/s (esperado ~10), "
                      f"RSSI {sorted(rssi)[len(rssi) // 2]} dBm"))
    if frac_contato < 0.8:
        itens.append(item("contato", FALHA, f"contato com a pele em só {frac_contato:.0%} dos pacotes. "
                                            "Ajuste a braçadeira (sensor apoiado, sem folga)."))
    elif not 40 <= ultimo_bpm <= 220:
        itens.append(item("contato", AVISO, f"contato ok, mas o BPM ainda não estabilizou "
                                            f"({ultimo_bpm:.0f}). Espere 20 s parado e cheque de novo."))
    else:
        itens.append(item("contato", OK, f"contato com a pele em {frac_contato:.0%} dos pacotes, "
                                         f"BPM {ultimo_bpm:.0f}"))
    return itens, ultimo_bpm


def _valor(v):
    """Valor da telemetria do ThingsBoard (vem como texto) em número; True/False viram 1/0."""
    if isinstance(v, str):
        v = {"true": 1, "false": 0}.get(v.lower(), v)
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def checa_bracadeira_tb(tb, id_disp, janela_s=12.0):
    """Braçadeira e contato pela telemetria recente do painel (publicada a cada ~1 s).

    O mesmo julgamento da leitura serial, sem precisar do painel no USB.
    """
    chaves = "enlace,contato,bpm,rssi,pacotes_rx"
    serie = {}
    for tentativa in range(3):
        fim_ms = int(time.time() * 1000) + 2000   # folga para relógio do notebook atrasado
        try:
            r = tb.get(f"/api/plugins/telemetry/DEVICE/{id_disp}/values/timeseries", keys=chaves,
                       startTs=fim_ms - int(janela_s * 1000) - 2000, endTs=fim_ms, limit=200)
            dados = r.json() if r.status_code == 200 else {}
        except Exception:
            dados = {}
        serie = {k: sorted(((p["ts"], _valor(p["value"])) for p in dados.get(k, [])
                            if _valor(p.get("value")) is not None)) for k in chaves.split(",")}
        if len(serie["enlace"]) >= 6 or tentativa == 2:
            break
        time.sleep(5)   # painel acabou de conectar: espera juntar alguns segundos de telemetria

    enlace = serie["enlace"]
    if not enlace or not enlace[-1][1]:
        return [item("bracadeira", FALHA, "o painel não está recebendo a braçadeira. Ela está ligada, "
                                          "carregada e perto do painel?")]
    itens = []
    pacotes = serie["pacotes_rx"]
    rssi = [v for _, v in serie["rssi"]]
    rssi_txt = f", RSSI {sorted(rssi)[len(rssi) // 2]:.0f} dBm" if rssi else ""
    if len(pacotes) >= 2 and pacotes[-1][0] > pacotes[0][0] and pacotes[-1][1] >= pacotes[0][1]:
        # O painel publica 1 vez por segundo, mas sem carimbo de tempo próprio: depois de um
        # soluço de rede várias mensagens chegam juntas e encurtam o intervalo medido no
        # ThingsBoard. Contar 1 s por publicação evita inflar a taxa nesse caso.
        segundos = max((pacotes[-1][0] - pacotes[0][0]) / 1000, len(pacotes) - 1)
        taxa = (pacotes[-1][1] - pacotes[0][1]) / segundos
        itens.append(item("bracadeira", OK if taxa >= 7 else AVISO,
                          f"braçadeira chegando ao painel: {taxa:.1f} pacotes/s (esperado ~10){rssi_txt}"))
    else:
        itens.append(item("bracadeira", OK, f"braçadeira conectada ao painel{rssi_txt}"))

    contato = [v for _, v in serie["contato"]]
    bpm = [v for _, v in serie["bpm"]]
    frac_contato = sum(contato) / len(contato) if contato else 0.0
    ultimo_bpm = bpm[-1] if bpm else 0.0
    if frac_contato < 0.8:
        itens.append(item("contato", FALHA, f"contato com a pele em só {frac_contato:.0%} das leituras. "
                                            "Ajuste a braçadeira (sensor apoiado, sem folga)."))
    elif not 40 <= ultimo_bpm <= 220:
        itens.append(item("contato", AVISO, f"contato ok, mas o BPM ainda não estabilizou "
                                            f"({ultimo_bpm:.0f}). Espere 20 s parado e cheque de novo."))
    else:
        itens.append(item("contato", OK, f"contato com a pele em {frac_contato:.0%} das leituras, "
                                         f"BPM {ultimo_bpm:.0f}"))
    return itens


def checa_thingsboard(dispositivo, tentativas=6, bracadeira=False):
    """Telemetria recente do painel no ThingsBoard; com bracadeira=True, confere também a
    braçadeira e o contato por ela (checagem sem o painel no USB)."""
    from tb_comum import ThingsBoard
    try:
        tb = ThingsBoard(os.environ["TB_URL"], os.environ["TB_USUARIO"], os.environ["TB_SENHA"])
        id_disp = tb.id_dispositivo(dispositivo)
    except (SystemExit, Exception) as erro:
        return [item("thingsboard", FALHA, f"ThingsBoard: {erro}")]
    if not id_disp:
        return [item("thingsboard", FALHA, f'dispositivo "{dispositivo}" não encontrado no ThingsBoard')]
    # O painel pode ter acabado de reiniciar: espera a telemetria voltar (5 s por tentativa).
    idade = None
    for i in range(tentativas):
        try:
            r = tb.get(f"/api/plugins/telemetry/DEVICE/{id_disp}/values/timeseries", keys="bpm,enlace")
            dados = r.json() if r.status_code == 200 else {}
        except Exception:   # rede instável: conta como tentativa sem resposta
            dados = {}
        ponto = (dados.get("enlace") or dados.get("bpm") or [{}])[0]
        if "ts" in ponto:
            idade = time.time() - ponto["ts"] / 1000
            if idade < 10:
                break
        if i < tentativas - 1:
            time.sleep(5)
    if idade is None:
        return [item("thingsboard", FALHA, "o ThingsBoard não tem telemetria do painel")]
    if idade >= 10:
        return [item("thingsboard", FALHA, f"última telemetria do painel tem {idade:.0f} s. O painel "
                                           "está no Wi-Fi (rede de 2,4 GHz) e com o ponto do "
                                           "MQTT verde?")]
    # Relógio do notebook um pouco atrás do ThingsBoard deixa a idade negativa ("há -0 s").
    itens = [item("thingsboard", OK, f"ThingsBoard recebendo o painel (última mensagem há {max(idade, 0):.0f} s)")]
    if bracadeira:
        itens += checa_bracadeira_tb(tb, id_disp)
    return itens


def checagem(id_voluntario, porta, raiz, dispositivo="GCP-Esteira Painel", tentativas_tb=6):
    """As verificações em ordem. Devolve (itens, registro do voluntário ou None).

    Sem porta (o caso do app), a braçadeira e o contato são conferidos pelo ThingsBoard.
    """
    itens = checa_credenciais()
    itens_cadastro, v = checa_cadastro(id_voluntario, raiz)
    itens += itens_cadastro
    if porta:
        itens += checa_porta(porta)[0]
    if itens[0]["estado"] != FALHA:   # sem credenciais não há como consultar o ThingsBoard
        itens += checa_thingsboard(dispositivo, tentativas_tb, bracadeira=not porta)
    elif not porta:
        itens.append(item("bracadeira", FALHA, "sem credenciais do ThingsBoard não há como conferir "
                                               "a braçadeira"))
    return itens, v


def mostra_plano(v, fc_repouso, treino, modelo_arquivo):
    perfil = Perfil(v["idade"], fc_repouso, v["sexo"], v["peso_kg"], v["altura_cm"], v["vel_max"])
    modelo = ModeloFC(modelo_arquivo) if modelo_arquivo else ModeloFC()
    plano = gerar_plano(perfil, treino, modelo)
    total = sum(e.duracao for e in plano)
    print(f"\nPlano '{treino}' para {v['id']} ({total // 60} min {total % 60} s), "
          f"FC máx. estimada {perfil.fc_max:.0f} BPM, "
          f"alerta acima de {LIMITE_SEGURANCA * perfil.fc_max:.0f} BPM:")
    t = 0
    for i, e in enumerate(plano, 1):
        print(f"  {t // 60:2d}:{t % 60:02d}  {i}. {e.nome:10s} {e.vel:4.1f} km/h  "
              f"{e.duracao // 60} min {e.duracao % 60:02d} s  alvo {e.bpm_min:.0f}-{e.bpm_max:.0f} BPM")
        t += e.duracao
    print("  O guia pode mudar as velocidades durante o treino, conforme a FC medida.")
    return max(e.vel for e in plano)


def confirma_seguranca(vel_max_plano):
    print(f"""
Antes de começar, confirme (a velocidade pode chegar a {vel_max_plano:.1f} km/h):
  - alguém acompanha ao lado da esteira, com o botão de parada ao alcance;
  - a chave de segurança (clipe) da esteira está presa na roupa de quem corre;
  - o voluntário sabe que deve reduzir a velocidade na hora se o painel mostrar
    "FC ALTA", ou se sentir tontura, dor no peito ou falta de ar fora do normal;
  - a velocidade da esteira é ajustada À MÃO, seguindo o painel. Se não der para
    seguir a velocidade do guia, anote o tempo e a velocidade usada.
  - Ctrl+C neste terminal encerra o guia (a gravação e a exportação seguem).""")
    resposta = input("Tudo certo para começar? Digite 'sim': ").strip().lower()
    return resposta == "sim"


# ---------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--voluntario", required=True)
    ap.add_argument("--porta", help="porta serial do painel (opcional): confere pela serial e grava "
                                    "uma cópia em 10 Hz; sem ela, tudo vem do ThingsBoard")
    ap.add_argument("--treino", choices=sorted(TREINOS), default="validacao")
    ap.add_argument("--fc-repouso", type=float,
                    help="FC de repouso medida hoje (3 min sentado); padrão: a do cadastro")
    ap.add_argument("--modelo", help="arquivo .joblib do modelo usado pelo guia")
    ap.add_argument("--nota", default="", help="local, condições, ocorrências")
    ap.add_argument("--dispositivo", default="GCP-Esteira Painel")
    ap.add_argument("--raiz", default=str(cadastro.PASTA_REAIS))
    ap.add_argument("--so-checar", action="store_true", help="faz só as verificações e sai")
    ap.add_argument("--forcar", action="store_true",
                    help="segue mesmo com verificação falhando (não recomendado)")
    args = ap.parse_args()
    sys.stdout.reconfigure(errors="replace", line_buffering=True)

    print("Verificações:")
    itens, v = checagem(args.voluntario, args.porta, args.raiz, args.dispositivo)
    imprime(itens)
    tudo_ok = passou(itens)

    if v is None:
        sys.exit("\nCadastre o voluntário antes do teste (python tools/voluntarios.py adicionar ...).")
    fc_repouso = args.fc_repouso or v["fc_repouso"]
    vel_max_plano = mostra_plano(v, fc_repouso, args.treino, args.modelo)

    if not tudo_ok:
        print("\nAlguma verificação falhou. Corrija e rode de novo.")
        if not args.forcar:
            sys.exit(1)
        print("--forcar: seguindo mesmo assim.")
    else:
        print("\nTodas as verificações passaram.")
    if args.so_checar:
        return
    if not confirma_seguranca(vel_max_plano):
        sys.exit("Teste cancelado.")

    comando = [sys.executable, str(FERRAMENTAS / "coletar_sessao.py"),
               "--voluntario", v["id"], "--treino", args.treino, "--escala", "1.0",
               "--fc-repouso", str(fc_repouso), "--raiz", args.raiz,
               "--nota", f"teste na esteira; {args.nota}".strip("; ")]
    if args.porta:
        comando += ["--porta", args.porta]
    if args.modelo:
        comando += ["--modelo", args.modelo]
    print("\nIniciando a coleta. Suba na esteira quando o guia mostrar a primeira etapa.\n")
    # O Ctrl+C chega também ao coletar_sessao, que encerra o guia e segue para a
    # exportação; daqui só esperamos ele terminar.
    from coletar_sessao import roda_ate_terminar
    sys.exit(roda_ate_terminar(comando))


if __name__ == "__main__":
    main()
