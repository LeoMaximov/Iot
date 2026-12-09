// Copie este arquivo para "secrets.h" (na mesma pasta) e preencha com os dados
// da sua rede de teste. O secrets.h está no .gitignore e não deve ser versionado.
#pragma once

#define WIFI_SSID "A22"
#define WIFI_PASS "leonardo1"

// IP do computador que roda o ThingsBoard (ipconfig -> Endereço IPv4),
// na mesma rede Wi-Fi do painel.
#define TB_SERVER "192.168.0.10"
#define TB_PORT   1883

// Token de acesso do dispositivo criado no ThingsBoard
// (ou impresso por tools/tb_provisionar.py).
#define TB_TOKEN  "OL14pQcyLknKR6sAlZmu"
 // export TB_USUARIO="leomaximo@alu.ufc.br"
 // export TB_SENHA="Leocarol123!"
  // export TB_URL="https://thingsboard.cloud"