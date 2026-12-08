# Roteiro: mostrar o código do GCP-Esteira

Roteiro para quando a professora pedir para ver o código. A ordem segue o caminho
do dado: do sensor no braço até a velocidade no painel e o histórico no app. Leva
cerca de 12 minutos; os trechos marcados com **(se der tempo)** podem ser pulados.

Cada parada traz o arquivo (e a linha) a abrir, o que dizer e o que apontar na tela.
As linhas valem para a versão atual; se o código mudar, procure pelo nome da função.

## Antes de começar

- [ ] Abra a pasta do projeto no VS Code com o explorador de arquivos visível.
- [ ] Deixe um terminal na raiz do projeto, **sem** as variáveis do ThingsBoard
      (`TB_SENHA` etc.): nada nesse roteiro precisa delas.
- [ ] **Não abra** `firmware/painel/secrets.h` (Wi-Fi e token do dispositivo) nem
      os arquivos de `dados/reais/` (dados de saúde dos voluntários). Se perguntarem,
      mostre `firmware/painel/secrets.example.h` e diga que `dados/reais/` fica fora
      do Git.
- [ ] Aumente a fonte do editor (Ctrl + =) para a sala enxergar.

## 0. Visão geral das pastas (1 min)

**Abrir:** o explorador de arquivos e o [`README.md`](../README.md), seção "Mapa do projeto".

**Dizer:** "O projeto tem quatro partes, uma por pasta, na ordem em que o dado passa:"

| Pasta | O que é |
|---|---|
| `firmware/bracadeira/` | ESP32 no braço: lê os sensores e manda por rádio |
| `firmware/painel/` | ESP32 na esteira: tela, alerta local e ponte com a nuvem |
| `guia/` | O "cérebro" em Python: zonas, modelo de FC e regras do treino |
| `app/` | Servidor FastAPI e o app do celular |
| `tools/` | Scripts de coleta, exportação do ThingsBoard e tratamento dos dados |
| `docs/` | Relatórios das entregas, guias e figuras |

## 1. Braçadeira: de onde vêm os dados (2 min)

**Abrir:** [`firmware/bracadeira/pacote.h`](../firmware/bracadeira/pacote.h)

**Dizer:** "Este é o pacote que a braçadeira manda 10 vezes por segundo. Tem o BPM,
a cadência (SPM), os passos, se há contato com a pele e a latência do envio
anterior. O mesmo arquivo existe no painel, porque os dois precisam concordar
no formato byte a byte."

**Apontar:** o `struct` com `bpm`, `spm`, `contato` e o `PACOTE_VERSAO`.

**Abrir:** [`firmware/bracadeira/bracadeira.ino`](../firmware/bracadeira/bracadeira.ino),
função `processaPPG` (linha 207).

**Dizer:** "O sensor óptico detecta cada batimento (`checkForBeat`). O BPM
instantâneo é 60.000 dividido pelo intervalo entre dois batimentos; só aceitamos
entre 40 e 220 BPM e fazemos a média dos últimos. Se o infravermelho cai abaixo de
50.000, a braçadeira está solta: o BPM vai a zero em vez de mostrar um valor falso."

**Apontar:** `contato = ir > LIMIAR_CONTATO_IR` e a conta `60000.0f / ...`.

**(se der tempo)** Função `processaAceleracao` (linha 156): "cada pico da
aceleração, sem a gravidade, é uma passada; há um tempo mínimo de 250 ms entre
passadas para não contar duas vezes".

**Abrir:** função `enviaPacote` (linha 260): "o envio é por ESP-NOW, rádio direto
para o MAC do painel, sem roteador".

## 2. Painel: tela, alerta e nuvem (2 min)

**Abrir:** [`firmware/painel/painel.ino`](../firmware/painel/painel.ino)

1. **Recebe o pacote** — `trataPacoteRecebido` (linha 154): "chega pelo ESP-NOW e
   entra numa fila; o laço principal desenha a tela 4 vezes por segundo".
