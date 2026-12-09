"use strict";
const mysql = require("mysql2/promise");
const { createApp, productosClient } = require("./app");
const { logger } = require("./logger");

const required = ["DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME", "PRODUCTOS_URL"];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  logger.error("Variables de entorno faltantes", { missing });
  process.exit(1);
}

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: Number(process.env.DB_PORT || 3306),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  // caching_sha2_password sin TLS directo: el transporte va cifrado por mTLS de Istio (K8s) o en red privada (Compose).
  allowPublicKeyRetrieval: process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === "true",
});

const port = Number(process.env.PORT || 3002);
const version = process.env.APP_VERSION || "dev";
const server = createApp(pool, productosClient(process.env.PRODUCTOS_URL), { version })
  .listen(port, () => logger.info("Servicio pedidos escuchando", { port, version }));

function shutdown(signal) {
  logger.info("Apagado ordenado", { signal });
  server.close(() => pool.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(0), 10000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
