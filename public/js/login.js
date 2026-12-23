import { $, api, pedirPermisoAvisos, activarAvisos } from './comun.js';

const destino = { admin: '/admin', vendedor: '/vendedor', repartidor: '/repartidor' };
const next = new URLSearchParams(location.search).get('next');

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#err').textContent = '';
  $('#entrar').disabled = true;
  const permiso = pedirPermisoAvisos();   // "¿Permitir notificaciones?" en el mismo toque de Entrar
  try {
    const { usuario } = await api('/api/auth/login', { method: 'POST', body: { telefono: $('#telefono').value, pin: $('#pin').value } });
    if (usuario.rol === 'vendedor' || usuario.rol === 'repartidor') {
      if (await permiso === 'granted') await activarAvisos({ preguntar: false });   // queda ligado a su cuenta
    }
    const casa = destino[usuario.rol];
    location.href = next && next.startsWith('/') && next === casa ? next : casa;
  } catch (err) {
    $('#err').textContent = err.message;
  } finally {
    $('#entrar').disabled = false;
  }
});

api('/api/auth/yo').then(({ usuario }) => { if (usuario) location.href = destino[usuario.rol]; }).catch(() => {});

/* ¿Olvidaste tu PIN? → WhatsApp de Mandi con el mensaje listo (el admin le pone uno nuevo) */
$('#olvide').addEventListener('click', async (e) => {
  e.preventDefault();
  let w = null; try { ({ whatsapp: w } = await api('/api/auth/soporte')); } catch { /* */ }
  const tel = $('#telefono').value.replace(/\D/g, '');
  const msg = encodeURIComponent(`Hola, olvidé mi PIN de Mandi Express. Mi teléfono es ${tel || '(escribe tu número)'}.`);
  if (w) location.href = `https://wa.me/52${w}?text=${msg}`;
  else $('#err').textContent = 'Escríbele a Mandi por WhatsApp y te ponemos un PIN nuevo.';
});
