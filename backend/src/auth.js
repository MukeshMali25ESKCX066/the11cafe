import jwt from 'jsonwebtoken';
export function signToken(user) {
  return jwt.sign({ id:user.id, role:user.role, name:user.name, email:user.email },
    process.env.JWT_SECRET, { expiresIn:'12h' });
}
export function requireAuth(req,res,next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i,'');
  if (!token) return res.status(401).json({error:'Login required'});
  try { req.user = jwt.verify(token, process.env.JWT_SECRET); next(); }
  catch { return res.status(401).json({error:'Session expired. Please login again.'}); }
}
export function allowRoles(...roles) {
  return (req,res,next) => roles.includes(req.user?.role)
    ? next() : res.status(403).json({error:'You do not have permission for this action'});
}
