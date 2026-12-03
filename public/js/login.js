import { $, api } from './comun.js';

const destino = { admin: '/admin', vendedor: '/vendedor', repartidor: '/repartidor' };
const next = new URLSearchParams(location.search).get('next');

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#err').textContent = '';
  $('#entrar').disabled = true;
  try {
    const { usuario } = await api('/api/auth/login', { method: 'POST', body: { telefono: $('#telefono').value, pin: $('#pin').value } });
    const casa = destino[usuario.rol];
    location.href = next && next.startsWith('/') && next === casa ? next : casa;
  } catch (err) {
    $('#err').textContent = err.message;
  } finally {
    $('#entrar').disabled = false;
  }
});

api('/api/auth/yo').then(({ usuario }) => { if (usuario) location.href = destino[usuario.rol]; }).catch(() => {});
