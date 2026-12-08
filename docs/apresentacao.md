# Apresentação do GCP-Esteira: como subir o app e o roteiro

Guia para o dia da apresentação: ligar o hardware, subir o servidor, abrir o
link no celular e conduzir a demonstração. O contrato da API está em
[app_api.md](app_api.md); a coleta pelo terminal, em [coleta_dados.md](coleta_dados.md).

## 1. Na véspera

- [ ] Wi-Fi que estará disponível no local, **2,4 GHz**, gravado no painel
      (`firmware/painel/secrets.h`, `WIFI_SSID` e `WIFI_PASS`; depois gravar o painel).
      O notebook precisa de internet no mesmo local (pode ser outra rede).
- [ ] Painel e braçadeira carregados. O painel não precisa ficar no notebook:
      basta energia (carregador de celular ou power bank) e o Wi-Fi.
- [ ] Tailscale no notebook, logado na conta do projeto (já feito em 03/12; o
      link fixo do app é `https://lucas.tail89557d.ts.net`). Num notebook novo:
      `winget install --id Tailscale.Tailscale`, entrar na conta e rodar
      `tailscale funnel --bg 8000` uma vez; na primeira vez ele mostra um link
      para ativar o Funnel no painel do Tailscale. O executável fica em
      `C:\Program Files\Tailscale\tailscale.exe`.
- [ ] Um ensaio completo pelo app (modo "Ensaio simulado") e uma checagem real
      com o painel e a braçadeira ligados.
- [ ] Prints das telas principais, caso a rede do local falhe (plano C).

**O que o teste real de 03/12 mostrou:**

- A checagem reprova "contato com a pele" quando ninguém está usando a
  braçadeira, e o app não deixa iniciar um treino real. Para a demonstração,
  alguém precisa estar com a braçadeira no braço/dedo antes de checar.
- A braçadeira chegou ao painel ora com 2,6, ora com 9,9 pacotes/s (o
  esperado é ~10), com RSSI de −77 dBm: deixe a braçadeira a menos de 1–2 m do
  painel, sem obstáculos, e com bateria carregada.
- Pelo link público (túnel da Cloudflare e depois o Tailscale Funnel), o app abriu em HTTPS, o service worker ativou, o manifest e os
  ícones carregaram, e a checagem (~12 s) passou sem estourar o tempo.
- O MQTT do painel caiu por ~20 s numa rede com RSSI de −68 dBm. O guia reenvia
  a etapa quando o painel volta, e o app avisa "painel sem conexão". Deixe o
  painel perto do roteador.

## 2. Subir tudo (no notebook, PowerShell, na pasta do projeto)

1. Ligue a braçadeira e o painel (na tomada ou num power bank). Espere o ponto
   do MQTT no painel ficar verde (Wi-Fi + ThingsBoard).
2. Defina as credenciais do ThingsBoard **neste terminal** (elas não ficam em
   arquivo nenhum):

   ```powershell
   $env:TB_URL = "https://thingsboard.cloud"
   ```
   ```powershell
   $env:TB_USUARIO = "<e-mail da conta>"
   ```
   ```powershell
   $env:TB_SENHA = "<senha da conta>"
   ```

3. Suba o servidor:

   ```powershell
   python app/servidor.py
   ```

4. Em **outro** terminal, publique o app no link fixo:

   ```powershell
   tailscale funnel --bg 8000
   ```

   O link é sempre `https://lucas.tail89557d.ts.net`. O comando volta na hora
   (o Funnel fica rodando em segundo plano, mesmo após reiniciar o notebook,
   até ser desligado no passo 6).
5. Mostre o link (ou um QR code dele) no slide, **só para a turma presente**:
   quem chegar ao link e souber um código pode ver, iniciar e apagar treinos.

**Plano B (sem internet no notebook):** o celular entra no mesmo Wi-Fi do
notebook, e o servidor sobe com `python app/servidor.py --rede`. O link vira
`http://<IP do notebook>:8000` (o IP aparece em `ipconfig`). Sem HTTPS, o app
não instala como PWA, mas funciona no navegador. Sem internet, o painel também
não chega ao ThingsBoard: use o **ensaio simulado**.

**Plano C (nada funciona):** apresente com o ensaio simulado no próprio
notebook (`http://127.0.0.1:8000`) ou com os prints.

## 3. Instalar no celular

- **iPhone (Safari):** abrir o link → Compartilhar → "Adicionar à Tela de Início".
- **Android (Chrome):** abrir o link → menu ⋮ → "Instalar app" (ou "Adicionar
  à tela inicial").

A tela inicial do app (e a aba Perfil) também mostra esses passos. O passo a
passo completo de uso está na seção Tutorial do plano do aplicativo.

**O endereço é fixo:** quem instalou o app num ensaio não precisa instalar de
novo. Com o Funnel ou o servidor desligados, o app instalado abre mas não carrega
dados; basta ligar os dois e abrir de novo. Um ícone instalado pelo link antigo
`trycloudflare.com` não funciona mais: apague-o e instale pelo link fixo.

## 4. Roteiro da demonstração (cerca de 10 min)

| Tempo | O que mostrar | Onde |
|---|---|---|
| 0:00 | O problema: treinar na zona certa de FC sem um treinador ao lado | slide |
| 1:00 | Arquitetura: braçadeira (MAX30102 + MMA8453Q) → ESP-NOW → painel → MQTT → ThingsBoard → guia → RPC → painel | slide com o diagrama |
| 2:30 | Cadastro de um participante: o app devolve o código (V0x) e já entra; aba Perfil com as zonas de FC | celular, "Cadastrar participante" e aba Perfil |
| 3:30 | Aba Treinar: escolha do treino e plano com velocidades e faixas de BPM por etapa | celular, aba Treinar |
| 4:30 | Checagem do equipamento (painel, braçadeira, contato, ThingsBoard) e as três confirmações de segurança | celular |
| 5:30 | Treino ao vivo: etapa, velocidade, tempo restante, BPM na faixa, decisões do guia; o painel mostra o mesmo | celular + painel |
| 7:00 | Segurança: o alerta local "FC ALTA" no painel (não depende da nuvem) e o aviso "painel sem conexão" no app | painel / app |
| 8:00 | Encerrar → exportação e tratamento automáticos → aba Histórico com resumo, gráfico e etapas | celular, aba Histórico |
| 9:00 | Dados e modelo: coleta com autorização, tratamento, treino do modelo com dados reais | slide |
| 9:30 | Limites e próximos passos | slide |

**Treino na demonstração:** "Validação" com duração 1/10 (cerca de 2 min) mostra
todas as etapas sem tomar o tempo da apresentação. Se ninguém for correr, use o
**ensaio simulado** (não entra no histórico) ou um treino real com a braçadeira
no dedo, parado, avisando que as velocidades são só ilustrativas.

## 5. Limites que vale dizer

- O painel **não controla** a esteira: a velocidade é ajustada à mão.
- O acesso ao app é só pelo código do participante, sem senha: decisão para a
  apresentação. Por isso o link é compartilhado só com a turma e o Funnel é desligado no fim.
- A FC vem do sensor óptico no dedo/punho, sem cinta de referência.
- O modelo de FC por velocidade ainda tem poucos dados reais (poucos voluntários).

## 6. Ao terminar

1. Desligue o link público (o endereço continua reservado para a próxima vez):

   ```powershell
   tailscale funnel --https=443 off
   ```
2. Ctrl+C no terminal do servidor.
3. Os dados ficam em `dados/reais/` (fora do Git). A cópia no ThingsBoard expira
   em 30 dias.
