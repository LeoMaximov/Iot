# Firmware

Duas placas ESP32, cada uma com um sketch do Arduino:

| Pasta | Placa | O que faz |
|---|---|---|
| `bracadeira/` | ESP32 no braço | lê o MAX30102 (PPG → BPM) e o MMA8453Q (passadas → SPM) e envia 10 pacotes/s por ESP-NOW |
| `painel/` | ESP32 com o display TFT ST7789, fixo na esteira | mostra BPM, etapa e velocidade-alvo, dá o alerta "FC ALTA" e publica no ThingsBoard por MQTT |
| `TFT_eSPI_User_Setup.h` | — | pinagem do display, copiada para dentro da biblioteca TFT_eSPI |

`bracadeira/pacote.h` e `painel/pacote.h` são cópias do mesmo arquivo (formato do pacote ESP-NOW) e precisam ser mantidas iguais. Pinagem, endereços I2C e MACs estão em [`docs/hardware.md`](../docs/hardware.md).

## Preparar o ambiente

Com o [arduino-cli](https://arduino.github.io/arduino-cli/) (ou os mesmos passos pela Arduino IDE 2):

```powershell
winget install ArduinoSA.CLI
arduino-cli config init
arduino-cli config add board_manager.additional_urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
arduino-cli core update-index
arduino-cli core install esp32:esp32
arduino-cli lib install "SparkFun MAX3010x Pulse and Proximity Sensor Library" PubSubClient ArduinoJson TFT_eSPI
```

Configurações locais, que não vão para o Git:

1. Copie `painel/secrets.example.h` para `painel/secrets.h` e preencha Wi-Fi (2,4 GHz), servidor MQTT e token do dispositivo. Com o ThingsBoard Cloud, o servidor é `mqtt.thingsboard.cloud`.
2. Preencha a pinagem do display em `TFT_eSPI_User_Setup.h` (veja `docs/hardware.md`) e copie o arquivo por cima do `User_Setup.h` da biblioteca TFT_eSPI.

## Compilar e gravar

Rode da raiz do repositório e troque as portas pelas suas (`python tools/serial_logger.py --listar` mostra as disponíveis):

```powershell
arduino-cli compile --fqbn esp32:esp32:esp32 firmware/bracadeira
arduino-cli upload  --fqbn esp32:esp32:esp32 -p COM5 firmware/bracadeira
arduino-cli compile --fqbn esp32:esp32:esp32 firmware/painel
arduino-cli upload  --fqbn esp32:esp32:esp32 -p COM6 firmware/painel
```

`esp32:esp32:esp32` é a placa genérica "ESP32 Dev Module"; ajuste se o modelo for outro. O Arduino exige que o `.ino` tenha o nome da pasta (`bracadeira/bracadeira.ino`, `painel/painel.ino`).

> Até a V2 estas pastas se chamavam `emissora/` (braçadeira) e `receptora/` (painel). Os nomes antigos continuam no código (`MAC_RECEPTORA`) e nas mensagens da serial.

## Primeira execução

Como o circuito foi recebido já montado, valide nesta ordem. Os campos a anotar estão em `docs/hardware.md`.

1. **Braçadeira sozinha no USB.** A serial deve listar os dois sensores na varredura I2C e mostrar magnitude em repouso perto de 1,00 g.
2. **Painel sozinho no USB.** Anote o MAC impresso e compare com `MAC_RECEPTORA` em `bracadeira/bracadeira.ino`. O display deve desenhar a interface.
3. **Os dois ligados.** O círculo da esquerda no título do painel fica verde. A braçadeira procura sozinha o canal Wi-Fi em que o painel está; isso leva alguns segundos após ligar.
4. **Com o ThingsBoard no ar.** O círculo da direita fica verde e a aba "Latest telemetry" do dispositivo atualiza a cada segundo.

Depois de gravado, o painel não precisa do computador: basta uma fonte USB e o Wi-Fi.

## Comunicação

### ESP-NOW (braçadeira → painel)

Pacote de 46 bytes definido em `pacote.h`, enviado a 10 Hz para o MAC do painel, com confirmação (ACK) na camada MAC.

| Campo | Tipo | Significado |
|---|---|---|
| `versao` | uint8 | versão do formato (2) |
| `seq` | uint32 | contador de pacotes, usado pelo painel para medir perda |
| `t_ms` | uint32 | relógio da braçadeira no envio |
| `bpm` | float | média dos 4 últimos batimentos; 0 = sem leitura |
| `irValue` | int32 | última amostra bruta do PPG |
| `ax`, `ay`, `az` | float | aceleração em g |
| `spm` | float | passadas por minuto; 0 = parado |
| `passos` | uint32 | passadas desde o boot |
| `latencia_us` | uint32 | tempo entre o envio e o ACK do pacote anterior |
| `falhas_envio` | uint32 | envios sem ACK desde o boot |
| `contato` | uint8 | 1 = sensor óptico encostado na pele |

O painel fica no canal do roteador Wi-Fi. A braçadeira não conhece esse canal: quando fica 2 s sem ACK, passa a testar um canal a cada envio até o ACK voltar.

### MQTT (painel → ThingsBoard)

| Item | Valor |
|---|---|
| Broker | ThingsBoard, porta 1883, sem TLS |
| Autenticação | token do dispositivo como usuário MQTT, senha vazia |
| Telemetria | publica em `v1/devices/me/telemetry`, 1 mensagem por segundo |
| Comandos | assina `v1/devices/me/rpc/request/+`, responde em `v1/devices/me/rpc/response/<id>` |

Exemplo de telemetria durante um treino:

```json
{"enlace":true,"bpm":92.5,"spm":141.2,"ir":108345,"contato":true,"rssi":-54,
 "latencia_ms":1.84,"falhas_envio":0,"passos":312,"pacotes_rx":2210,
 "pacotes_perdidos":7,"perda_pct":0.3,"concluido":false,"alerta_local":false,
 "etapa":2,"vel_alvo":6.0}
```

Sem pacotes da braçadeira há mais de 1 s, o painel publica `"enlace":false` e omite os valores de sensor. `etapa` e `vel_alvo` só aparecem com uma etapa ativa.

Comandos RPC aceitos:

| Método | Quem envia | Efeito |
|---|---|---|
| `definirEtapa` | `guia/` a cada troca de etapa | nome, velocidade, duração, faixa de BPM e limite do alerta da etapa |
| `encerrarTreino` (ou `concluirTreino`) | `guia/` no fim | tela de conclusão; congela a contagem de passos |
| `reiniciarTreino` | dashboard | volta à tela normal e zera a contagem |

O painel publica uma mensagem por segundo enquanto está ligado, com ou sem treino. No plano gratuito do ThingsBoard Cloud isso pesa na cota mensal: desligue o painel quando não estiver em uso.
