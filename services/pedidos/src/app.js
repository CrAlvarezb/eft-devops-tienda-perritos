"use strict";
const express = require("express");
const client = require("prom-client");
const { logger, requestLogger } = require("./logger");

const COLUMNS = "id, producto_id, producto_nombre, cantidad, cliente, total, estado, creado_en";

function validId(value) {
  return /^[1-9]\d{0,9}$/.test(String(value));
}

function validPedido(body) {
  if (!body) return false;
  if (!Number.isInteger(body.producto_id) || body.producto_id < 1) return false;
  if (!Number.isInteger(body.cantidad) || body.cantidad < 1 || body.cantidad > 1000) return false;
  return typeof body.cliente === "string" && body.cliente.trim().length > 0 && body.cliente.trim().length <= 100;
}

// Cliente HTTP hacia el microservicio de productos (comunicación servicio a servicio vía Istio).
function productosClient(baseUrl, timeoutMs = 3000) {
  async function call(path, options = {}) {
    const response = await fetch(baseUrl + path, { ...options, signal: AbortSignal.timeout(timeoutMs) });
    const body = await response.json().catch(() => ({}));
    return { status: response.status, body };
  }
  return {
    obtener: (id) => call(`/api/productos/${id}`),
    descontar: (id, cantidad) => call(`/api/productos/${id}/descontar`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cantidad }),
    }),
  };
}

function createApp(pool, productos, { register = new client.Registry(), version = "dev" } = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "16kb" }));

  client.collectDefaultMetrics({ register });
  const httpDuration = new client.Histogram({
    name: "http_request_duration_seconds",
    help: "Duración de las solicitudes HTTP",
    labelNames: ["method", "route", "status"],
    buckets: [0.01, 0.05, 0.1, 0.3, 0.5, 1, 2],
    registers: [register],
  });
  const pedidosCreados = new client.Counter({
    name: "tienda_pedidos_creados_total",
    help: "Pedidos creados correctamente",
    registers: [register],
  });
  const pedidosRechazados = new client.Counter({
    name: "tienda_pedidos_rechazados_total",
    help: "Pedidos rechazados por motivo",
    labelNames: ["motivo"],
    registers: [register],
  });
  const ventasMonto = new client.Counter({
    name: "tienda_ventas_monto_total",
    help: "Monto acumulado vendido (CLP)",
    registers: [register],
  });
  app.use(requestLogger(httpDuration));

  function fail(res, error, message) {
    logger.error(message, { error: error.message });
    return res.status(500).json({ message });
  }

  app.get("/api/pedidos/health", async (_req, res) => {
    try {
      await pool.query("SELECT 1");
      res.json({ status: "ok", service: "pedidos", version });
    } catch (error) {
      logger.error("Base de datos no disponible", { error: error.message });
      res.status(503).json({ status: "unavailable", service: "pedidos", version });
    }
  });

  app.get("/metrics", async (_req, res) => {
    res.set("Content-Type", register.contentType);
    res.end(await register.metrics());
  });

  app.get("/api/pedidos", async (_req, res) => {
    try {
      const [rows] = await pool.query(`SELECT ${COLUMNS} FROM pedidos ORDER BY id DESC LIMIT 100`);
      res.json(rows);
    } catch (error) {
      fail(res, error, "No se pudieron obtener los pedidos.");
    }
  });

  app.get("/api/pedidos/:id", async (req, res) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: "ID inválido." });
    try {
      const [rows] = await pool.query(`SELECT ${COLUMNS} FROM pedidos WHERE id = ?`, [req.params.id]);
      if (!rows.length) return res.status(404).json({ message: "Pedido no encontrado." });
      res.json(rows[0]);
    } catch (error) {
      fail(res, error, "No se pudo obtener el pedido.");
    }
  });

  app.post("/api/pedidos", async (req, res) => {
    if (!validPedido(req.body)) {
      pedidosRechazados.labels("validacion").inc();
      return res.status(400).json({ message: "producto_id, cantidad (1 a 1000) y cliente son obligatorios." });
    }
    const { producto_id: productoId, cantidad } = req.body;
    const cliente = req.body.cliente.trim();
    let descuento;
    try {
      descuento = await productos.descontar(productoId, cantidad);
    } catch (error) {
      pedidosRechazados.labels("productos_no_disponible").inc();
      logger.error("Servicio de productos no disponible", { error: error.message });
      return res.status(503).json({ message: "El servicio de productos no está disponible." });
    }
    if (descuento.status === 404) {
      pedidosRechazados.labels("producto_inexistente").inc();
      return res.status(404).json({ message: "Producto no encontrado." });
    }
    if (descuento.status === 409) {
      pedidosRechazados.labels("sin_stock").inc();
      return res.status(409).json({ message: "Stock insuficiente.", stock: descuento.body.stock });
    }
    if (descuento.status !== 200) {
      pedidosRechazados.labels("error_productos").inc();
      return res.status(502).json({ message: "Respuesta inesperada del servicio de productos." });
    }
    const producto = descuento.body;
    const total = Math.round(Number(producto.precio) * cantidad * 100) / 100;
    try {
      const [result] = await pool.query(
        "INSERT INTO pedidos (producto_id, producto_nombre, cantidad, cliente, total, estado) VALUES (?, ?, ?, ?, ?, 'CONFIRMADO')",
        [productoId, producto.nombre, cantidad, cliente, total]
      );
      const [rows] = await pool.query(`SELECT ${COLUMNS} FROM pedidos WHERE id = ?`, [result.insertId]);
      pedidosCreados.inc();
      ventasMonto.inc(total);
      logger.info("Pedido creado", { id: result.insertId, producto_id: productoId, cantidad, total });
      res.status(201).json(rows[0]);
    } catch (error) {
      fail(res, error, "No se pudo registrar el pedido.");
    }
  });

  app.use((_req, res) => res.status(404).json({ message: "Ruta no encontrada." }));
  return app;
}

module.exports = { createApp, productosClient, validPedido, validId };
