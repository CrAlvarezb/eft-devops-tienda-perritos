"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validProduct, validId, validCantidad } = require("../src/app");

test("acepta un producto válido", () => {
  assert.equal(validProduct({ nombre: "Comida", precio: 0, stock: 0 }), true);
  assert.equal(validProduct({ nombre: "Comida", descripcion: "Pollo", precio: 19990, stock: 10 }), true);
});

test("rechaza precios inválidos", () => {
  for (const precio of [-1, "abc", "", Infinity, null, 100000000]) {
    assert.equal(validProduct({ nombre: "Comida", precio, stock: 2 }), false, `precio ${precio}`);
  }
});

test("rechaza stock, nombre y descripción inválidos", () => {
  assert.equal(validProduct({ nombre: "Comida", precio: 10, stock: 1.5 }), false);
  assert.equal(validProduct({ nombre: "Comida", precio: 10, stock: 2147483648 }), false);
  assert.equal(validProduct({ nombre: " ", precio: 10, stock: 1 }), false);
  assert.equal(validProduct({ nombre: "x".repeat(101), precio: 10, stock: 1 }), false);
  assert.equal(validProduct({ nombre: "Comida", descripcion: 5, precio: 10, stock: 1 }), false);
  assert.equal(validProduct(null), false);
});

test("valida identificadores contra inyección", () => {
  assert.equal(validId("1"), true);
  assert.equal(validId("0"), false);
  assert.equal(validId("1 OR 1=1"), false);
  assert.equal(validId("-3"), false);
  assert.equal(validId("99999999999"), false);
});

test("valida cantidades a descontar", () => {
  assert.equal(validCantidad(1), true);
  assert.equal(validCantidad(1000), true);
  for (const c of [0, -1, 1.5, "2", 1001, null]) assert.equal(validCantidad(c), false);
});
