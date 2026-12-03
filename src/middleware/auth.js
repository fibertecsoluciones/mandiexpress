/** Exige sesión iniciada con alguno de los roles indicados. */
export const requiere = (...roles) => (req, res, next) => {
  const u = req.session?.usuario;
  if (!u) return res.status(401).json({ error: 'Inicia sesión' });
  if (roles.length && !roles.includes(u.rol)) return res.status(403).json({ error: 'No tienes permiso' });
  req.usuario = u;
  next();
};
