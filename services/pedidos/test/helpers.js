"use strict";
process.env.NODE_ENV = "test";
const { createApp } = require("../src/app");

function serve(pool, productos) {
  const server = createApp(pool, productos).listen(0);
  return {
    base: "http://127.0.0.1:" + server.address().port,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function json(method, body) {
  return { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
}

module.exports = { serve, json };
