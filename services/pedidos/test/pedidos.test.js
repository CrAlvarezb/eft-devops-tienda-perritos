"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { validPedido, validId, productosClient } = require("../src/app");
const { serve, json } = require("./helpers");

const PEDIDO = { id: 1, producto_id: 7, producto_nombre: "Comida", cantidad: 2, cliente: "Ana", total: 20, estado: "CONFIRMADO" };
const okPool = () => {
  const calls = [];
  return { calls, async query(sql, params = []) {
    calls.push({ sql, params });
    if (sql.startsWith("INSERT")) return [{ insertId: 1 }];
    return [[PEDIDO]];
  }};
};
const productosStub = (status, body = {}) => ({ descontar: async () => ({ status, body }) });

test("validaciones de pedido e identificador", () => {
  assert.equal(validPedido({ producto_id: 1, cantidad: 2, cliente: "Ana" }), true);
  for (const p of [null, {}, { producto_id: 0, cantidad: 1, cliente: "A" }, { producto_id: 1, cantidad: 0, cliente: "A" },
    { producto_id: 1, cantidad: 1001, cliente: "A" }, { producto_id: 1, cantidad: 1, cliente: " " },
    { producto_id: "1", cantidad: 1, cliente: "A" }, { producto_id: 1, cantidad: 1, cliente: "x".repeat(101) }]) {
    assert.equal(validPedido(p), false, JSON.stringify(p));
  }
  assert.equal(validId("5"), true);
  assert.equal(validId("5;DROP"), false);
});

test("crea un pedido descontando stock y calcula el total", async () => {
  const pool = okPool();
  const app = serve(pool, productosStub(200, { id: 7, nombre: "Comida", precio: "10.50", stock: 3 }));
  try {
    const r = await fetch(app.base + "/api/pedidos", json("POST", { producto_id: 7, cantidad: 2, cliente: " Ana " }));
    assert.equal(r.status, 201);
    assert.deepEqual(pool.calls.find((c) => c.sql.startsWith("INSERT")).params, [7, "Comida", 2, "Ana", 21]);
  } finally { await app.close(); }
});

test("mapea las respuestas del servicio de productos", async () => {
  const casos = [[404, 404], [409, 409], [500, 502]];
  for (const [upstream, esperado] of casos) {
    const app = serve(okPool(), productosStub(upstream, { stock: 1 }));
    try {
      const r = await fetch(app.base + "/api/pedidos", json("POST", { producto_id: 7, cantidad: 5, cliente: "Ana" }));
      assert.equal(r.status, esperado, `upstream ${upstream}`);
    } finally { await app.close(); }
  }
  const caido = serve(okPool(), { descontar: async () => { throw new Error("timeout"); } });
  try {
    const r = await fetch(caido.base + "/api/pedidos", json("POST", { producto_id: 7, cantidad: 1, cliente: "Ana" }));
    assert.equal(r.status, 503);
  } finally { await caido.close(); }
});

test("lista, obtiene y valida pedidos", async () => {
  const app = serve(okPool(), productosStub(200));
  const vacio = serve({ query: async () => [[]] }, productosStub(200));
  try {
    assert.equal((await fetch(app.base + "/api/pedidos")).status, 200);
    assert.equal((await fetch(app.base + "/api/pedidos/1")).status, 200);
    assert.equal((await fetch(app.base + "/api/pedidos/abc")).status, 400);
    assert.equal((await fetch(vacio.base + "/api/pedidos/9")).status, 404);
    assert.equal((await fetch(app.base + "/api/pedidos", json("POST", { cantidad: 1 }))).status, 400);
    assert.equal((await fetch(app.base + "/otra")).status, 404);
  } finally { await app.close(); await vacio.close(); }
});

test("errores de base de datos, salud y métricas", async () => {
  const roto = serve({ query: async () => { throw new Error("DB caída"); } },
    productosStub(200, { id: 7, nombre: "Comida", precio: 10 }));
  const sano = serve(okPool(), productosStub(200));
  try {
    assert.equal((await fetch(roto.base + "/api/pedidos")).status, 500);
    assert.equal((await fetch(roto.base + "/api/pedidos/1")).status, 500);
    assert.equal((await fetch(roto.base + "/api/pedidos", json("POST", { producto_id: 7, cantidad: 1, cliente: "A" }))).status, 500);
    assert.equal((await fetch(roto.base + "/api/pedidos/health")).status, 503);
    assert.equal((await fetch(sano.base + "/api/pedidos/health")).status, 200);
    const m = await (await fetch(sano.base + "/metrics")).text();
    assert.match(m, /tienda_pedidos_creados_total/);
  } finally { await roto.close(); await sano.close(); }
});

test("el cliente HTTP llama al servicio de productos", async () => {
  const recibidas = [];
  const upstream = http.createServer((req, res) => {
    let data = "";
    req.on("data", (c) => { data += c; });
    req.on("end", () => {
      recibidas.push({ method: req.method, url: req.url, data });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: 7, stock: 1 }));
    });
  }).listen(0);
  try {
    const c = productosClient("http://127.0.0.1:" + upstream.address().port);
    assert.equal((await c.obtener(7)).status, 200);
    const r = await c.descontar(7, 2);
    assert.equal(r.body.id, 7);
    assert.deepEqual(recibidas.map((x) => `${x.method} ${x.url}`), ["GET /api/productos/7", "POST /api/productos/7/descontar"]);
    assert.equal(JSON.parse(recibidas[1].data).cantidad, 2);
  } finally { await new Promise((r) => upstream.close(r)); }
});

test("el cliente HTTP rechaza identificadores que no son numéricos", async () => {
  const c = productosClient("http://127.0.0.1:1");
  await assert.rejects(() => c.obtener("../admin"), TypeError);
  await assert.rejects(() => c.descontar("1/../../x", 1), TypeError);
});

test("hotfix: JSON malformado responde 400 en JSON", async () => {
  const app = serve(okPool(), productosStub(200));
  try {
    const r = await fetch(app.base + "/api/pedidos", { method: "POST", headers: { "content-type": "application/json" }, body: "{malo" });
    assert.equal(r.status, 400);
    assert.equal((await r.json()).message, "JSON inválido en el cuerpo de la solicitud.");
  } finally { await app.close(); }
});
