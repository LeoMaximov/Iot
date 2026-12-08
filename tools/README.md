# tools/

Scripts de linha de comando. Rode todos da raiz do repositório, depois de `pip install -r tools/requirements.txt`. Os que falam com o ThingsBoard leem `TB_URL`, `TB_USUARIO` e `TB_SENHA` do terminal.

| Script | Para quê |
|---|---|
| **Treino com participantes** | |
| `voluntarios.py` | cadastro dos participantes (`dados/reais/voluntarios.csv`); só código, dados físicos e a data da autorização |
| `teste_esteira.py` | teste real pelo terminal: confere tudo, mostra o plano, pede as confirmações de segurança e roda a coleta |
| `coletar_sessao.py` | conduz uma sessão completa: guia ao vivo, exportação do ThingsBoard e tratamento. O app (`app/servidor.py`) roda este script para cada treino |
| `preparar_dados_reais.py` | trata as sessões de `dados/reais/` e monta a tabela de treino do modelo |
| **ThingsBoard** | |
| `tb_provisionar.py` | cria o dispositivo do painel e mostra o token (vai em `firmware/painel/secrets.h`) |
| `tb_export.py` | baixa para CSV as séries que o ThingsBoard armazenou |
| `tb_comum.py` | funções compartilhadas pelos scripts acima (não roda sozinho) |
| **Bancada e V1** | |
| `serial_logger.py` | grava em CSV o que o firmware imprime na serial |
| `plot_coleta.py` | gera as figuras e o resumo de uma coleta (saída em `docs/figuras/`) |
| `teste_alerta.py` | teste de bancada do alerta "FC ALTA" do painel |
| `simula_coleta.py` | gera uma coleta **sintética** para testar `plot_coleta.py` sem hardware |

O passo a passo da coleta com participantes está em [`docs/coleta_dados.md`](../docs/coleta_dados.md).

## Coleta de bancada e gráficos (V1)

O firmware imprime linhas `CSV,<tipo>,...` na serial. O `serial_logger.py` grava cada tipo em um arquivo:

| Tipo | Origem | Taxa | Conteúdo |
|---|---|---|---|
| `E` | braçadeira no USB | 50 Hz | sinal bruto do acelerômetro e do PPG, passadas e batimentos detectados |
| `R` | painel no USB | 10 Hz | cada pacote recebido, RSSI, perda e latência |
| `M` | painel no USB | 1 Hz | resultado de cada publicação MQTT |

```powershell
# grava 60 s do painel, registrando o valor do metrônomo como referência
python tools/serial_logger.py --porta COM6 --teste T2_140spm --ref-spm 140 --duracao 60

# baixa o que o ThingsBoard armazenou nos últimos 5 minutos, junto da mesma coleta
python tools/tb_export.py --minutos 5 --base dados/brutos/<data_hora>_T2_140spm

# gera as figuras e o resumo em docs/figuras
python tools/plot_coleta.py dados/brutos
```

Figuras geradas por coleta: aceleração com passadas detectadas, PPG com batimentos detectados, BPM e SPM no tempo contra a referência, histograma de latência do ESP-NOW, qualidade do enlace (RSSI, perda, intervalo entre pacotes) e séries armazenadas no ThingsBoard. O arquivo `<coleta>_resumo.md` traz médias, erros e percentuais prontos para o relatório.

Abrir a porta serial reinicia a ESP32; use `--sem-reset` para evitar.

### Protocolo de testes da V1

| Teste | Procedimento | Placa no USB |
|---|---|---|
| T1 Repouso | 2 min sentado. Referência: oxímetro, relógio ou pulso contado em 60 s (`--ref-bpm`) | braçadeira |
| T2 Cadência | Metrônomo em 100, 140 e 170 SPM, 60 s cada, uma gravação por cadência (`--ref-spm`) | braçadeira, depois painel |
| T3 Esteira | 5 a 10 min: caminhada, trote, caminhada, com o ThingsBoard no ar | painel |
| T4 Comunicação | 5 min parado a 1 m e depois a 3 m do painel | painel |

Os limiares de passada (`LIMIAR_PASSO_G`, `PASSOS_POR_PICO`) e de contato (`LIMIAR_CONTATO_IR`) em `firmware/bracadeira/bracadeira.ino` são valores iniciais. Ajuste-os olhando as figuras de T1 e T2 antes de fazer T3.

### Testar os scripts sem hardware

```powershell
python tools/simula_coleta.py --spm 140
python tools/plot_coleta.py dados/simulados --saida dados/simulados/figuras
```

Isso gera um sinal **sintético**, fora do Git, e toda figura sai carimbada "DADOS SIMULADOS". Serve só para conferir os scripts; não usar no relatório.
