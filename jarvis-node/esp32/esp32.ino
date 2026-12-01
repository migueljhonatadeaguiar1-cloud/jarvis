#include <WiFi.h>
#include <WebServer.h>
#include <WebSocketsServer.h>
#include <LittleFS.h>
#include <ArduinoJson.h>
#include <mbedtls/md.h>
#include <ESPmDNS.h>

// Credenciais ficam SOMENTE em secrets.h (ao lado deste arquivo; fora do Git).
#include "secrets.h"

// Configure estes valores antes de compilar. O token deve ser igual a JARVIS_NODE_TOKEN no .env do PC.
static const char* AP_SSID = "JARVIS_NODE";
static const char* AP_PASSWORD = JARVIS_AP_PASSWORD;
static const char* STA_SSID = JARVIS_STA_SSID;
static const char* STA_PASSWORD = JARVIS_STA_PASSWORD;
static const char* NODE_TOKEN = JARVIS_NODE_TOKEN;

static const uint8_t MAX_CLIENTS = 5;
static const uint8_t MAX_PENDING = 8;
static const size_t MAX_FRAME_BYTES = 4096;
static const uint32_t PENDING_TIMEOUT_MS = 45000;   // aprovação de ação
static const uint32_t REQUEST_TIMEOUT_MS = 130000;  // perguntas à IA (o Hermes pode levar > 1 min)

// LED azul da placa (GPIO2 na maioria das ESP32 Dev Module).
// Aceso fixo = PC (CORE) e celular conectados. Pisca devagar = só um dos dois. Apagado = nenhum.
#ifndef JARVIS_LED_PIN
#define JARVIS_LED_PIN 2
#endif

WebServer httpServer(80);
WebSocketsServer webSocket(81);
uint8_t coreClient = 255;
uint8_t phoneClient = 255;
String clientRole[MAX_CLIENTS];
String clientChallenge[MAX_CLIENTS];
uint32_t clientConnectedAt[MAX_CLIENTS];

struct PendingRequest { String id; uint8_t phone; uint32_t startedAt; bool approval; bool used; };
PendingRequest pending[MAX_PENDING];

bool constantTimeEquals(const char* left, const char* right) {
  if (!left || !right) return false;
  const size_t a = strlen(left), b = strlen(right);
  if (a != b) return false;
  uint8_t difference = 0;
  for (size_t i = 0; i < a; ++i) difference |= static_cast<uint8_t>(left[i] ^ right[i]);
  return difference == 0;
}

String newChallenge() {
  char nonce[33];
  for (uint8_t i = 0; i < 16; ++i) snprintf(nonce + i * 2, 3, "%02x", static_cast<unsigned>(esp_random() & 0xff));
  nonce[32] = '\0';
  return String(nonce);
}

bool hmacProof(const String& nonce, char output[65]) {
  if (nonce.length() != 32) return false;
  const mbedtls_md_info_t* info = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
  unsigned char digest[32];
  if (!info || mbedtls_md_hmac(info, reinterpret_cast<const unsigned char*>(NODE_TOKEN), strlen(NODE_TOKEN), reinterpret_cast<const unsigned char*>(nonce.c_str()), nonce.length(), digest) != 0) return false;
  for (uint8_t i = 0; i < sizeof(digest); ++i) snprintf(output + i * 2, 3, "%02x", digest[i]);
  output[64] = '\0';
  return true;
}

bool isAccessPointClient(const IPAddress& address) {
  return address[0] == 192 && address[1] == 168 && address[2] == 4 && address[3] >= 2 && address[3] <= 14;
}

bool isHomeLanClient(const IPAddress& address) {
  if (WiFi.status() != WL_CONNECTED) return false;
  const IPAddress local = WiFi.localIP(), mask = WiFi.subnetMask();
  if (address == local) return false;
  for (uint8_t i = 0; i < 4; ++i) if ((address[i] & mask[i]) != (local[i] & mask[i])) return false;
  return true;
}

bool isTrustedLanClient(const IPAddress& address) {
  return isAccessPointClient(address) || isHomeLanClient(address);
}

bool isTrustedSocketClient(uint8_t client) {
  return isTrustedLanClient(webSocket.remoteIP(client));
}

bool coreOnline() { return coreClient != 255 && clientRole[coreClient] == "core"; }
bool phoneOnline() { return phoneClient != 255 && clientRole[phoneClient] == "phone"; }

