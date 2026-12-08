# GCP-Esteira — Guia de Cadência e Pace para Esteira

Projeto da disciplina de Internet das Coisas (Engenharia de Computação, UFC).
Equipe: Klaiver Santos Diogo, Lucas Ferreira da Rocha e Leonardo Máximo Viana.

Uma braçadeira mede a frequência cardíaca (BPM) e a cadência de passadas (SPM) de quem corre e envia os dados, sem fio, a um painel fixado na esteira. O painel publica a telemetria no ThingsBoard por MQTT. Um guia de cardio em Python lê a FC e manda ao painel a velocidade de cada etapa do treino; um app no celular cadastra os participantes, inicia o treino e mostra tudo ao vivo.

```
 Braçadeira (ESP32)              Painel (ESP32 + TFT)                   ThingsBoard Cloud
 MAX30102 -> BPM     ESP-NOW     BPM, SPM, etapa,           MQTT        telemetria (1/s)
 MMA8453Q -> SPM   ---------->   velocidade-alvo, alerta  <-------->    comandos RPC
                     10/s                                                    ^
                                                                             | REST
 Celular: app (PWA)  <--- HTTPS (Tailscale Funnel) --->  Notebook: app/servidor.py
                                                          -> tools/coletar_sessao.py -> guia/
```

## Comece por aqui

| Quero... | Leia |
|---|---|
| Subir o app e fazer um treino ou uma demonstração | [`docs/apresentacao.md`](docs/apresentacao.md) |
| Gravar o firmware nas placas | [`firmware/README.md`](firmware/README.md) |
| Coletar dados com participantes e treinar o modelo | [`docs/coleta_dados.md`](docs/coleta_dados.md) |
| Saber o que cada script faz | [`tools/README.md`](tools/README.md) |
| Configurar o ThingsBoard | [`thingsboard/README.md`](thingsboard/README.md) |
| Ler os relatórios entregues | [`docs/README.md`](docs/README.md#entregas-da-disciplina-entregas) |

## Mapa do projeto

```
app/                 app do participante
  servidor.py          servidor FastAPI: cadastro, plano, checagem, sessões e histórico
  web/                 telas (app.js), ilustrações e animações (vetores.js), estilo, PWA
guia/                guia de cardio: zonas, plano do treino, modelo FC-velocidade, regras
tools/               scripts de coleta, ThingsBoard, tratamento e gráficos
firmware/
  bracadeira/          ESP32 da braçadeira: sensores -> ESP-NOW
  painel/              ESP32 do painel: tela, alerta, MQTT e RPC (secrets.h só local)
  TFT_eSPI_User_Setup.h  pinagem do display
thingsboard/         como usar o ThingsBoard Cloud (ou subir um local com Docker)
dados/
  brutos/              coletas de bancada da V1
  guia/                sessões do guia usadas nos testes
  reais/               coletas com participantes: dados de saúde, fora do Git
docs/                guias de uso, entregas (V0, V1, V2) e figuras
```

## Estado atual

- **V1 (coleta e comunicação):** firmware gravado nas duas placas e validado de ponta a ponta (braçadeira → painel → ThingsBoard). Testes T1, T2 e T3 feitos; resultados em `docs/entregas/relatorio_v1.md`.
- **V2 (guia de cardio):** o serviço `guia/` monta o treino, envia cada etapa ao painel e ajusta as etapas pela FC e pela cadência. Detalhes em `docs/entregas/relatorio_v2.md`.
- **App do participante:** cadastro com autorização, plano do treino, checagem do equipamento, treino ao vivo, histórico e ensaio simulado, pelo celular. O servidor roda no notebook e fica num link fixo pelo Tailscale Funnel.

## Preparar o Python

```powershell
pip install -r tools/requirements.txt
```

## App

```powershell
python app/servidor.py
```

O servidor abre em <http://127.0.0.1:8000> e precisa de `TB_URL`, `TB_USUARIO` e `TB_SENHA` definidas no mesmo terminal (só o ensaio simulado funciona sem elas). Publicar no celular, instalar como app e o roteiro da demonstração estão em [`docs/apresentacao.md`](docs/apresentacao.md); as rotas, em [`docs/app_api.md`](docs/app_api.md).

## Guia de cardio (V2)

```powershell
# uma vez: baixar subject-info.csv e test_measure.csv de
# https://physionet.org/content/treadmill-exercise-cardioresp/1.0.1/ para dados/externos/treadmill/
python guia/treinar_modelo.py

python guia/executar.py plano   --treino hiit --idade 22 --fc-repouso 62    # mostra as etapas
python guia/executar.py simular --treino hiit --idade 22 --fc-repouso 62    # sessão com usuário simulado
python guia/executar.py ao-vivo --treino hiit --idade 22 --fc-repouso 62    # conduz o painel pelo ThingsBoard
```

Tipos de treino: `validacao`, `recuperacao`, `continuo`, `progressivo` e `hiit`. `--escala 0.2` encurta as etapas para demonstração; `--vel-max` define o teto de velocidade; `--calibracao 6:118` informa uma FC estável medida no usuário (118 BPM a 6 km/h). O modo ao vivo precisa do painel conectado ao ThingsBoard e grava a sessão em `dados/guia/`.

O guia recomenda a velocidade, mas não controla a esteira. É um protótipo acadêmico, não orientação médica.
