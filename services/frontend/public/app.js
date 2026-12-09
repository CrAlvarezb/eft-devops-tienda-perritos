"use strict";
// Frontend de Tienda Perritos: consume los microservicios /api/productos y /api/pedidos.
const API_PRODUCTOS = "/api/productos";
const $ = (id) => document.getElementById(id);

let editandoId = null;
let productos = [];
let temporizadorBusqueda = null;
const UMBRAL_STOCK_BAJO = 10;

function setStatus(mensaje, tipo = "ok") {
  $("status").textContent = mensaje;
  $("status").className = "status " + tipo;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

const formatoCLP = (n) => Number(n).toLocaleString("es-CL", { style: "currency", currency: "CLP" });

function aplicarTema(oscuro) {
  document.body.classList.toggle("dark", oscuro);
  $("btnTema").textContent = oscuro ? "Modo claro" : "Modo oscuro";
  localStorage.setItem("tienda-perritos-tema", oscuro ? "dark" : "light");
}

async function cargarVersiones() {
  const servicios = ["productos", "pedidos"];
  const partes = await Promise.all(servicios.map(async (s) => {
    try {
      const r = await fetch(`/api/${s}/health`);
      const d = await r.json();
      return `${s} ${String(d.version || "?").slice(0, 7)}`;
    } catch {
      return `${s} ✕`;
    }
  }));
  $("versiones").textContent = partes.join(" · ");
}

async function cargarProductos() {
  const q = $("buscar").value.trim();
  try {
    const res = await fetch(q ? `${API_PRODUCTOS}?q=${encodeURIComponent(q)}` : API_PRODUCTOS);
    if (!res.ok) throw new Error("HTTP " + res.status);
    productos = await res.json();
    renderProductos();
    await cargarAlertaStock();
    document.dispatchEvent(new CustomEvent("productos-cargados", { detail: productos }));
  } catch (err) {
    console.error(err);
    setStatus("No se pudieron cargar los productos.", "error");
  }
}

async function cargarAlertaStock() {
  const alerta = $("alertaStock");
  try {
    const res = await fetch(`${API_PRODUCTOS}/stock-bajo?umbral=${UMBRAL_STOCK_BAJO}`);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    alerta.hidden = data.total === 0;
    alerta.textContent = `⚠ ${data.total} producto(s) con stock bajo (≤ ${data.umbral}): ` +
      data.productos.map((p) => `${p.nombre} (${p.stock})`).join(", ");
  } catch (err) {
    console.error(err);
    alerta.hidden = true;
  }
}

function renderProductos() {
  $("tbodyProductos").innerHTML = productos.map((p) => `
    <tr class="${p.stock <= UMBRAL_STOCK_BAJO ? "stock-bajo" : ""}">
      <td>${escapeHtml(p.id)}</td>
      <td>${escapeHtml(p.nombre)}</td>
      <td>${escapeHtml(p.descripcion)}</td>
      <td>${formatoCLP(p.precio)}</td>
      <td>${escapeHtml(p.stock)}${p.stock <= UMBRAL_STOCK_BAJO ? '<span class="etiqueta">stock bajo</span>' : ""}</td>
      <td>
        <button type="button" data-accion="editar" data-id="${escapeHtml(p.id)}">Editar</button>
        <button type="button" class="danger" data-accion="eliminar" data-id="${escapeHtml(p.id)}">Eliminar</button>
      </td>
    </tr>`).join("");
}

function limpiarFormulario() {
  editandoId = null;
  $("formTitle").textContent = "Nuevo producto";
  for (const id of ["nombre", "descripcion", "precio", "stock"]) $(id).value = "";
}

function datosFormulario() {
  return {
    nombre: $("nombre").value.trim(),
    descripcion: $("descripcion").value.trim(),
    precio: Number.parseFloat($("precio").value),
    stock: Number.parseInt($("stock").value, 10),
  };
}

function validarProducto(p) {
  if (!p.nombre) return "El nombre es obligatorio.";
  if (Number.isNaN(p.precio) || p.precio < 0) return "El precio debe ser mayor o igual a 0.";
  if (Number.isNaN(p.stock) || p.stock < 0) return "El stock debe ser mayor o igual a 0.";
  return null;
}

async function guardarProducto() {
  const producto = datosFormulario();
  const error = validarProducto(producto);
  if (error) return setStatus(error, "error");
  const url = editandoId ? `${API_PRODUCTOS}/${editandoId}` : API_PRODUCTOS;
  try {
    const res = await fetch(url, {
      method: editandoId ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(producto),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || "Error al guardar");
    const mensaje = editandoId ? "Producto actualizado." : "Producto creado.";
    limpiarFormulario();
    await cargarProductos();
    setStatus(mensaje);
  } catch (err) {
    setStatus(err.message, "error");
  }
}

async function editarProducto(id) {
  const res = await fetch(`${API_PRODUCTOS}/${id}`);
  if (!res.ok) return setStatus("No se pudo cargar el producto.", "error");
  const p = await res.json();
  editandoId = p.id;
  $("formTitle").textContent = `Editar producto #${p.id}`;
  $("nombre").value = p.nombre;
  $("descripcion").value = p.descripcion || "";
  $("precio").value = p.precio;
  $("stock").value = p.stock;
}

async function eliminarProducto(id) {
  const res = await fetch(`${API_PRODUCTOS}/${id}`, { method: "DELETE" });
  if (!res.ok) return setStatus("No se pudo eliminar el producto.", "error");
  await cargarProductos();
  setStatus("Producto eliminado.");
}

$("tbodyProductos").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-accion]");
  if (!btn) return;
  if (btn.dataset.accion === "editar") editarProducto(btn.dataset.id).catch(console.error);
  else if (confirm("¿Eliminar este producto?")) eliminarProducto(btn.dataset.id).catch(console.error);
});
$("btnCargar").addEventListener("click", cargarProductos);
$("btnGuardar").addEventListener("click", guardarProducto);
$("btnCancelar").addEventListener("click", () => { limpiarFormulario(); setStatus("Edición cancelada."); });
$("buscar").addEventListener("input", () => {
  clearTimeout(temporizadorBusqueda);
  temporizadorBusqueda = setTimeout(cargarProductos, 250);
});
$("btnTema").addEventListener("click", () => aplicarTema(!document.body.classList.contains("dark")));

aplicarTema(localStorage.getItem("tienda-perritos-tema") === "dark");
cargarProductos().catch(console.error);
cargarVersiones().catch(console.error);