void updateLed() {
  static uint32_t lastToggle = 0;
  static bool blinkState = false;
  const bool core = coreOnline(), phone = phoneOnline();
  if (core && phone) { digitalWrite(JARVIS_LED_PIN, HIGH); return; }
  if (core || phone) {
    const uint32_t now = millis();
    if (now - lastToggle >= 700) { lastToggle = now; blinkState = !blinkState; digitalWrite(JARVIS_LED_PIN, blinkState ? HIGH : LOW); }
    return;
  }
  digitalWrite(JARVIS_LED_PIN, LOW);
}

void sendPhoneStatus() {
  if (phoneClient == 255 || clientRole[phoneClient] != "phone") return;
  JsonDocument status;
  status["type"] = "status";
  status["coreConnected"] = coreClient != 255 && clientRole[coreClient] == "core";
  String output; serializeJson(status, output); webSocket.sendTXT(phoneClient, output);
}

int freePendingSlot() {
  for (uint8_t i = 0; i < MAX_PENDING; ++i) if (!pending[i].used) return i;
  return -1;
}

int findPending(const String& id) {
  for (uint8_t i = 0; i < MAX_PENDING; ++i) if (pending[i].used && pending[i].id == id) return i;
  return -1;
}

void sendError(uint8_t phone, const char* id, const char* message) {
  JsonDocument answer;
  answer["type"] = "response"; answer["id"] = id; answer["ok"] = false; answer["response"] = message;
  String output; serializeJson(answer, output); webSocket.sendTXT(phone, output);
}

void serveFile(const char* path, const char* type) {
  if (!isTrustedLanClient(httpServer.client().remoteIP())) { httpServer.send(403, "text/plain; charset=utf-8", "A interface só pode ser acessada pelo Access Point JARVIS_NODE ou pela rede local doméstica."); return; }
  File file = LittleFS.open(path, "r");
  if (!file) { httpServer.send(404, "text/plain; charset=utf-8", "Arquivo não encontrado. Envie os arquivos para LittleFS."); return; }
  httpServer.sendHeader("Cache-Control", "no-store");
  httpServer.streamFile(file, type);
  file.close();
}

