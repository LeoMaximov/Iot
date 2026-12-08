# Projeto da API do aplicativo (passo 2)

Contrato entre o app no celular (PWA) e o servidor no notebook. A implementação
(passos 3 a 5) segue este documento; uma mudança de contrato muda este arquivo
primeiro.

**Situação:** o servidor está em `app/servidor.py` (passo 4) e as telas em
`app/web/` (passo 5). Sem código, o app mostra só "Entrar" e "Cadastrar". Depois
de entrar, a área do participante tem quatro abas, embaixo: **Início** (treino
em andamento ou próximo treino, último treino e números), **Treinar** (escolha do
treino, plano, checagem, segurança e o treino ao vivo), **Histórico** (resumo,
lista e detalhe com gráficos) e **Perfil** (dados, zonas de FC, sair e apagar os
dados). Cada participante só vê e só treina com o próprio código. O app é
um PWA: no celular, "Adicionar à Tela de Início" (Safari) ou "Instalar app"
(Chrome). As telas vão com `Cache-Control: no-cache`, então uma correção chega
na próxima abertura.

**Sem cabo:** o app não usa o USB do painel. A checagem lê braçadeira e
contato da telemetria do ThingsBoard, e o treino roda pela nuvem; o painel só
precisa de energia e Wi-Fi. A gravação serial em 10 Hz continua disponível
pelo terminal (`--porta` em `coletar_sessao.py` e `teste_esteira.py`).
Testado em 03/12: uma coleta real curta sem porta foi até `concluida`, com
exportação do ThingsBoard (253 pontos) e tratamento usando o BPM do ThingsBoard.

**Testado com o hardware (03/12/2026):** painel no COM8, Wi-Fi de 2,4 GHz e
ThingsBoard Cloud. A checagem pelo app aprovou credenciais, cadastro, porta e
ThingsBoard (a versão sem porta, pelo ThingsBoard, deu o mesmo resultado), e reprovou o contato com a pele (braçadeira sem ninguém), o que
bloqueia o início, como previsto. Um treino real curto (Validação, 1/10) pela
coleta foi até `concluida`: gravação serial, 5 etapas entregues ao painel por
RPC (uma reenviada após 20 s de MQTT caído), exportação do ThingsBoard (207
pontos), tratamento, histórico e ZIP no app. Falta um início pelo app com
alguém usando a braçadeira.

```powershell
python app/servidor.py
```

O servidor usa as credenciais do ThingsBoard do terminal em que foi iniciado
(`TB_URL`, `TB_USUARIO`, `TB_SENHA`). Sem elas, só ensaios funcionam.

## Decisões

| Tema | Decisão | Por quê |
|---|---|---|
| Servidor | FastAPI + Uvicorn em `app/servidor.py`, porta 8000, escutando só em `127.0.0.1` | O Tailscale Funnel conecta localmente; nada fica exposto na rede do hotspot por acidente |
| Link público | Tailscale Funnel: `https://lucas.tail89557d.ts.net`, HTTPS com certificado Let's Encrypt renovado pelo Tailscale | Endereço fixo: o app é instalado uma vez no celular. O túnel rápido da Cloudflare mudava de endereço a cada abertura |
| Modo sem internet | `python app/servidor.py --rede` escuta em `0.0.0.0` | Plano B pelo IP do notebook no hotspot |
| Origem | O próprio servidor entrega as telas e a API | Mesma origem: sem CORS, sem chave no navegador |
| Coleta | O servidor inicia `tools/coletar_sessao.py` como processo filho | Reaproveita o fluxo testado; o servidor só orquestra |
| Sessão única | Uma coleta por vez, com trava em arquivo | Há um painel só; dois guias misturariam comandos |
| Estado ao vivo | Arquivos locais escritos pelo guia e pela coleta, lidos pelo servidor | Não depende da nuvem nem gasta cota de leitura |
| Acesso | Só o código do participante (por exemplo, V03). Sem PIN, sem senha e sem login da equipe | Decisão da equipe para a apresentação: menos atrito. O risco está em Segurança |
| Erros | JSON `{"erro": "<codigo>", "mensagem": "<texto para a tela>"}` | O app mostra `mensagem` sem tradução |

## Acesso

- O participante digita o código na tela inicial. `POST /api/entrar` só confere
  se o código existe; o app guarda o código em `localStorage` (até "Sair", no
  Perfil) e o usa em todas as rotas do participante.
- Não há lista de participantes: o app nunca mostra outros códigos. O treino é
  sempre do código que entrou.
