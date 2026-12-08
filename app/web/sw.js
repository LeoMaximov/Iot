/* Service worker do GCP-Esteira: guarda só as telas, para o app abrir rápido e
 * poder ser instalado. Rede primeiro (uma versão nova das telas sempre vence) e
 * cópia guardada só se a rede falhar. Respostas de /api/ nunca passam por aqui. */
const VERSAO = "gcp-esteira-v3";
const TELAS = ["/", "/index.html", "/vetores.js", "/app.js", "/estilo.css", "/manifest.webmanifest",
  "/icones/icone-192.png", "/icones/icone-512.png", "/icones/icone-180.png"];

self.addEventListener("install", (ev) => {
  ev.waitUntil(caches.open(VERSAO).then((c) => c.addAll(TELAS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil(caches.keys()
    .then((nomes) => Promise.all(nomes.filter((n) => n !== VERSAO).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (ev) => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  ev.respondWith(
    fetch(ev.request)
      .then((resposta) => {
        if (resposta.ok && TELAS.includes(url.pathname)) {
          const copia = resposta.clone();
          caches.open(VERSAO).then((c) => c.put(ev.request, copia));
        }
        return resposta;
      })
      .catch(() => caches.match(ev.request).then((r) => r || caches.match("/"))));
});