void handleWebSocket(uint8_t client, WStype_t type, uint8_t* payload, size_t length) {
  if (type == WStype_CONNECTED) {
    clientRole[client] = "pending";
    clientConnectedAt[client] = millis();
    clientChallenge[client] = newChallenge();
    JsonDocument challenge;
    challenge["type"] = "challenge"; challenge["nonce"] = clientChallenge[client];
    String output; serializeJson(challenge, output); webSocket.sendTXT(client, output);
    return;
  }
  if (type == WStype_DISCONNECTED) {
    if (client == coreClient) coreClient = 255;
    if (client == phoneClient) phoneClient = 255;
    clientRole[client] = "";
    clientChallenge[client] = "";
    clientConnectedAt[client] = 0;
    for (uint8_t i = 0; i < MAX_PENDING; ++i) {
      if (pending[i].used && pending[i].phone == client) pending[i].used = false;
    }
    sendPhoneStatus();
    return;
  }
  if (type != WStype_TEXT || length == 0 || length > MAX_FRAME_BYTES) {
    if (type == WStype_BIN) webSocket.disconnect(client);
    return;
  }

  JsonDocument message;
  if (deserializeJson(message, payload, length)) { webSocket.disconnect(client); return; }
  const char* kind = message["type"] | "";

  if (clientRole[client] == "pending") {
    if (strcmp(kind, "auth") == 0) {
      const char* role = message["role"] | "";
      const char* provided = message["proof"] | "";
      char expected[65];
      if (!isTrustedSocketClient(client) || (strcmp(role, "core") != 0 && strcmp(role, "phone") != 0) || !hmacProof(clientChallenge[client], expected) || !constantTimeEquals(provided, expected)) { webSocket.disconnect(client); return; }
      clientChallenge[client] = "";
      clientConnectedAt[client] = 0;
      if (strcmp(role, "core") == 0) {
        if (coreClient != 255 && coreClient != client) webSocket.disconnect(coreClient);
        coreClient = client; clientRole[client] = "core";
        webSocket.sendTXT(client, "{\"type\":\"auth-ok\",\"role\":\"core\"}");
        Serial.println("JARVIS CORE autenticado na rede local.");
        sendPhoneStatus();
      } else {
        if (phoneClient != 255 && phoneClient != client) webSocket.disconnect(phoneClient);
        phoneClient = client; clientRole[client] = "phone";
        webSocket.sendTXT(client, "{\"type\":\"auth-ok\",\"role\":\"phone\"}");
        sendPhoneStatus();
      }
      return;
    }
    webSocket.disconnect(client);
    return;
  }

  if (clientRole[client] == "phone") {
    const char* id = message["id"] | "";
    if (strcmp(kind, "approval-response") == 0) {
      const int slot = findPending(String(id));
      if (slot < 0 || !pending[slot].approval || pending[slot].phone != client) return;
      JsonDocument answer;
      answer["type"] = "approval-response"; answer["id"] = id; answer["approved"] = static_cast<bool>(message["approved"] | false);
      String output; serializeJson(answer, output);
      if (coreClient != 255 && clientRole[coreClient] == "core") webSocket.sendTXT(coreClient, output);
      pending[slot].used = false;
      return;
    }
    if (strcmp(kind, "request") != 0 || strlen(id) == 0 || strlen(id) > 48) { webSocket.disconnect(client); return; }
    if (coreClient == 255 || clientRole[coreClient] != "core") { sendError(client, id, "O JARVIS CORE está desconectado. No PC, conecte à rede doméstica e confirme ESP32_STA_IP no .env."); return; }
    if (findPending(String(id)) >= 0) { sendError(client, id, "Identificador duplicado."); return; }
    const int slot = freePendingSlot();
    if (slot < 0) { sendError(client, id, "A ponte está ocupada. Aguarde e tente novamente."); return; }
    pending[slot] = { String(id), client, millis(), false, true };
    String forward; serializeJson(message, forward);
    if (!webSocket.sendTXT(coreClient, forward)) {
      pending[slot].used = false;
      sendError(client, id, "Falha ao encaminhar o comando ao JARVIS CORE.");
    }
    return;
  }

  if (clientRole[client] == "core" && strcmp(kind, "approval-request") == 0) {
    const char* id = message["id"] | "";
    const char* description = message["description"] | "";
    if (strlen(id) == 0 || strlen(id) > 48 || strlen(description) == 0 || strlen(description) > 500 || findPending(String(id)) >= 0) return;
    if (phoneClient == 255 || clientRole[phoneClient] != "phone") {
      JsonDocument denied; denied["type"] = "approval-response"; denied["id"] = id; denied["approved"] = false;
      String output; serializeJson(denied, output); webSocket.sendTXT(client, output); return;
    }
    const int slot = freePendingSlot();
    if (slot < 0) {
      JsonDocument denied; denied["type"] = "approval-response"; denied["id"] = id; denied["approved"] = false;
      String output; serializeJson(denied, output); webSocket.sendTXT(client, output); return;
    }
    pending[slot] = { String(id), phoneClient, millis(), true, true };
    JsonDocument request; request["type"] = "approval-request"; request["id"] = id; request["description"] = description;
    String output; serializeJson(request, output);
    if (!webSocket.sendTXT(phoneClient, output)) { pending[slot].used = false; JsonDocument denied; denied["type"] = "approval-response"; denied["id"] = id; denied["approved"] = false; String denial; serializeJson(denied, denial); webSocket.sendTXT(client, denial); }
    return;
  }

  // Streaming: repassa pedaços da resposta ao celular sem encerrar o pedido; cada pedaço renova o limite de tempo.
  if (clientRole[client] == "core" && strcmp(kind, "delta") == 0) {
    const char* id = message["id"] | "";
    const int slot = findPending(String(id));
    if (slot < 0 || pending[slot].approval) return;
    String chunk; serializeJson(message, chunk);
    pending[slot].startedAt = millis();
    const uint8_t phone = pending[slot].phone;
    if (clientRole[phone] == "phone") webSocket.sendTXT(phone, chunk);
    return;
  }

  if (clientRole[client] == "core" && strcmp(kind, "response") == 0) {
    const char* id = message["id"] | "";
    const int slot = findPending(String(id));
    if (slot < 0) return;
    String response; serializeJson(message, response);
    const uint8_t phone = pending[slot].phone;
    pending[slot].used = false;
    if (clientRole[phone] == "phone") webSocket.sendTXT(phone, response);
  }
}

