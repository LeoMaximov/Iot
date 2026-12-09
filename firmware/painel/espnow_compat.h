
#pragma once
#include <Arduino.h>
#include <esp_now.h>


void trataPacoteRecebido(const uint8_t *dados, int len, int rssi);

#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
static void cbRecebimentoEspNow(const esp_now_recv_info_t *info, const uint8_t *dados, int len) {
  int rssi = (info && info->rx_ctrl) ? info->rx_ctrl->rssi : 0;
  trataPacoteRecebido(dados, len, rssi);
}
#else
static void cbRecebimentoEspNow(const uint8_t *mac, const uint8_t *dados, int len) {
  (void)mac;
  trataPacoteRecebido(dados, len, 0);
}
#endif
