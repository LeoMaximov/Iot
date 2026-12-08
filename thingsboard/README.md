# ThingsBoard

O painel publica a telemetria e recebe os comandos do guia pelo ThingsBoard.

## ThingsBoard Cloud (em uso)

- O painel conecta em `mqtt.thingsboard.cloud`, porta 1883, com o token do dispositivo (em `firmware/painel/secrets.h`).
- O servidor do app, o guia e os scripts de `tools/` usam a API REST com a conta da equipe. As credenciais ficam só em variáveis de ambiente do terminal que roda o servidor: `TB_URL`, `TB_USUARIO` e `TB_SENHA`. Nunca as coloque em arquivos do projeto.
- O plano gratuito tem cota mensal de mensagens e de pontos de dados. O painel publica 1 mensagem por segundo enquanto está ligado: desligue-o quando não estiver em uso.

## Registrar o dispositivo numa conta nova (ThingsBoard Cloud)

Cada conta do ThingsBoard tem os próprios dispositivos, dados e dashboards. Dispositivo e dados não passam de uma conta para outra. Para usar uma conta nova:

1. **Criar a conta** em <https://thingsboard.cloud>, pelo próprio site. Confirme o e-mail e entre.
2. **Definir as credenciais no terminal** (PowerShell, na pasta do projeto). Elas ficam só nesse terminal; não as salve em arquivo.

   ```powershell
   $env:TB_URL = "https://thingsboard.cloud"
   ```
   ```powershell
   $env:TB_USUARIO = "<e-mail da conta nova>"
   ```
   ```powershell
   $env:TB_SENHA = "<senha da conta nova>"
   ```

3. **Criar o dispositivo e pegar o token:**

   ```powershell
   python tools/tb_provisionar.py
   ```

   O comando cria o dispositivo "GCP-Esteira Painel", ou usa o que já existir, e imprime o `ID` e o `Token`. Copie o token do terminal; não o cole no chat nem em arquivos de documentação.

4. **Atualizar o firmware do painel.** Abra `firmware/painel/secrets.h` (fica fora do Git) e confira:

   ```cpp
   #define TB_SERVER "mqtt.thingsboard.cloud"
   #define TB_PORT   1883
   #define TB_TOKEN  "<token copiado no passo 3>"
   ```

   Regrave o painel, porque o token fica dentro do programa. Com o `arduino-cli`, o comando está em [`firmware/README.md`](../firmware/README.md#compilar-e-gravar); o `secrets.h` precisa estar atualizado antes.

5. **Conferir a conexão.** Com o painel ligado e no Wi-Fi, o ponto do MQTT no display fica verde. No ThingsBoard, abra o dispositivo "GCP-Esteira Painel" → aba **Latest telemetry**: os valores (por exemplo `bpm`, `rssi`) atualizam a cada segundo.

6. **Refazer o dashboard** na conta nova, como descrito abaixo. A exportação `dashboard_gcp_esteira.json` é só um backup; ela não vem com a conta.

7. **Atualizar o servidor do app.** Use as mesmas três variáveis do passo 2 no terminal que roda `python app/servidor.py`, e reinicie o servidor. Sem isso, a checagem e o histórico continuam lendo a conta antiga.

Se for preciso manter a conta antiga, não altere nada nela. Os dados lá expiram sozinhos conforme os dias de armazenamento do plano. Exporte antes com `tools/tb_export.py`, se precisar deles.

## ThingsBoard local (alternativa, usada na V1)

Requer o Docker Desktop aberto e cerca de 4 GB de RAM livres.

```powershell
cd thingsboard
docker compose run --rm -e INSTALL_TB=true -e LOAD_DEMO=true thingsboard-ce   # só na primeira vez
docker compose up -d
cd ..
python tools/tb_provisionar.py     # cria o dispositivo e imprime o token
```

- Interface: <http://localhost:8080>, usuário `tenant@thingsboard.org`, senha `tenant`.
- O painel e o PC precisam estar na mesma rede Wi-Fi de 2,4 GHz. Em `secrets.h`, `TB_SERVER` é o IPv4 do PC nessa rede (`ipconfig`).
- Se o painel não conectar ao MQTT, libere a porta no firewall do Windows (PowerShell como administrador):
  `New-NetFirewallRule -DisplayName "ThingsBoard MQTT" -Direction Inbound -Protocol TCP -LocalPort 1883 -Action Allow`

## Dashboard

No ThingsBoard, crie um dashboard "GCP-Esteira V1" com o dispositivo "GCP-Esteira Painel" como fonte de dados. Os nomes dos widgets podem variar um pouco entre versões:

1. Gráfico de série temporal com `bpm`.
2. Gráfico de série temporal com `spm`.
3. Cartões de valor com `bpm`, `spm` e `passos`.
4. Gráfico de série temporal com `rssi` e outro com `latencia_ms` e `perda_pct`.
5. Dois botões de comando RPC, com os métodos `concluirTreino` e `reiniciarTreino`.

Depois exporte o dashboard (menu do dashboard → exportar) para `thingsboard/dashboard_gcp_esteira.json`.

O formato da telemetria e dos comandos está em [`firmware/README.md`](../firmware/README.md#comunicação).
