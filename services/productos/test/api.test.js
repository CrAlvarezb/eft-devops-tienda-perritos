"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { serve, json } = require("./helpers");

const PRODUCTO = { id: 7, nombre: "Comida", descripcion: null, precio: 10, stock: 2 };

test("CRUD usa consultas parametrizadas y códigos HTTP correctos", async () => {
  const calls = [];
  const app = serve({ async query(sql, params = []) {
    calls.push({ sql, params });
    if (sql.startsWith("INSERT")) return [{ insertId: 7 }];
    if (sql.startsWith("UPDATE") || sql.startsWith("DELETE")) return [{ affectedRows: 1 }];
    return [[PRODUCTO]];
  }});
  try {
    let r = await fetch(app.base + "/api/productos");
    assert.equal(r.status, 200);
    assert.equal((await r.json()).length, 1);
    r = await fetch(app.base + "/api/productos", json("POST", { nombre: " Comida ", precio: 10, stock: 2 }));
    assert.equal(r.status, 201);
    assert.deepEqual(calls.find((c) => c.sql.startsWith("INSERT")).params, ["Comida", null, 10, 2]);
    r = await fetch(app.base + "/api/productos/7", json("PUT", { nombre: "Comida", precio: 10, stock: 2 }));
    assert.equal(r.status, 200);
    assert.equal((await fetch(app.base + "/api/productos/7")).status, 200);
    assert.equal((await fetch(app.base + "/api/productos/7", { method: "DELETE" })).status, 200);
    assert.deepEqual(calls.find((c) => c.sql.startsWith("DELETE")).params, ["7"]);
  } finally { await app.close(); }
});

test("búsqueda por nombre o descripción usa parámetros", async () => {
  const calls = [];
  const app = serve({ async query(sql, params = []) { calls.push({ sql, params }); return [[PRODUCTO]]; } });
  try {
    const r = await fetch(app.base + "/api/productos?q=pollo");
    assert.equal(r.status, 200);
    assert.match(calls[0].sql, /LIKE \?/);
    assert.deepEqual(calls[0].params, ["%pollo%", "%pollo%"]);
  } finally { await app.close(); }
});

test("rechaza entradas inválidas y productos inexistentes", async () => {
  const app = serve({ async query(sql) {
    if (sql.startsWith("UPDATE") || sql.startsWith("DELETE")) return [{ affectedRows: 0 }];
    return [[]];
  }});
  try {
    assert.equal((await fetch(app.base + "/api/productos/0")).status, 400);
    assert.equal((await fetch(app.base + "/api/productos/1")).status, 404);
    assert.equal((await fetch(app.base + "/api/productos/1", { method: "DELETE" })).status, 404);
    assert.equal((await fetch(app.base + "/api/productos/abc", { method: "DELETE" })).status, 400);
    assert.equal((await fetch(app.base + "/api/productos/1", json("PUT", { nombre: "A", precio: 1, stock: 1 }))).status, 404);
    assert.equal((await fetch(app.base + "/api/productos/1", json("PUT", { nombre: "", precio: 1, stock: 1 }))).status, 400);
    assert.equal((await fetch(app.base + "/api/productos", json("POST", { nombre: "Comida", precio: -1, stock: 1 }))).status, 400);
    assert.equal((await fetch(app.base + "/no-existe")).status, 404);
  } finally { await app.close(); }
});

test("descuento de stock: éxito, stock insuficiente y producto inexistente", async () => {
  let affected = 1;
  let rows = [PRODUCTO];
  const app = serve({ async query(sql) {
    if (sql.startsWith("UPDATE")) return [{ affectedRows: affected }];
    return [rows];
  }});
  try {
    let r = await fetch(app.base + "/api/productos/7/descontar", json("POST", { cantidad: 1 }));
    assert.equal(r.status, 200);
    affected = 0;
    r = await fetch(app.base + "/api/productos/7/descontar", json("POST", { cantidad: 5 }));
    assert.equal(r.status, 409);
    assert.equal((await r.json()).stock, 2);
    rows = [];
    r = await fetch(app.base + "/api/productos/7/descontar", json("POST", { cantidad: 1 }));
    assert.equal(r.status, 404);
    r = await fetch(app.base + "/api/productos/7/descontar", json("POST", { cantidad: 0 }));
    assert.equal(r.status, 400);
  } finally { await app.close(); }
});