- O treino ao vivo só aparece para o dono (`?codigo=`). Para os outros, a rota
  diz só que a esteira está em uso, e só o dono encerra pelo app.
- O cadastro fica aberto a quem abrir o app; ao cadastrar, o aparelho entra com
  o código novo.
- Não há tokens nem arquivo de PINs.

## Rotas

### Entrada

| Método | Rota | Corpo | Resposta |
|---|---|---|---|
| POST | `/api/entrar` | `{"codigo": "V03"}` | `{"codigo": "V03"}`, ou `404 codigo_inexistente` |
| GET | `/api/estado` | | `{"servidor": "ok", "sessao_ativa": bool, "versao_codigo", "credenciais_tb": bool}` |

### Cadastro

| Método | Rota | Corpo / parâmetros | Resposta |
|---|---|---|---|
| POST | `/api/voluntarios` | `{"idade", "sexo", "peso_kg", "altura_cm", "fc_repouso", "vel_max", "consentimento": true}` | `201 {"id": "V04"}` |
| GET | `/api/participantes/{codigo}` | | perfil: `{"id", "idade", "sexo", "peso_kg", "altura_cm", "fc_repouso", "vel_max", "consentimento", "fc_max", "limite_alerta", "zonas": [{"zona", "bpm_min", "bpm_max"}]}` |
| PATCH | `/api/participantes/{codigo}` | `{"peso_kg"?, "fc_repouso"?, "vel_max"?}` | o perfil atualizado (com as zonas novas) |

- O código é o próximo livre (`V` + 2 dígitos). A data de consentimento é a do
  dia; sem `consentimento: true`, `422 sem_consentimento`.
- A validação é `voluntarios.valida()`, a mesma do terminal: `422 cadastro_invalido`
  com a lista de problemas.

### Treino

| Método | Rota | Corpo / parâmetros | Resposta |
|---|---|---|---|
| GET | `/api/treinos` | | `[{"id", "etapas", "duracao_s", "zona_max", "perfil": [{"zona", "dur_s"}]}]` (`perfil`: uma entrada por etapa, desenha a miniatura do treino) |
| GET | `/api/checagem?voluntario=V03` | | `{"itens": [{"item", "estado": "ok"\|"aviso"\|"falha", "texto"}], "pode_iniciar": bool}` |
| GET | `/api/plano?voluntario=V03&treino=validacao&fc_repouso=64` | | `{"fc_max", "limite_alerta", "duracao_s", "etapas": [{"i", "nome", "zona", "vel", "dur", "bpm_min", "bpm_max", "inicio_s"}]}` |
| POST | `/api/sessoes` | `{"voluntario", "treino", "fc_repouso"?, "nota"?, "ensaio"?, "escala"?, "confirmacoes": {"acompanhante": true, "botao_parada": true, "clipe": true}}` | `202 {"sessao": "<pasta>"}` |
| GET | `/api/sessoes/atual?codigo=V03` | | do dono: estado ao vivo (abaixo, com `"propria": true`); de outro código ou sem código: `{"sessao_ativa": true, "propria": false}` durante um treino e `204` fora dele |
| POST | `/api/sessoes/atual/encerrar` | `{"codigo": "V03"}` | `202`: o guia encerra salvando; `403 outra_pessoa` se o treino for de outro código |

- **Checagem:** as verificações do `teste_esteira.py` sem porta: credenciais,
  cadastro, ThingsBoard recebendo o painel, e braçadeira (pacotes/s) e contato
  com a pele pelos últimos ~12 s de telemetria. Durante uma sessão:
  `409 sessao_ativa`.
- **Início:** recusa com `409 sessao_ativa` se já houver coleta,
  `422 confirmacao_faltando` se alguma das três confirmações não for `true`, e
  `422 checagem_falhou` se a checagem dos últimos 2 min não tiver passado. A
  checagem é refeita na hora do início se for mais antiga.
- **Ensaio** (`"ensaio": true`): usuário simulado, em tempo real, sem esteira,
  painel nem ThingsBoard. Não pede confirmações nem checagem. Serve para
  testar o app e como plano B na apresentação. A pasta termina em `_ENSAIO` e
  fica fora do histórico e do treino do modelo.
- **Escala** (`0.05` a `1.0`, padrão `1.0`): encurta todas as etapas (ensaios curtos).
- **Início:** a resposta sai quando a pasta da sessão existe (até 15 s). Se a
  coleta morre antes disso (por exemplo, sem credenciais), `422 coleta_falhou`
  com a mensagem e as últimas linhas do console.
- **Encerramento:** cria o arquivo de parada; o guia encerra no segundo
  seguinte, avisa o painel e salva. Sem coleta ativa, `409 sem_sessao_ativa`.