void setup() {
  pinMode(JARVIS_LED_PIN, OUTPUT);
  digitalWrite(JARVIS_LED_PIN, LOW);
  Serial.begin(115200);
  delay(200);
  if (strlen(AP_PASSWORD) < 8 || strlen(NODE_TOKEN) < 32 || strncmp(STA_SSID, "PREENCHA_", 9) == 0 || strncmp(STA_PASSWORD, "PREENCHA_", 9) == 0 || strncmp(AP_PASSWORD, "PREENCHA_", 9) == 0 || strncmp(NODE_TOKEN, "PREENCHA_", 9) == 0) {
    Serial.println("ERRO: configure SSID/senha domésticos, senha AP forte e token aleatório >=32 caracteres antes de usar.");
    while (true) delay(1000);
  }
  if (!LittleFS.begin(true)) Serial.println("AVISO: LittleFS indisponível; verifique a partição e os arquivos web.");

  WiFi.mode(WIFI_AP_STA);
  WiFi.setSleep(false);
  const IPAddress apIp(192, 168, 4, 1), gateway(192, 168, 4, 1), subnet(255, 255, 255, 0);
  if (!WiFi.softAPConfig(apIp, gateway, subnet)) Serial.println("AVISO: não foi possível configurar IP do AP.");
  if (!WiFi.softAP(AP_SSID, AP_PASSWORD, 1, false, 4)) Serial.println("ERRO: falha ao criar JARVIS_NODE.");

  WiFi.begin(STA_SSID, STA_PASSWORD);
  Serial.print("Conectando à rede doméstica");
  const uint32_t deadline = millis() + 20000;
  while (WiFi.status() != WL_CONNECTED && millis() < deadline) { delay(300); Serial.print('.'); }
  Serial.println();
  Serial.print("AP: http://"); Serial.println(WiFi.softAPIP());
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("ESP32_STA_IP="); Serial.println(WiFi.localIP());
    Serial.print("Painel acessível no Wi-Fi doméstico: http://"); Serial.println(WiFi.localIP());
  } else {
    Serial.println("STA offline; o painel local continua disponível, mas o Core não pode ser alcançado.");
  }

  if (MDNS.begin("jarvis")) { MDNS.addService("http", "tcp", 80); Serial.println("mDNS: http://jarvis.local"); }
  httpServer.on("/", HTTP_GET, [] { serveFile("/index.html", "text/html; charset=utf-8"); });
  httpServer.on("/app.js", HTTP_GET, [] { serveFile("/app.js", "application/javascript; charset=utf-8"); });
  httpServer.on("/styles.css", HTTP_GET, [] { serveFile("/styles.css", "text/css; charset=utf-8"); });
  httpServer.on("/web-app-commands.js", HTTP_GET, [] { serveFile("/web-app-commands.js", "application/javascript; charset=utf-8"); });
  httpServer.on("/phone-auth.js", HTTP_GET, [] { serveFile("/phone-auth.js", "application/javascript; charset=utf-8"); });
  httpServer.onNotFound([] { httpServer.send(404, "text/plain; charset=utf-8", "Não encontrado."); });
  httpServer.begin();
  webSocket.begin();
  webSocket.onEvent(handleWebSocket);
  webSocket.enableHeartbeat(15000, 4000, 2); // derruba conexões mortas (celular saiu do Wi-Fi) e libera a vaga
  Serial.println("JARVIS NODE iniciado. Áudio não é reproduzido pelo ESP32.");
}

void loop() {
  httpServer.handleClient();
  webSocket.loop();
  updateLed();
  const uint32_t now = millis();
  for (uint8_t client = 0; client < MAX_CLIENTS; ++client) {
    if (clientRole[client] == "pending" && clientConnectedAt[client] && static_cast<uint32_t>(now - clientConnectedAt[client]) > 30000) {
      clientConnectedAt[client] = 0;
      webSocket.disconnect(client);
    }
  }
  for (uint8_t i = 0; i < MAX_PENDING; ++i) {
    if (pending[i].used && static_cast<uint32_t>(now - pending[i].startedAt) > (pending[i].approval ? PENDING_TIMEOUT_MS : REQUEST_TIMEOUT_MS)) {
      if (pending[i].approval) {
        if (coreClient != 255 && clientRole[coreClient] == "core") {
          JsonDocument denied; denied["type"] = "approval-response"; denied["id"] = pending[i].id; denied["approved"] = false;
          String output; serializeJson(denied, output); webSocket.sendTXT(coreClient, output);
        }
      } else if (clientRole[pending[i].phone] == "phone") sendError(pending[i].phone, pending[i].id.c_str(), "Tempo esgotado aguardando resposta do JARVIS CORE.");
      pending[i].used = false;
    }
  }
  static uint32_t lastReconnect = 0;
  if (WiFi.status() != WL_CONNECTED && static_cast<uint32_t>(now - lastReconnect) > 10000) {
    lastReconnect = now;
    WiFi.reconnect();
  }
}
