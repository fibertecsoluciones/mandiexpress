// Página sencilla para que el admin cambie el PIN de un puesto o repartidor (usa la ruta PATCH /api/admin/usuarios/:id).
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let usuarios = [];
const aviso = (t, ok) => { $('#msg').textContent = t; $('#msg').className = ok ? 'ok' : 'err'; };
async function cargar() {
  const r = await fetch('/api/admin/usuarios', { credentials: 'same-origin' });
  if (r.status === 401 || r.status === 403) { location.href = '/login'; return; }
  usuarios = (await r.json()).usuarios || []; pintar();
}
function pintar() {
  const q = $('#q').value.trim().toLowerCase();
  const l = usuarios.filter((u) => u.rol !== 'admin' && (!q || (u.nombre + ' ' + u.telefono + ' ' + (u.mi_puesto || '')).toLowerCase().includes(q))).slice(0, 30);
  $('#lista').innerHTML = l.map((u) => `<div class="u"><b>${esc(u.mi_puesto || u.nombre)}</b><small>${u.rol === 'vendedor' ? 'Puesto · ' + esc(u.nombre) : 'Repartidor'} · ${esc(u.telefono)}</small>
    <div class="fila"><input inputmode="numeric" maxlength="6" placeholder="PIN nuevo" data-pin="${u.id}" aria-label="PIN nuevo para ${esc(u.nombre)}"><button data-guardar="${u.id}">Guardar</button></div></div>`).join('') || '<p class="m">Nadie coincide</p>';
}
$('#q').addEventListener('input', pintar);
$('#lista').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-guardar]'); if (!b) return;
  const pin = document.querySelector(`[data-pin="${b.dataset.guardar}"]`).value.trim();
  if (!/^\d{4,6}$/.test(pin)) { aviso('El PIN debe ser de 4 a 6 números'); return; }
  b.disabled = true;
  const r = await fetch(`/api/admin/usuarios/${b.dataset.guardar}`, { method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }) });
  b.disabled = false;
  const u = usuarios.find((x) => x.id === Number(b.dataset.guardar));
  if (r.ok) aviso(`✅ Listo. El nuevo PIN de ${u?.mi_puesto || u?.nombre} es ${pin}. Pásaselo por WhatsApp.`, true);
  else aviso((await r.json().catch(() => ({}))).error || 'No se pudo cambiar');
});
cargar();
