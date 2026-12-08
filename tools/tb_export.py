"""Exporta para CSV as séries temporais que o ThingsBoard armazenou.

Serve de evidência de que a telemetria publicada por MQTT chegou à plataforma.
O arquivo sai como <base>_TB.csv, no formato lido pelo plot_coleta.py.

Uso:
  # últimos 15 minutos, junto de uma coleta já gravada pelo serial_logger
  python tools/tb_export.py --minutos 15 --base dados/brutos/20261114_101500_T3_esteira

  # intervalo explícito (hora local)
  python tools/tb_export.py --inicio "2026-11-14 10:15" --fim "2026-11-14 10:30" --base dados/brutos/T3
"""

import argparse
import sys
import time
from datetime import datetime
from pathlib import Path

import pandas as pd

from tb_comum import ThingsBoard, adiciona_argumentos

BOOLEANOS = {"true": 1, "false": 0}
LIMITE_CONSULTA = 50000   # máximo aceito pelo ThingsBoard Cloud por chave
CHAVES_PADRAO ="bpm,spm,passos,rssi,perda_pct,latencia_ms,pacotes_rx,pacotes_perdidos"


def para_ms(texto):
    return int(datetime.fromisoformat(texto).timestamp() * 1000)


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    adiciona_argumentos(ap)
    ap.add_argument("--base", required=True, help="base do arquivo de saída (sem sufixo)")
    ap.add_argument("--minutos", type=float, help="exporta os últimos N minutos")
    ap.add_argument("--inicio", help='início, ex.: "2026-11-14 10:15"')
    ap.add_argument("--fim", help="fim (padrão: agora)")
    ap.add_argument("--chaves", default=CHAVES_PADRAO, help="chaves de telemetria, separadas por vírgula")
    args = ap.parse_args()

    fim = para_ms(args.fim) if args.fim else int(time.time() * 1000)
    if args.minutos:
        inicio = fim - int(args.minutos * 60_000)
    elif args.inicio:
        inicio = para_ms(args.inicio)
    else:
        ap.error("informe --minutos ou --inicio")

    tb = ThingsBoard(args.url, args.usuario, args.senha)
    id_dispositivo = tb.id_dispositivo(args.dispositivo)
    if not id_dispositivo:
        sys.exit(f'Dispositivo "{args.dispositivo}" não encontrado.')

    # O ThingsBoard Cloud recusa consultas com limit acima de 50000 pontos por chave.
    # Se alguma chave vier cheia, busca o resto a partir do último instante recebido.
    dados, desde = {}, inicio
    while True:
        resposta = tb.get(f"/api/plugins/telemetry/DEVICE/{id_dispositivo}/values/timeseries",
                          keys=args.chaves, startTs=desde, endTs=fim, limit=LIMITE_CONSULTA,
                          agg="NONE", orderBy="ASC")
        if resposta.status_code != 200:
            # Mostra o motivo que o ThingsBoard deu, em vez de um traceback genérico.
            sys.exit(f"ThingsBoard recusou a consulta (HTTP {resposta.status_code}): "
                     f"{resposta.text[:500]}")
        parte = resposta.json()
        for chave, pontos in parte.items():
            dados.setdefault(chave, {}).update({p["ts"]: p for p in pontos})
        cheias = [pontos[-1]["ts"] for pontos in parte.values() if len(pontos) >= LIMITE_CONSULTA]
        if not cheias:
            break
        desde = min(cheias) + 1
    dados = {chave: list(pontos.values()) for chave, pontos in dados.items()}
    if not dados:
        sys.exit("Nenhum dado no período. Confira o intervalo e se o painel estava publicando.")

    series = []
    for chave, pontos in dados.items():
        # O ThingsBoard devolve booleanos como texto ("true"/"false"); viram 1/0.
        valores = {p["ts"]: BOOLEANOS.get(str(p["value"]).lower(), p["value"]) for p in pontos}
        serie = pd.Series(valores, name=chave)
        numerica = pd.to_numeric(serie, errors="coerce")
        # Chaves de texto (guia_nome, guia_situacao, guia_evento) ficam como texto.
        series.append(numerica if numerica.notna().any() or serie.isna().all() else serie)
    tabela = pd.concat(series, axis=1).sort_index()
    tabela.index.name = "ts"

    destino = Path(f"{args.base}_TB.csv")
    destino.parent.mkdir(parents=True, exist_ok=True)
    tabela.to_csv(destino)
    duracao = (tabela.index[-1] - tabela.index[0]) / 1000
    print(f"{destino}: {len(tabela)} pontos em {duracao:.0f} s, chaves: {', '.join(tabela.columns)}")


if __name__ == "__main__":
    main()
