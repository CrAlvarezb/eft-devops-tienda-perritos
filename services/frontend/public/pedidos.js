"use strict";
// Módulo de pedidos: consume el microservicio /api/pedidos.
(() => {
  const API_PEDIDOS = "/api/pedidos";
  const el = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const clp = (n) => Number(n).toLocaleString("es-CL", { style: "currency", currency: "CLP" });

  function mostrar(mensaje, tipo) {
    el("status").textContent = mensaje;
    el("status").className = "status " + tipo;
  }

  document.addEventListener("productos-cargados", (e) => {
    el("pedidoProducto").innerHTML = e.detail
      .map((p) => `<option value="${esc(p.id)}">${esc(p.nombre)} (stock ${esc(p.stock)})</option>`).join("");
  });

  async function cargarPedidos() {
    try {
      const res = await fetch(API_PEDIDOS);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const pedidos = await res.json();
      el("tbodyPedidos").innerHTML = pedidos.map((p) => `
        <tr><td>${esc(p.id)}</td><td>${esc(p.producto_nombre)}</td><td>${esc(p.cantidad)}</td>
        <td>${esc(p.cliente)}</td><td>${clp(p.total)}</td><td>${esc(p.estado)}</td>
        <td>${esc(new Date(p.creado_en).toLocaleString("es-CL"))}</td></tr>`).join("");
    } catch (err) {
      console.error(err);
      mostrar("No se pudieron cargar los pedidos.", "error");
    }
  }

  async function crearPedido() {
    const pedido = {
      producto_id: Number.parseInt(el("pedidoProducto").value, 10),
      cantidad: Number.parseInt(el("pedidoCantidad").value, 10),
      cliente: el("pedidoCliente").value.trim(),
    };
    if (!pedido.cliente) return mostrar("Indica el nombre del cliente.", "error");
    const res = await fetch(API_PEDIDOS, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(pedido),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return mostrar(data.message || "No se pudo crear el pedido.", "error");
    mostrar(`Pedido #${data.id} confirmado por ${clp(data.total)}.`, "ok");
    el("btnCargar").click();
    await cargarPedidos();
  }

  el("btnPedido").addEventListener("click", () => { crearPedido().catch(console.error); });
  cargarPedidos().catch(console.error);
})();