2. **Alerta local** — comentário da linha 88 e `atualizaAlertaLocal` (linha 116):
   "é a única decisão tomada no próprio dispositivo. Se a mediana dos últimos 10 s
   passa do limite (95% da FC máxima), a tela mostra FC ALTA. Funciona mesmo sem
   internet."
3. **Telemetria** — `publicaTelemetria` (linha 427): "uma vez por segundo o painel
   publica um JSON no ThingsBoard por MQTT".
4. **Comandos (RPC)** — `mqttCallback` (linha 346): "a nuvem manda comandos pelo
   mesmo MQTT. O principal é `definirEtapa`: nome, velocidade, duração, faixa de BPM
   e o limite do alerta. A duração vem em segundos e o painel conta com o próprio
   relógio, então não precisamos sincronizar relógios."

**Apontar:** o `if (strcmp(metodo, "definirEtapa") == 0)` e o `client.publish` da resposta.

**Se perguntarem do token:** abra [`secrets.example.h`](../firmware/painel/secrets.example.h):
"o token real fica num `secrets.h` que não vai para o Git".

## 3. Guia: zonas e modelo (3 min)

**Abrir:** [`guia/nucleo.py`](../guia/nucleo.py). É o arquivo mais importante; vale ir devagar.

1. **Perfil e zonas** — classe `Perfil` (linha 46): "FC máxima pela fórmula de
   Tanaka, `208 − 0,7 × idade`; as zonas são frações da reserva (Karvonen)."
   Aponte `fc_max` e `zona`.
2. **Treinos** — dicionário `TREINOS` (linha 85): "cada treino é uma lista de etapas
   com nome, zona-alvo e duração em segundos. O teste de 1 minuto está aqui."
3. **Modelo** — classe `ModeloFC` (linha 110):
   - `prever` (linha 137): "recebe o perfil e uma velocidade e devolve a FC
     estável prevista. O modelo treinado vem de um arquivo `.joblib`."
   - `velocidade_para` (linha 150): "o guia usa o modelo ao contrário: testa as
     velocidades de 0,5 em 0,5 km/h e escolhe a que deixa a FC prevista mais perto
     do meio da zona."
   - `personalizar` (linha 164): "durante o treino, metade do erro observado vira
     correção; para baixo, no máximo 5 BPM por etapa, porque leitura baixa pode ser
     erro do sensor."
4. **Teto no aquecimento** — `limita_velocidade` (linha 188): "aquecimento e
   desaquecimento ficam em no máximo 6 km/h".

**Mostrar no terminal** (não precisa de internet nem de credenciais):

```powershell
python guia/executar.py plano --treino validacao --idade 22 --fc-repouso 62
```

**Dizer:** "Esse é o plano que o modelo gera para um perfil de exemplo: a zona de
cada etapa, a faixa de BPM e a velocidade."

## 4. Guia: decisões durante o treino (2 min)

**Abrir:** `guia/nucleo.py`, classe `Condutor`.

1. **`passo`** (linha 268): "é chamado uma vez por segundo com o BPM e a cadência.
   Primeiro vem a segurança: se a mediana dos últimos 10 s passa de 95% da FC
   máxima, entra uma etapa de ALERTA e as zonas dali para cima ficam 1 km/h mais
   lentas."
2. **`_fecha_etapa`** (linha 336): "no fim de cada etapa o guia olha a mediana da
   segunda metade, quando a FC já respondeu, e decide: acima da zona reduz 0,5 km/h,
   abaixo aumenta, dentro mantém." Aponte as exceções, que vieram de testes reais:
   - pouca leitura válida: mantém (linha 345);
   - corrida com FC muito baixa: leitura suspeita, mantém (linha 354);
   - etapa curta: a FC não teve tempo de subir, mantém (linha 361).

**Abrir:** [`guia/executar.py`](../guia/executar.py), `modo_ao_vivo` (linha 313).

