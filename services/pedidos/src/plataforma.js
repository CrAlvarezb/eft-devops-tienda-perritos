"use strict";
// Código transversal común a los microservicios: métricas, rate limiting, salud y errores.
const client = require("prom-client");
const { rateLimit } = require("express-rate-limit");
const { logger, requestLogger } = require("./logger");

// Límite de solicitudes por cliente y minuto (protección ante abuso / DoS de aplicación)
function limitador() {
  return rateLimit({
    windowMs: 60 * 1000,
    limit: Number(process.env.RATE_LIMIT_POR_MINUTO || 1200),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    validate: { xForwardedForHeader: false },
    message: { message: "Demasiadas solicitudes. Intenta nuevamente en un minuto." },
  });
}

function instrumentar(app, register) {
  client.collectDefaultMetrics({ register });
  const httpDuration = new client.Histogram({
    name: "http_request_duration_seconds",
    help: "Duración de las solicitudes HTTP",
    labelNames: ["method", "route", "status"],
    buckets: [0.01, 0.05, 0.1, 0.3, 0.5, 1, 2],
    registers: [register],
  });
  app.use("/api", limitador());
  app.use(requestLogger(httpDuration));
  app.get("/metrics", async (_req, res) => {
    res.set("Content-Type", register.contentType);
    res.end(await register.metrics());
  });
}

function endpointSalud(app, ruta, { pool, servicio, version }) {
  app.get(ruta, async (_req, res) => {
    try {
      await pool.query("SELECT 1");
      res.json({ status: "ok", service: servicio, version });
    } catch (error) {
      logger.error("Base de datos no disponible", { error: error.message });
      res.status(503).json({ status: "unavailable", service: servicio, version });
    }
  });
}

// Manejador final de errores: JSON malformado o cuerpo demasiado grande -> 4xx en JSON (sin HTML ni stack trace)
function manejarErrores(app) {
  app.use((error, req, res, _next) => {
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500 ? error.status : 500;
    const message = {
      "entity.parse.failed": "JSON inválido en el cuerpo de la solicitud.",
      "entity.too.large": "El cuerpo de la solicitud es demasiado grande.",
    }[error.type] || (status === 500 ? "Error interno del servidor." : "Solicitud inválida.");
    if (status === 500) logger.error("Error no controlado", { error: error.message, route: req.path });
    else logger.warn("Solicitud rechazada", { status, type: error.type, route: req.path });
    res.status(status).json({ message });
  });
}

function fail(res, error, message) {
  logger.error(message, { error: error.message });
  return res.status(500).json({ message });
}

module.exports = { instrumentar, endpointSalud, fail, limitador, manejarErrores };
