"use strict";
// Logs estructurados en JSON (una línea por evento): CloudWatch Logs Insights los indexa por campo.
const SERVICE = process.env.SERVICE_NAME || "productos";

function write(level, message, fields = {}) {
  if (process.env.NODE_ENV === "test" && level !== "error") return;
  const line = JSON.stringify({ time: new Date().toISOString(), level, service: SERVICE, message, ...fields });
  (level === "error" ? process.stderr : process.stdout).write(line + "\n");
}

const logger = {
  info: (message, fields) => write("info", message, fields),
  warn: (message, fields) => write("warn", message, fields),
  error: (message, fields) => write("error", message, fields),
};

function requestLogger(histogram) {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    res.on("finish", () => {
      const seconds = Number(process.hrtime.bigint() - start) / 1e9;
      const route = req.route ? req.baseUrl + req.route.path : "no-encontrada";
      if (route !== "/metrics") {
        histogram.labels(req.method, route, String(res.statusCode)).observe(seconds);
        let level = "info";
        if (res.statusCode >= 500) level = "error";
        else if (res.statusCode >= 400) level = "warn";
        if (!(req.method === "GET" && route.endsWith("/health"))) {
          write(level, "http", { method: req.method, route, status: res.statusCode, ms: Math.round(seconds * 1000) });
        }
      }
    });
    next();
  };
}

module.exports = { logger, requestLogger };