**Dizer:** "No treino real, o guia lê a telemetria do ThingsBoard pela API REST
(linha 369) e manda cada etapa ao painel por RPC (`rpc`, linha 320). Se o painel
cai, a etapa fica pendente e é reenviada com o tempo que falta quando ele volta
(linha 396)."

**(se der tempo)** Simulação rápida, sem hardware:

```powershell
python guia/executar.py simular --treino teste_1min --idade 22 --fc-repouso 62
```

Ele imprime as etapas e as decisões ("etapa de 20 s é curta para a FC responder;
plano mantido") e grava um CSV e uma figura em `dados/guia/` com o prefixo
`SIMULADO_`. A figura pode ser aberta na hora para mostrar a sessão simulada.

## 5. Treino do modelo (2 min)

**Abrir:** [`guia/treinar_modelo.py`](../guia/treinar_modelo.py)

1. **Candidatos** — `CANDIDATOS` (linha 64): "comparamos a mediana por velocidade, a
   regressão linear e um gradient boosting com restrição monotônica: a FC prevista
   nunca cai quando a velocidade sobe."
2. **Validação justa** — `avalia_publico` (linha 129): "`GroupKFold` separa por
   pessoa; ninguém aparece no treino e no teste ao mesmo tempo."
3. **Correção com dados reais** — `ajusta_correcao` (linha 158) e `CORRECAO_MIN`
   (linha 61): "nas nossas coletas o modelo público previu ~40 BPM acima; somamos
   uma correção constante, limitada a −20 BPM por segurança".

**Abrir:** [`tools/preparar_dados_reais.py`](../tools/preparar_dados_reais.py), linhas 49 a 58.

**Dizer:** "Aqui estão os critérios para uma etapa virar dado de treino: pelo menos
120 s, 60% de leituras válidas, deriva de até 8 BPM/min, e etapas de recuperação,
desaquecimento e alerta ficam de fora."

**Abrir:** a figura [`docs/figuras/v3_modelo_fc_combinado.png`](figuras/v3_modelo_fc_combinado.png):
"o efeito da correção nas previsões".

## 6. App do participante (1 min)

**Abrir:** [`app/servidor.py`](../app/servidor.py), da linha 541 em diante.

**Dizer:** "É uma API FastAPI. Cada tela do app chama uma rota: cadastro
(`/api/voluntarios`), plano (`/api/plano`), checagem do equipamento
(`/api/checagem`), início e fim da sessão (`/api/sessoes`) e histórico."

**Apontar:** `inicia` (linha 334): "ao iniciar, o servidor roda
`tools/coletar_sessao.py`, que conduz o guia, exporta os dados do ThingsBoard e já
trata a sessão para o histórico".

**(se der tempo)** [`app/web/app.js`](../app/web/app.js): `telaTreino` (linha 695)
e `telaAoVivo` (linha 831), as telas que aparecem no celular.

## 7. Fechamento (30 s)

**Abrir:** [`docs/README.md`](README.md): "os relatórios de cada entrega (V0, V1, V2)
estão em `docs/entregas`, e cada pasta tem um README explicando os scripts".

## Perguntas prováveis e onde responder

| Pergunta | Onde mostrar |
|---|---|
| Como o BPM é calculado? | `bracadeira.ino`, `processaPPG` |
| O que acontece sem internet? | `painel.ino`, `atualizaAlertaLocal`; `executar.py`, reenvio da etapa |
| Por que RPC? | `painel.ino`, `mqttCallback`; `executar.py`, `rpc` |
| Como a velocidade é escolhida? | `nucleo.py`, `velocidade_para` e o comando `plano` |
| Como evitam leitura errada do sensor? | `nucleo.py`, `_fecha_etapa` (cobertura, plausibilidade, etapa curta) |
| Como validaram o modelo? | `treinar_modelo.py`, `GroupKFold` e avaliação deixando um voluntário de fora |
| Onde ficam os dados dos voluntários? | `dados/reais/`, fora do Git; só o código (V0x) identifica a pessoa |