**Estado ao vivo** (`GET /api/sessoes/atual`, o app consulta a cada 2 s):

```json
{
  "sessao": "20261205_101500_V03_validacao",
  "fase": "guia",
  "propria": true,
  "voluntario": "V03",
  "treino": "validacao",
  "ensaio": false,
  "inicio": "2026-12-05T10:15:00",
  "sessao_ativa": true,
  "parada_pedida": false,
  "mensagem": null,
  "avisos": [],
  "t": 412,
  "etapa": {"i": 3, "n": 5, "nome": "MODERADO", "vel": 8.5, "restante_s": 68,
            "dur_s": 240, "bpm_min": 153, "bpm_max": 166},
  "bpm": 158.0,
  "spm": 162.0,
  "situacao": "na_zona",
  "alerta_guia": false,
  "alerta_local": false,
  "painel_online": true,
  "painel_ultimo_s": 1.2,
  "ultimo_evento": "decisao: MODERADO: mediana 158 BPM na zona; plano mantido",
  "progresso_atraso_s": 0.4,
  "console": ["...últimas 20 linhas da saída da coleta..."]
}
```

`fase` segue a ordem `preparando` → `guia` → `exportando`
→ `tratando` → `concluida`, ou termina em `erro` (com `mensagem`) ou `cancelada`
(parada antes de o guia começar). Em `erro`, `console` traz a mensagem que antes
só aparecia no terminal (a falha da V03 em 2/12). Os campos do guia (`t`,
`etapa`, `bpm`...) só aparecem depois do primeiro segundo do guia. Depois do
fim, a rota continua devolvendo a última sessão (com `sessao_ativa: false`) até
outra começar. `etapa.dur_s` (duração da etapa) desenha o anel do tempo
restante; coletas iniciadas antes desse campo não o mandam, e o app mostra só o
texto. `progresso_atraso_s` cresce sozinho entre consultas: o app o ignora ao
decidir se a tela parada precisa ser redesenhada. `avisos` lista falhas que não derrubam a sessão (exportação,
tratamento). Uma coleta iniciada pelo terminal com `--porta` passa também por
`gravando_serial`, que o app mostra como "Preparando".

`painel_online` é falso quando a última telemetria do painel tem mais de 5 s. O
app mostra **"Painel sem conexão há N s"** em vermelho: foi a falha que ninguém
viu na sessão de 35 min. Se o próprio guia parar de gravar o progresso
(`progresso_atraso_s` acima de 5), o servidor soma o atraso a `painel_ultimo_s`
e marca o painel como sem conexão.

Se o servidor for reiniciado no meio de um treino, ele reencontra a coleta pelo
PID gravado em `.trava` e segue mostrando o estado e aceitando o encerramento.

### Histórico do participante

| Método | Rota | Resposta |
|---|---|---|
| GET | `/api/participantes/{codigo}/sessoes` | `[{"sessao", "data", "treino", "duracao_s", "cobertura_bpm_pct", "tempo_na_zona_pct", "alertas", "segundos_alerta_local", "estado", "processada"}]`, mais recentes primeiro, sem ensaios |
| GET | `/api/participantes/{codigo}/sessoes/{sessao}` | `{"sessao", "metadados", "resumo": {...o item da lista, "qualidade": <qualidade.json>}, "etapas": [...], "serie": {"t": [...], "bpm": [...], "vel": [...], "bpm_min": [...], "bpm_max": [...]}, "eventos": [{"t", "tipo", "texto"}]}`, série reduzida a no máximo 1.200 pontos |
| GET | `/api/participantes/{codigo}/sessoes/{sessao}/baixar` | ZIP da pasta da sessão |
| DELETE | `/api/participantes/{codigo}` | Corpo `{"confirmar": "<o mesmo código>"}`. Apaga as pastas da pessoa e a linha do cadastro. Devolve `{"apagadas": n, "aviso": "a cópia no ThingsBoard expira em até 30 dias"}` |

- `tempo_na_zona_pct`: segundos com BPM válido dentro da faixa da etapa, sobre
  os segundos com BPM válido. Sessões ainda sem tratamento mostram a série do
  registro do guia.
- `{codigo}` precisa casar com `^V\d{2,3}$` e existir no cadastro.
- `{sessao}` precisa casar com `^\d{8}_\d{6}_V\d{2,3}_[a-z]+$` e pertencer ao
  código da rota; qualquer outra coisa é `404`. A expressão impede caminhos como
  `../` antes de qualquer acesso ao disco.