test("errores de base de datos devuelven 500 sin filtrar detalles", async () => {
  const app = serve({ async query() { throw new Error("ECONNREFUSED 10.0.0.1"); } });
  try {
    const r = await fetch(app.base + "/api/productos");
    assert.equal(r.status, 500);
    assert.doesNotMatch(JSON.stringify(await r.json()), /ECONNREFUSED/);
    assert.equal((await fetch(app.base + "/api/productos", json("POST", { nombre: "A", precio: 1, stock: 1 }))).status, 500);
  } finally { await app.close(); }
});

test("salud y métricas", async () => {
  const healthy = serve({ query: async () => [[{ 1: 1 }]] });
  const unhealthy = serve({ query: async () => { throw new Error("DB caída"); } });
  try {
    const r = await fetch(healthy.base + "/api/productos/health");
    assert.equal(r.status, 200);
    assert.equal((await r.json()).service, "productos");
    assert.equal((await fetch(unhealthy.base + "/api/productos/health")).status, 503);
    const m = await fetch(healthy.base + "/metrics");
    assert.equal(m.status, 200);
    assert.match(await m.text(), /http_request_duration_seconds/);
  } finally { await healthy.close(); await unhealthy.close(); }
});

test("alerta de stock bajo: umbral por defecto, umbral personalizado y validación", async () => {
  const calls = [];
  const app = serve({ async query(sql, params = []) {
    calls.push({ sql, params });
    return [[{ id: 2, nombre: "Light", descripcion: null, precio: 10, stock: 3 }]];
  }});
  try {
    let r = await fetch(app.base + "/api/productos/stock-bajo");
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.umbral, 10);
    assert.equal(body.total, 1);
    assert.match(calls[0].sql, /stock <= \?/);
    assert.deepEqual(calls[0].params, [10]);
    r = await fetch(app.base + "/api/productos/stock-bajo?umbral=5");
    assert.equal((await r.json()).umbral, 5);
    for (const u of ["-1", "abc", "1001", "2.5"]) {
      assert.equal((await fetch(app.base + "/api/productos/stock-bajo?umbral=" + u)).status, 400, u);
    }
    const m = await (await fetch(app.base + "/metrics")).text();
    assert.match(m, /tienda_productos_stock_bajo 1/);
  } finally { await app.close(); }
});

test("stock bajo sin resultados y con error de base de datos", async () => {
  const vacio = serve({ query: async () => [[]] });
  const roto = serve({ query: async () => { throw new Error("DB caída"); } });
  try {
    const r = await fetch(vacio.base + "/api/productos/stock-bajo?umbral=0");
    assert.equal((await r.json()).total, 0);
    assert.equal((await fetch(roto.base + "/api/productos/stock-bajo")).status, 500);
  } finally { await vacio.close(); await roto.close(); }
});

test("rate limiting: responde 429 al superar el límite por minuto", async () => {
  const anterior = process.env.RATE_LIMIT_POR_MINUTO;
  process.env.RATE_LIMIT_POR_MINUTO = "3";
  const app = serve({ query: async () => [[]] });
  try {
    const codigos = [];
    for (let i = 0; i < 4; i++) codigos.push((await fetch(app.base + "/api/productos")).status);
    assert.deepEqual(codigos, [200, 200, 200, 429]);
    assert.equal((await fetch(app.base + "/metrics")).status, 200, "las métricas no se limitan");
  } finally {
    if (anterior === undefined) delete process.env.RATE_LIMIT_POR_MINUTO; else process.env.RATE_LIMIT_POR_MINUTO = anterior;
    await app.close();
  }
});

test("hotfix: JSON malformado y cuerpo excesivo responden 4xx en JSON sin detalles internos", async () => {
  const app = serve({ query: async () => [[]] });
  try {
    let r = await fetch(app.base + "/api/productos", { method: "POST", headers: { "content-type": "application/json" }, body: "{malo" });
    assert.equal(r.status, 400);
    assert.match(r.headers.get("content-type"), /application\/json/);
    assert.deepEqual(await r.json(), { message: "JSON inválido en el cuerpo de la solicitud." });
    r = await fetch(app.base + "/api/productos", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ nombre: "x".repeat(20000) }) });
    assert.equal(r.status, 413);
    assert.doesNotMatch(await r.text(), /at |<html/i);
  } finally { await app.close(); }
});
