"use strict";
// Pruebas de aceptación end-to-end contra un ambiente desplegado (staging antes de producción).
// Variables: BASE_URL (ELB del istio-ingressgateway), HOST_HEADER (staging.tienda.local), SMOKE=1 (solo lectura).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const https = require("node:https");

const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:8080";
const HOST_HEADER = process.env.HOST_HEADER || "";
const SMOKE = process.env.SMOKE === "1";

function request(method, path, body) {
  const url = new URL(path, BASE_URL);
  const payload = body === undefined ? undefined : (typeof body === "string" ? body : JSON.stringify(body));
  const headers = { accept: "application/json" };
  if (HOST_HEADER) headers.host = HOST_HEADER;
  if (payload !== undefined) {
    headers["content-type"] = "application/json";
    headers["content-length"] = Buffer.byteLength(payload);
  }
  const lib = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request(url, { method, headers, timeout: 15000 }, (res) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => {
        let json;
        try { json = JSON.parse(data); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, text: data, json });
      });
    });
    req.on("timeout", () => req.destroy(new Error(`timeout ${method} ${path}`)));
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

async function eventually(fn, intentos = 20, esperaMs = 3000) {
  let ultimo;
  for (let i = 0; i < intentos; i++) {
    try { return await fn(); } catch (e) { ultimo = e; await new Promise((r) => setTimeout(r, esperaMs)); }
  }
  throw ultimo;
}

test("el frontend responde a través del Istio ingress gateway", async () => {
  await eventually(async () => {
    const r = await request("GET", "/");
    assert.equal(r.status, 200);
    assert.match(r.text, /Tienda Perritos/);
  });
});

test("los microservicios están saludables y conectados a MySQL", async () => {
  for (const svc of ["productos", "pedidos"]) {
    await eventually(async () => {
      const r = await request("GET", `/api/${svc}/health`);
      assert.equal(r.status, 200, `${svc}: ${r.text}`);
      assert.equal(r.json.status, "ok");
    });
  }
});

test("el catálogo de productos lista y busca", async () => {
  const r = await request("GET", "/api/productos");
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.json) && r.json.length > 0, "catálogo vacío");
  const b = await request("GET", "/api/productos?q=alimento");
  assert.equal(b.status, 200);
  assert.ok(b.json.every((p) => /alimento/i.test(p.nombre + " " + (p.descripcion || ""))));
});

test("la alerta de stock bajo responde con el umbral pedido", async () => {
  const r = await request("GET", "/api/productos/stock-bajo?umbral=10");
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.umbral, 10);
  assert.ok(r.json.productos.every((p) => p.stock <= 10));
});

test("un JSON malformado recibe 400 en formato JSON (hotfix)", async () => {
  const r = await request("POST", "/api/productos", "{malo");
  assert.equal(r.status, 400);
  assert.equal(r.json && r.json.message, "JSON inválido en el cuerpo de la solicitud.");
});

test("la política de Istio impide descontar stock desde fuera de la malla", async () => {
  const r = await request("POST", "/api/productos/1/descontar", { cantidad: 1 });
  assert.equal(r.status, 403, "AuthorizationPolicy debería bloquear (RBAC: access denied)");
});

test("flujo de negocio completo: crear producto, pedir, validar stock y limpiar", { skip: SMOKE }, async () => {
  const nombre = `Producto aceptación ${Date.now()}`;
  const creado = await request("POST", "/api/productos", { nombre, descripcion: "creado por el pipeline", precio: 1000, stock: 5 });
  assert.equal(creado.status, 201, creado.text);
  const id = creado.json.id;
  try {
    const pedido = await request("POST", "/api/pedidos", { producto_id: id, cantidad: 2, cliente: "pipeline" });
    assert.equal(pedido.status, 201, pedido.text);
    assert.equal(Number(pedido.json.total), 2000);

    const producto = await request("GET", `/api/productos/${id}`);
    assert.equal(producto.json.stock, 3, "el stock debe descontarse");

    const sinStock = await request("POST", "/api/pedidos", { producto_id: id, cantidad: 10, cliente: "pipeline" });
    assert.equal(sinStock.status, 409);

    const invalido = await request("POST", "/api/pedidos", { producto_id: id, cantidad: 0, cliente: "pipeline" });
    assert.equal(invalido.status, 400);

    const listado = await request("GET", "/api/pedidos");
    assert.ok(listado.json.some((p) => p.id === pedido.json.id));
  } finally {
    const borrado = await request("DELETE", `/api/productos/${id}`);
    assert.equal(borrado.status, 200);
  }
});
