
#pragma once
#include <stdint.h>

#define PACOTE_VERSAO 2


#define LATENCIA_INVALIDA 0xFFFFFFFFu

typedef struct __attribute__((packed)) {
  uint8_t  versao;      
  uint32_t seq;        
  uint32_t t_ms;         
  float    bpm;          
  int32_t  irValue;      
  float    ax;           
  float    ay;
  float    az;
  float    spm;          
  uint32_t passos;       
  uint32_t latencia_us;  
  uint32_t falhas_envio; 
  uint8_t  contato;      
} pacote_t;