### Arquivos estáticos

`/` → `app/web/index.html`; `/app.js`, `/estilo.css`, `/manifest.webmanifest`,
`/sw.js`, `/icones/*`. O service worker guarda só esses arquivos; respostas de
`/api/` nunca vão para o cache.

### Códigos de erro

| HTTP | `erro` | Quando |
|---|---|---|
| 403 | `outra_pessoa` | encerrar o treino de outro código |
| 404 | `codigo_inexistente` | código fora do padrão ou não cadastrado |
| 404 | `sessao_inexistente` | sessão fora do padrão, de outro código ou apagada |
| 404 | `nao_encontrado` | rota inexistente |
| 409 | `sessao_ativa` | iniciar, checar ou apagar durante um treino |
| 409 | `sem_sessao_ativa` | encerrar sem treino |
| 409 | `checagem_em_andamento` | duas checagens ao mesmo tempo |
| 422 | `entrada_invalida` | corpo ou parâmetro com tipo errado; `campos` lista quais |
| 422 | `sem_consentimento`, `cadastro_invalido` | cadastro; `problemas` lista o que corrigir |
| 422 | `treino_invalido`, `fc_repouso_invalida` | parâmetros do treino |
| 422 | `confirmacao_faltando` | `faltando` lista as confirmações |
| 422 | `checagem_falhou` | `itens` traz a checagem |
| 422 | `coleta_falhou` | a coleta morreu ao iniciar; `console` traz o motivo |
| 422 | `confirmacao_incorreta` | exclusão sem digitar o próprio código |

## Mudanças no código existente (feitas)

| Arquivo | Mudança |
|---|---|
| `guia/executar.py` | `--parar-se-existir ARQUIVO`: encerra como o Ctrl+C. `--progresso ARQUIVO`: grava a cada segundo os campos do estado ao vivo (troca atômica: escreve em `.tmp` e renomeia). Lê também `alerta_local` do ThingsBoard. No modo `simular`, `--progresso` faz a simulação andar em tempo real (ensaio pelo app) |
| `tools/coletar_sessao.py` | `--estado ARQUIVO`: grava `{"pid", "sessao", "pasta", "fase", "inicio", "mensagem", "avisos"}` a cada fase. Repassa `--parar-se-existir` e `--progresso` ao guia; a parada também vale durante a espera da gravação serial. Grava tudo o que aparece no terminal em `<sessão>/console.log` |
| `tools/teste_esteira.py` | `checagem()` devolve `[{"item", "estado", "texto"}]`; o modo terminal só imprime essa lista |
| `tools/voluntarios.py` | `proximo_codigo()`, `adiciona()`, `atualiza()`, `remove()`; `valida()` confere também a velocidade máxima (4 a 20 km/h) |
| `tools/requirements.txt` | `fastapi`, `uvicorn` |

Arquivos de controle em `dados/reais/` (fora do Git): `.sessao_atual.json`
(estado da coleta), `.progresso.json` (estado do guia), `.console_coleta.log`
(saída da coleta), `.trava` (sessão única, com o PID) e `.parar` (encerramento).

## Segurança

- **Sem autenticação, e o endereço não é segredo.** O nome
  `lucas.tail89557d.ts.net` está nos registros públicos de certificados
  (Certificate Transparency), que robôs varrem. O app não lista os códigos, mas
  eles são sequenciais (V01, V02...): quem chegar ao link e adivinhar um código
  pode abrir o histórico dessa pessoa, baixá-lo, apagá-lo e iniciar treinos com
  ele. Por isso: o Funnel fica **desligado** fora do uso
  (`tailscale funnel --https=443 off`) e é religado com `tailscale funnel --bg 8000`
  só durante a apresentação ou a coleta; o endereço continua o mesmo. Com o
  servidor parado, o link responde com erro e não mostra dado nenhum.
- No modo `--rede`, qualquer aparelho no hotspot tem o mesmo acesso.
- Nenhum dado de saúde vai para o armazenamento do navegador; só o código fica
  em `localStorage`, até "Sair". Em celular compartilhado, saia ao terminar.
- Os logs do servidor não registram o corpo das requisições (o log de acesso do
  Uvicorn está desligado).
- A documentação automática do FastAPI (`/docs`, `/openapi.json`) está desligada.
- As credenciais do ThingsBoard continuam só nas variáveis de ambiente do notebook.

## Fora do escopo

- Controlar a esteira (o painel não comanda a esteira).
- Mais de um painel ou mais de uma sessão ao mesmo tempo.
- Mover a decisão do treino para a nuvem (trabalho futuro já registrado no plano).
