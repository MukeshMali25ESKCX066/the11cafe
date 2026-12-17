import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import {pool} from './db.js';

export function requestDevice(req) {
  const agent=String(req.headers['user-agent']||'');
  const device=/iPad|iPhone|iPod/i.test(agent)?'iOS'
    :/Android/i.test(agent)?'Android'
    :/Windows/i.test(agent)?'Windows'
    :/Macintosh|Mac OS/i.test(agent)?'macOS'
    :/Linux/i.test(agent)?'Linux'
    :'Unknown device';
  const browser=/Edg\//i.test(agent)?'Edge'
    :/OPR\//i.test(agent)?'Opera'
    :/Chrome\//i.test(agent)?'Chrome'
    :/Firefox\//i.test(agent)?'Firefox'
    :/Safari\//i.test(agent)?'Safari'
    :'Unknown browser';
  return {device,browser};
}

export async function createSessionToken(executor,user,req,authLevel='password') {
  const sessionId=crypto.randomUUID();
  const {device,browser}=requestDevice(req);
  const tokenVersion=Number(user.token_version||0);
  await executor.query(
    `INSERT INTO user_sessions(id,user_id,token_version,auth_level,device_name,browser,ip_address,expires_at)
     VALUES(?,?,?,?,?,?,?,DATE_ADD(NOW(),INTERVAL 12 HOUR))`,
    [sessionId,user.id,tokenVersion,authLevel,device,browser,req.ip||null]
  );
  const token=jwt.sign({
    id:user.id,role:user.role,name:user.name,email:user.email,
    token_version:tokenVersion,auth_level:authLevel,jti:sessionId
  },process.env.JWT_SECRET,{expiresIn:'12h'});
  return {token,sessionId};
}

export function signChallengeToken(user,activityId) {
  return jwt.sign({
    id:user.id,purpose:'two_factor',token_version:Number(user.token_version||0),
    login_activity_id:Number(activityId)
  }, process.env.JWT_SECRET, { expiresIn:'5m' });
}
export function verifyChallengeToken(token) {
  const claims = jwt.verify(token, process.env.JWT_SECRET);
  if (claims.purpose !== 'two_factor' || !Number.isInteger(Number(claims.id)) || Number(claims.id)<1
      || !Number.isInteger(Number(claims.login_activity_id)) || Number(claims.login_activity_id)<1) {
    throw new Error('Invalid two-factor challenge');
  }
  return claims;
}
export async function requireAuth(req,res,next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i,'');
  if (!token) return res.status(401).json({error:'Login required'});
  let claims;
  try { claims = jwt.verify(token, process.env.JWT_SECRET); }
  catch { return res.status(401).json({error:'Session expired. Please login again.'}); }
  if (claims.purpose === 'two_factor') return res.status(401).json({error:'Complete authenticator verification first'});
  try {
    const [[user]] = await pool.query(
      `SELECT u.active,u.two_factor_enabled,u.token_version,u.cafe_id,s.id session_id,
       s.token_version session_token_version,s.revoked_at,
       (s.revoked_at IS NULL AND s.expires_at>NOW()) session_valid
       FROM users u LEFT JOIN user_sessions s ON s.id=? AND s.user_id=u.id
       WHERE u.id=?`,
      [claims.jti,claims.id]
    );
    if (!claims.jti || !user || !user.session_id || !Number(user.active) || !Number(user.session_valid)
        || Number(user.token_version) !== Number(claims.token_version||0)
        || Number(user.session_token_version) !== Number(claims.token_version||0)) {
      return res.status(401).json({error:'Session expired. Please login again.'});
    }
    if (Number(user.two_factor_enabled) && claims.auth_level !== 'authenticator') {
      return res.status(401).json({error:'Authenticator verification is required. Please sign in again.'});
    }
    await pool.query(
      'UPDATE user_sessions SET last_active_at=NOW() WHERE id=? AND user_id=? AND revoked_at IS NULL AND last_active_at<DATE_SUB(NOW(),INTERVAL 2 MINUTE)',
      [claims.jti,claims.id]
    );
    req.user = {...claims,cafe_id:Number(user.cafe_id)};
    next();
  }
  catch(error) {
    console.error('Session verification failed:',error);
    return res.status(503).json({error:'Could not verify your session. Please try again.'});
  }
}
export function allowRoles(...roles) {
  return (req,res,next) => roles.includes(req.user?.role)
    ? next() : res.status(403).json({error:'You do not have permission for this action'});
}
