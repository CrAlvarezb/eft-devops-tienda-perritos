"use strict";
const express = require("express");
const client = require("prom-client");
const { logger, requestLogger } = require("./logger");

const MAX_PRECIO = 99999999.99;
const MAX_STOCK = 2147483647;
const UMBRAL_STOCK_BAJO = Number(process.env.UMBRAL_STOCK_BAJO || 10);

function validProduct(body) {
  if (!body || typeof body.nombre !== "string" || !body.nombre.trim()) return false;
  if (body.nombre.trim().length > 100) return false;
  if (body.descripcion != null &&
      (typeof body.descripcion !== "string" || body.descripcion.length > 255)) return false;
  return typeof body.precio === "number" &&
    Number.isFinite(body.precio) && body.precio >= 0 && body.precio <= MAX_PRECIO &&
    Number.isInteger(body.stock) && body.stock >= 0 && body.stock <= MAX_STOCK;
}

function validId(value) {
  return /^[1-9]\d{0,9}$/.test(String(value));
}

function validCantidad(value) {
  return Number.isInteger(value) && value > 0 && value <= 1000;
}

const COLUMNS = "id, nombre, descripcion, precio, stock";

function createApp(pool, { register = new client.Registry(), version = "dev" } = {}) {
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
  const stockDescontado = new client.Counter({
    name: "tienda_stock_descontado_total",
    help: "Unidades descontadas del stock por pedidos",
    registers: [register],
  });
  const productosStockBajo = new client.Gauge({
    name: "tienda_productos_stock_bajo",
    help: "Cantidad de productos con stock bajo en la última consulta",
    registers: [register],
  });
  app.use(requestLogger(httpDuration));

  function fail(res, error, message) {
    logger.error(message, { error: error.message });
    return res.status(500).json({ message });
  }

  app.get("/api/productos/health", async (_req, res) => {
    try {
      await pool.query("SELECT 1");
      res.json({ status: "ok", service: "productos", version });
    } catch (error) {
      logger.error("Base de datos no disponible", { error: error.message });
      res.status(503).json({ status: "unavailable", service: "productos", version });
    }
  });

  app.get("/metrics", async (_req, res) => {
    res.set("Content-Type", register.contentType);
    res.end(await register.metrics());
  });

  app.get("/api/productos", async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
    try {
      const [rows] = q
        ? await pool.query(`SELECT ${COLUMNS} FROM productos WHERE nombre LIKE ? OR descripcion LIKE ? ORDER BY id DESC`, [`%${q}%`, `%${q}%`])
        : await pool.query(`SELECT ${COLUMNS} FROM productos ORDER BY id DESC`);
      res.json(rows);
    } catch (error) {
      fail(res, error, "No se pudieron obtener los productos.");
    }
  });

  // Alerta de stock bajo: productos con stock menor o igual al umbral (por defecto 10)
  app.get("/api/productos/stock-bajo", async (req, res) => {
    const umbral = req.query.umbral === undefined ? UMBRAL_STOCK_BAJO : Number(req.query.umbral);
    if (!Number.isInteger(umbral) || umbral < 0 || umbral > 1000) {
      return res.status(400).json({ message: "Umbral inválido (entero de 0 a 1000)." });
    }
    try {
      const [rows] = await pool.query(`SELECT ${COLUMNS} FROM productos WHERE stock <= ? ORDER BY stock ASC, id ASC`, [umbral]);
      productosStockBajo.set(rows.length);
      if (rows.length) logger.warn("Productos con stock bajo", { umbral, total: rows.length });
      res.json({ umbral, total: rows.length, productos: rows });
    } catch (error) {
      fail(res, error, "No se pudo consultar el stock bajo.");
    }
  });

  app.get("/api/productos/:id", async (req, res) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: "ID inválido." });
    try {
      const [rows] = await pool.query(`SELECT ${COLUMNS} FROM productos WHERE id = ?`, [req.params.id]);
      if (!rows.length) return res.status(404).json({ message: "Producto no encontrado." });
      res.json(rows[0]);
    } catch (error) {
      fail(res, error, "No se pudo obtener el producto.");
    }
  });

  app.post("/api/productos", async (req, res) => {
    if (!validProduct(req.body)) return res.status(400).json({ message: "Nombre, precio y stock válidos son obligatorios." });
    const { nombre, descripcion, precio, stock } = req.body;
    try {
      const [result] = await pool.query(
        "INSERT INTO productos (nombre, descripcion, precio, stock) VALUES (?, ?, ?, ?)",
        [nombre.trim(), descripcion || null, precio, stock]
      );
      const [rows] = await pool.query(`SELECT ${COLUMNS} FROM productos WHERE id = ?`, [result.insertId]);
      logger.info("Producto creado", { id: result.insertId });
      res.status(201).json(rows[0]);
    } catch (error) {
      fail(res, error, "No se pudo crear el producto.");
    }
  });

  app.put("/api/productos/:id", async (req, res) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: "ID inválido." });
    if (!validProduct(req.body)) return res.status(400).json({ message: "Nombre, precio y stock válidos son obligatorios." });
    const { nombre, descripcion, precio, stock } = req.body;
    try {
      const [result] = await pool.query(
        "UPDATE productos SET nombre = ?, descripcion = ?, precio = ?, stock = ? WHERE id = ?",
        [nombre.trim(), descripcion || null, precio, stock, req.params.id]
      );
      if (!result.affectedRows) return res.status(404).json({ message: "Producto no encontrado." });
      const [rows] = await pool.query(`SELECT ${COLUMNS} FROM productos WHERE id = ?`, [req.params.id]);
      res.json(rows[0]);
    } catch (error) {
      fail(res, error, "No se pudo actualizar el producto.");
    }
  });

  // Descuento atómico de stock: lo usa el microservicio de pedidos.
  app.post("/api/productos/:id/descontar", async (req, res) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: "ID inválido." });
    const cantidad = req.body ? req.body.cantidad : undefined;
    if (!validCantidad(cantidad)) return res.status(400).json({ message: "Cantidad inválida (1 a 1000)." });
    try {
      const [result] = await pool.query(
        "UPDATE productos SET stock = stock - ? WHERE id = ? AND stock >= ?",
        [cantidad, req.params.id, cantidad]
      );
      const [rows] = await pool.query(`SELECT ${COLUMNS} FROM productos WHERE id = ?`, [req.params.id]);
      if (!rows.length) return res.status(404).json({ message: "Producto no encontrado." });
      if (!result.affectedRows) return res.status(409).json({ message: "Stock insuficiente.", stock: rows[0].stock });
      stockDescontado.inc(cantidad);
      res.json(rows[0]);
    } catch (error) {
      fail(res, error, "No se pudo descontar el stock.");
    }
  });

  app.delete("/api/productos/:id", async (req, res) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: "ID inválido." });
    try {
      const [result] = await pool.query("DELETE FROM productos WHERE id = ?", [req.params.id]);
      if (!result.affectedRows) return res.status(404).json({ message: "Producto no encontrado." });
      res.json({ message: "Producto eliminado correctamente." });
    } catch (error) {
      fail(res, error, "No se pudo eliminar el producto.");
    }
  });

  app.use((_req, res) => res.status(404).json({ message: "Ruta no encontrada." }));
  return app;
}

module.exports = { createApp, validProduct, validId, validCantidad };
