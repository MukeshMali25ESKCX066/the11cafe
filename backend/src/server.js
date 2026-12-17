import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import QRCode from 'qrcode';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import rateLimit from 'express-rate-limit';
import { pool } from './db.js';
import {
 createSessionToken, signChallengeToken, verifyChallengeToken, requestDevice,
 requireAuth, allowRoles
} from './auth.js';
import {
 createRecoveryCodes, decryptTotpSecret, encryptTotpSecret, createTotpSecret,
 hashRecoveryCode, matchingTotpStep
} from './totp.js';
dotenv.config();
const app = express();
const allowedOrigins = new Set((process.env.FRONTEND_URL || 'http://localhost:5173,http://localhost:5174').split(',').map(origin=>origin.trim()).filter(Boolean));
if(process.env.NODE_ENV!=='production'){
 for(const origin of ['http://localhost:5173','http://localhost:5174','http://127.0.0.1:5173','http://127.0.0.1:5174'])allowedOrigins.add(origin);
}
app.use(cors({origin:(origin,callback)=>{
 if(!origin||allowedOrigins.has(origin))return callback(null,true);
 callback(new Error('Origin is not allowed by CORS'));
}}));
app.use(express.json({limit:'1mb'}));
const uploadDirectory=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../uploads');
fs.mkdirSync(uploadDirectory,{recursive:true});
app.use('/uploads',express.static(uploadDirectory));
const imageExtensions={'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp'};
const imageUpload=multer({storage:multer.diskStorage({
 destination:uploadDirectory,
 filename:(_req,file,callback)=>callback(null,`${crypto.randomUUID()}${imageExtensions[file.mimetype]}`)
}),limits:{fileSize:5*1024*1024},fileFilter:(_req,file,callback)=>{
 if(!imageExtensions[file.mimetype])return callback(new Error('Upload a JPG, PNG or WebP image'));
 callback(null,true);
}});
const paymentProofDirectory=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../private/payment-proofs');
fs.mkdirSync(paymentProofDirectory,{recursive:true});
const paymentProofUpload=multer({storage:multer.diskStorage({
 destination:paymentProofDirectory,
 filename:(_req,file,callback)=>callback(null,`${crypto.randomUUID()}${imageExtensions[file.mimetype]}`)
}),limits:{fileSize:5*1024*1024},fileFilter:(_req,file,callback)=>{
 if(!imageExtensions[file.mimetype])return callback(new Error('Upload a JPG, PNG or WebP payment proof'));
 callback(null,true);
}});
function parseMenuImage(req,res,next){
 imageUpload.single('image')(req,res,error=>{
  if(error)return res.status(400).json({error:error.message||'Image upload failed'});
  next();
 });
}
function parsePaymentProof(req,res,next){
 paymentProofUpload.single('proof')(req,res,error=>{
  if(error)return res.status(400).json({error:error.message||'Payment proof upload failed'});
  next();
 });
}
app.use('/api/auth/login', rateLimit({windowMs:15*60*1000,limit:20}));
const admin = [requireAuth,allowRoles('ADMIN')];
const staff = [requireAuth,allowRoles('ADMIN','MANAGER')];
const money = n => Math.round(Number(n)*100)/100;
const validUpiVpa = value => /^[A-Za-z0-9._-]{2,128}@[A-Za-z0-9.-]{2,64}$/.test(String(value||'').trim());
const twoFactorLimiter = rateLimit({
 windowMs:15*60*1000,
 limit:10,
 standardHeaders:true,
 legacyHeaders:false,
 message:{error:'Too many authenticator attempts. Try again in 15 minutes.'}
});
const paymentProofLimiter=rateLimit({
 windowMs:15*60*1000,
 limit:5,
 standardHeaders:true,
 legacyHeaders:false,
 message:{error:'Too many payment proof uploads. Try again later.'}
});
const publicUser = user => ({id:user.id,name:user.name,email:user.email,role:user.role});

async function configuredGstRate(executor){
 const [[setting]]=await executor.query("SELECT setting_value FROM cafe_settings WHERE setting_key='preferences_system'");
 if(!setting)return 5;
 let preferences;
 try{preferences=JSON.parse(setting.setting_value)}catch{throw new Error('Saved tax settings are invalid');}
 const rate=Number(preferences.gstRate??5);
 if(!Number.isFinite(rate)||rate<0||rate>100)throw new Error('Saved tax rate is outside the supported range');
 return rate;
}

async function prepareFinalBill(connection,sessionId){
 const [[bill]]=await connection.query('SELECT * FROM bills WHERE session_id=? FOR UPDATE',[sessionId]);
 if(!bill)throw new Error('Bill not found for this session');
 const gstRate=await configuredGstRate(connection);
 const subtotal=Number(bill.subtotal),discount=Number(bill.discount||0);
 const tax=money(subtotal*gstRate/100),total=money(Math.max(0,subtotal+tax-discount));
 await connection.query('UPDATE bills SET tax_amount=?,grand_total=? WHERE session_id=?',[tax,total,sessionId]);
 return {...bill,subtotal,tax_amount:tax,discount,grand_total:total};
}

function createUpiLink(reference,amount,tableName){
 const vpa=String(process.env.UPI_VPA||'').trim();
 if(!validUpiVpa(vpa))throw new Error('UPI payments are not configured. Ask the cafe manager to configure the merchant UPI ID.');
 const params=new URLSearchParams({
  pa:vpa,pn:String(process.env.UPI_PAYEE_NAME||'The Elevene 11 Cafe').slice(0,70),
  am:Number(amount).toFixed(2),cu:'INR',tn:`${tableName} Bill`.slice(0,80),tr:reference
 });
 return `upi://pay?${params.toString()}`;
}

async function writeSecurityEvent(executor,req,userId,eventType){
 await executor.query('INSERT INTO user_security_events(user_id,event_type,ip_address) VALUES(?,?,?)',
  [userId,eventType,req.ip||null]);
}

async function writeLoginActivity(executor,req,userId,authMethod,status,sessionId=null){
 const {device,browser}=requestDevice(req);
 const [result]=await executor.query(
  'INSERT INTO user_login_activity(user_id,auth_method,status,device_name,browser,ip_address,session_id) VALUES(?,?,?,?,?,?,?)',
  [userId,authMethod,status,device,browser,req.ip||null,sessionId]
 );
 return result.insertId;
}

async function verifyUserSecondFactor(connection,user,body){
 const hasTotp=typeof body.code==='string'&&body.code.trim()!=='';
 const hasRecovery=typeof body.recovery_code==='string'&&body.recovery_code.trim()!=='';
 if(hasTotp===hasRecovery)return false;
 if(hasTotp){
  if(!user.two_factor_secret_encrypted)return false;
  const secret=decryptTotpSecret(user.two_factor_secret_encrypted);
  const step=matchingTotpStep(secret,body.code);
  if(step===null)return false;
  const [result]=await connection.query(
   'UPDATE users SET two_factor_last_used_step=? WHERE id=? AND two_factor_enabled=1 AND (two_factor_last_used_step IS NULL OR two_factor_last_used_step<?)',
   [step,user.id,step]
  );
  return Number(result.affectedRows)===1;
 }
 const codeHash=hashRecoveryCode(body.recovery_code);
 if(!codeHash)return false;
 const [result]=await connection.query(
  'UPDATE user_recovery_codes SET used_at=NOW() WHERE user_id=? AND code_hash=? AND used_at IS NULL',
  [user.id,codeHash]
 );
 return Number(result.affectedRows)===1;
}

function insertRecoveryCodes(connection,userId,codes){
 const values=codes.flatMap(code=>[userId,hashRecoveryCode(code)]);
 const placeholders=codes.map(()=>'(?,?)').join(',');
 return connection.query(`INSERT INTO user_recovery_codes(user_id,code_hash) VALUES ${placeholders}`,values);
}

function handleTwoFactorError(res,error,action,message){
 if(error.code==='TOTP_ENCRYPTION_KEY_INVALID'){
  return res.status(503).json({error:'Authenticator encryption key is missing or invalid; contact the administrator.'});
 }
 console.error(`${action}:`,error);
 return res.status(500).json({error:message});
}

app.get('/api/health',async(_,res)=>{
 try{
  await pool.query('SELECT id FROM users LIMIT 1');
  res.json({ok:true,brand:'The Elevene 11 Cafe',database:'connected'});
 }catch(error){
  console.error('Database health check failed:',error);
  res.status(503).json({ok:false,error:'Database unavailable'});
 }
});

app.post('/api/auth/login',async(req,res)=>{
 let connection;
 let transaction=false;
 try{
  const {email,password}=req.body;
  connection=await pool.getConnection();
  await connection.beginTransaction();
  transaction=true;
  const [rows]=await connection.query('SELECT * FROM users WHERE email=? AND active=1',[String(email||'').toLowerCase()]);
  if(!rows.length){
   await connection.rollback();transaction=false;
   return res.status(401).json({error:'Invalid email or password'});
  }
  const user=rows[0];
  if(!await bcrypt.compare(password||'',user.password_hash)){
   await writeLoginActivity(connection,req,user.id,'PASSWORD','FAILED');
   await connection.commit();transaction=false;
   return res.status(401).json({error:'Invalid email or password'});
  }
  if(Number(user.two_factor_enabled)){
   const activityId=await writeLoginActivity(connection,req,user.id,'TWO_FACTOR','PENDING');
   const challengeToken=signChallengeToken(user,activityId);
   await connection.commit();transaction=false;
   return res.json({two_factor_required:true,challenge_token:challengeToken});
  }
  const session=await createSessionToken(connection,user,req,'password');
  await writeLoginActivity(connection,req,user.id,'PASSWORD','SUCCESS',session.sessionId);
  await connection.commit();transaction=false;
  res.json({token:session.token,user:publicUser(user)});
 }catch(error){
  if(transaction){try{await connection.rollback()}catch(rollbackError){console.error('Login rollback failed:',rollbackError)}}
  console.error('Login request failed:',error);
  res.status(500).json({error:'Login service unavailable; check server logs.'});
 }finally{
  if(connection)connection.release();
 }
});
app.get('/api/auth/me',requireAuth,(req,res)=>res.json({user:req.user}));

app.post('/api/auth/logout',...staff,async(req,res)=>{
 try{
  const [result]=await pool.query(
   'UPDATE user_sessions SET revoked_at=NOW() WHERE id=? AND user_id=? AND revoked_at IS NULL',
   [req.user.jti,req.user.id]
  );
  if(!Number(result.affectedRows))return res.status(401).json({error:'This session is already closed.'});
  await writeSecurityEvent(pool,req,req.user.id,'session_logged_out');
  res.json({ok:true});
 }catch(error){console.error('Session logout failed:',error);res.status(500).json({error:'Could not close this session.'});}
});

app.get('/api/auth/security/sessions',...staff,async(req,res)=>{
 try{
  const [sessions]=await pool.query(
   `SELECT s.id session_id,s.device_name,s.browser,s.ip_address,s.created_at,s.last_active_at,s.expires_at,
    IF(s.id=?,1,0) is_current
    FROM user_sessions s JOIN users u ON u.id=s.user_id
    WHERE s.user_id=? AND s.token_version=u.token_version AND s.revoked_at IS NULL AND s.expires_at>NOW()
    ORDER BY is_current DESC,s.last_active_at DESC`,
   [req.user.jti,req.user.id]
  );
  res.json(sessions.map(session=>({...session,is_current:Boolean(Number(session.is_current))})));
 }catch(error){console.error('Active session lookup failed:',error);res.status(500).json({error:'Could not load active sessions.'});}
});

app.post('/api/auth/security/sessions/revoke-others',...staff,async(req,res)=>{
 try{
  const [result]=await pool.query(
   'UPDATE user_sessions SET revoked_at=NOW() WHERE user_id=? AND id<>? AND revoked_at IS NULL AND expires_at>NOW()',
   [req.user.id,req.user.jti]
  );
  await writeSecurityEvent(pool,req,req.user.id,'other_sessions_revoked');
  res.json({revoked:Number(result.affectedRows)});
 }catch(error){console.error('Other-session revocation failed:',error);res.status(500).json({error:'Could not close other sessions.'});}
});

app.post('/api/auth/security/sessions/:sessionId/revoke',twoFactorLimiter,...staff,async(req,res)=>{
 let connection;
 let transaction=false;
 try{
  connection=await pool.getConnection();
  await connection.beginTransaction();
  transaction=true;
  const [users]=await connection.query(
   'SELECT id,two_factor_enabled,two_factor_secret_encrypted FROM users WHERE id=? AND active=1 FOR UPDATE',
   [req.user.id]
  );
  const user=users[0];
  if(!user){await connection.rollback();transaction=false;return res.status(401).json({error:'User account not found.'});}
  if(Number(user.two_factor_enabled)&&!await verifyUserSecondFactor(connection,user,{code:String(req.body?.code||'')})){
   await connection.rollback();transaction=false;
   return res.status(401).json({error:'Enter a valid, unused authenticator code to sign out this session.'});
  }
  const [sessions]=await connection.query(
   'SELECT id FROM user_sessions WHERE id=? AND user_id=? AND token_version=? AND revoked_at IS NULL AND expires_at>NOW() FOR UPDATE',
   [req.params.sessionId,req.user.id,req.user.token_version]
  );
  if(!sessions.length){await connection.rollback();transaction=false;return res.status(404).json({error:'Active session not found.'});}
  await connection.query('UPDATE user_sessions SET revoked_at=NOW() WHERE id=? AND user_id=?',[req.params.sessionId,req.user.id]);
  await writeSecurityEvent(connection,req,req.user.id,'session_revoked');
  await connection.commit();
  transaction=false;
  res.json({ok:true,is_current:req.params.sessionId===req.user.jti});
 }catch(error){
  if(transaction){try{await connection.rollback()}catch(rollbackError){console.error('Session revocation rollback failed:',rollbackError)}}
  console.error('Session revocation failed:',error);
  res.status(500).json({error:'Could not close this session.'});
 }finally{if(connection)connection.release();}
});

app.get('/api/auth/security/activity',...staff,async(req,res)=>{
 try{
  await pool.query(
   "UPDATE user_login_activity SET status='EXPIRED' WHERE user_id=? AND status='PENDING' AND created_at<DATE_SUB(NOW(),INTERVAL 5 MINUTE)",
   [req.user.id]
  );
  const [activity]=await pool.query(
   'SELECT id,auth_method,status,device_name,browser,ip_address,session_id,created_at FROM user_login_activity WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 20',
   [req.user.id]
  );
  res.json(activity);
 }catch(error){console.error('Login activity lookup failed:',error);res.status(500).json({error:'Could not load login activity.'});}
});

async function completeTwoFactorLogin(req,res){
 let challenge;
 try{challenge=verifyChallengeToken(String(req.body?.challenge_token||''))}
 catch{return res.status(401).json({error:'Verification challenge expired. Please sign in again.'})}
 let connection;
 let transaction=false;
 try{
  connection=await pool.getConnection();
  await connection.beginTransaction();
  transaction=true;
  const [users]=await connection.query(
   'SELECT id,name,email,role,active,two_factor_enabled,two_factor_secret_encrypted,token_version FROM users WHERE id=? AND active=1 AND two_factor_enabled=1 FOR UPDATE',
   [challenge.id]
  );
  let user=users[0];
  if(!user){await connection.rollback();transaction=false;return res.status(401).json({error:'Verification challenge is no longer valid. Please sign in again.'});}
  if(Number(user.token_version)!==Number(challenge.token_version||0)){
   await connection.rollback();transaction=false;
   return res.status(401).json({error:'Verification challenge is no longer valid. Please sign in again.'});
  }
  const [[activity]]=await connection.query(
   'SELECT id FROM user_login_activity WHERE id=? AND user_id=? AND status=? FOR UPDATE',
   [challenge.login_activity_id,user.id,'PENDING']
  );
  if(!activity){await connection.rollback();transaction=false;return res.status(401).json({error:'Verification challenge is no longer valid. Please sign in again.'});}
  const verified=await verifyUserSecondFactor(connection,user,req.body||{});
  if(!verified){
   await connection.rollback();transaction=false;
   await writeLoginActivity(pool,req,user.id,'TWO_FACTOR','FAILED');
   return res.status(401).json({error:'Invalid or already-used authenticator or recovery code.'});
  }
  if(typeof req.body?.recovery_code==='string'&&req.body.recovery_code.trim()){
   await connection.query('UPDATE users SET token_version=token_version+1 WHERE id=?',[user.id]);
   await connection.query('UPDATE user_sessions SET revoked_at=NOW() WHERE user_id=? AND revoked_at IS NULL',[user.id]);
   const [[updatedUser]]=await connection.query('SELECT id,name,email,role,token_version FROM users WHERE id=?',[user.id]);
   user=updatedUser;
  }
  const session=await createSessionToken(connection,user,req,'authenticator');
  await connection.query('UPDATE user_login_activity SET status=?,session_id=? WHERE id=? AND user_id=?',
   ['SUCCESS',session.sessionId,activity.id,user.id]);
  await writeSecurityEvent(connection,req,user.id,'two_factor_login');
  await connection.commit();transaction=false;
  res.json({token:session.token,user:publicUser(user)});
 }catch(error){
  if(transaction){try{await connection.rollback()}catch(rollbackError){console.error('Authenticator login rollback failed:',rollbackError)}}
  return handleTwoFactorError(res,error,'Authenticator login verification failed','Could not verify the authenticator code.');
 }finally{
  if(connection)connection.release();
 }
}

app.post('/api/auth/2fa/verify',twoFactorLimiter,completeTwoFactorLogin);
app.post('/api/auth/2fa/recovery',twoFactorLimiter,completeTwoFactorLogin);

app.get('/api/auth/2fa/status',...staff,async(req,res)=>{
 try{
  const [[user]]=await pool.query(
   `SELECT u.two_factor_enabled,u.two_factor_confirmed_at,
    (SELECT COUNT(*) FROM user_recovery_codes c WHERE c.user_id=u.id AND c.used_at IS NULL) recovery_codes_remaining
    FROM users u WHERE u.id=?`,
   [req.user.id]
  );
  if(!user)return res.status(404).json({error:'User account not found'});
  res.json({
   enabled:Boolean(Number(user.two_factor_enabled)),
   confirmed_at:user.two_factor_confirmed_at,
   recovery_codes_remaining:Number(user.recovery_codes_remaining)
  });
 }catch(error){return handleTwoFactorError(res,error,'Authenticator status lookup failed','Could not load security settings.');}
});

app.post('/api/auth/2fa/setup',...staff,async(req,res)=>{
 try{
  const [[user]]=await pool.query('SELECT two_factor_enabled FROM users WHERE id=?',[req.user.id]);
  if(!user)return res.status(404).json({error:'User account not found'});
  if(Number(user.two_factor_enabled))return res.status(409).json({error:'Authenticator is already enabled'});
  const secret=createTotpSecret();
  const encrypted=encryptTotpSecret(secret);
  const [updated]=await pool.query(
   'UPDATE users SET two_factor_secret_encrypted=?,two_factor_confirmed_at=NULL,two_factor_method=?,two_factor_last_used_step=NULL WHERE id=? AND two_factor_enabled=0',
   [encrypted,'AUTHENTICATOR',req.user.id]
  );
  if(!Number(updated.affectedRows))return res.status(409).json({error:'Authenticator status changed. Reload security settings and try again.'});
  const issuer='The Elevene 11 Cafe';
  const label=encodeURIComponent(`${issuer}:${req.user.email}`);
  const uri=`otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
  const qr=await QRCode.toDataURL(uri,{width:280,margin:2,errorCorrectionLevel:'M'});
  await writeSecurityEvent(pool,req,req.user.id,'two_factor_setup_started');
  res.json({qr,manual_entry_key:secret});
 }catch(error){return handleTwoFactorError(res,error,'Authenticator setup failed','Could not start authenticator setup.');}
});

app.post('/api/auth/2fa/enable',twoFactorLimiter,...staff,async(req,res)=>{
 let connection;
 let transaction=false;
 try{
  const code=String(req.body?.code||'');
  if(!/^\d{6}$/.test(code))return res.status(400).json({error:'Enter the 6-digit authenticator code.'});
  connection=await pool.getConnection();
  await connection.beginTransaction();
  transaction=true;
  const [users]=await connection.query(
   'SELECT id,name,email,role,token_version,two_factor_enabled,two_factor_secret_encrypted FROM users WHERE id=? FOR UPDATE',
   [req.user.id]
  );
  const user=users[0];
  if(!user){await connection.rollback();transaction=false;return res.status(404).json({error:'User account not found'});}
  if(Number(user.two_factor_enabled)){await connection.rollback();transaction=false;return res.status(409).json({error:'Authenticator is already enabled'});}
  if(!user.two_factor_secret_encrypted){await connection.rollback();transaction=false;return res.status(400).json({error:'Start authenticator setup before enabling it.'});}
  const secret=decryptTotpSecret(user.two_factor_secret_encrypted);
  const step=matchingTotpStep(secret,code);
  if(step===null){await connection.rollback();transaction=false;return res.status(400).json({error:'That code is invalid or expired. Check your authenticator app and try again.'});}
  await connection.query(
   'UPDATE users SET two_factor_enabled=1,two_factor_confirmed_at=NOW(),two_factor_method=?,two_factor_last_used_step=?,token_version=token_version+1 WHERE id=?',
   ['AUTHENTICATOR',step,user.id]
  );
  await connection.query('UPDATE user_sessions SET revoked_at=NOW() WHERE user_id=? AND revoked_at IS NULL',[user.id]);
  const recoveryCodes=createRecoveryCodes();
  await connection.query('DELETE FROM user_recovery_codes WHERE user_id=?',[user.id]);
  await insertRecoveryCodes(connection,user.id,recoveryCodes);
  await writeSecurityEvent(connection,req,user.id,'two_factor_enabled');
  const [[sessionUser]]=await connection.query('SELECT id,name,email,role,token_version FROM users WHERE id=?',[user.id]);
  const session=await createSessionToken(connection,sessionUser,req,'authenticator');
  await connection.commit();
  transaction=false;
  res.json({
   enabled:true,recovery_codes:recoveryCodes,
   token:session.token,user:publicUser(sessionUser)
  });
 }catch(error){
  if(transaction){try{await connection.rollback()}catch(rollbackError){console.error('Authenticator enable rollback failed:',rollbackError)}}
  return handleTwoFactorError(res,error,'Authenticator enable failed','Could not enable the authenticator.');
 }finally{
  if(connection)connection.release();
 }
});

app.post('/api/auth/2fa/disable',twoFactorLimiter,...staff,async(req,res)=>{
 let connection;
 let transaction=false;
 try{
  const password=String(req.body?.password||'');
  if(!password)return res.status(400).json({error:'Enter your current password to disable the authenticator.'});
  connection=await pool.getConnection();
  await connection.beginTransaction();
  transaction=true;
  const [users]=await connection.query(
   'SELECT id,name,email,role,token_version,password_hash,two_factor_enabled,two_factor_secret_encrypted FROM users WHERE id=? FOR UPDATE',
   [req.user.id]
  );
  const user=users[0];
  if(!user){await connection.rollback();transaction=false;return res.status(404).json({error:'User account not found'});}
  if(!Number(user.two_factor_enabled)){await connection.rollback();transaction=false;return res.status(409).json({error:'Authenticator is not enabled'});}
  if(!await bcrypt.compare(password,user.password_hash)){await connection.rollback();transaction=false;return res.status(401).json({error:'Current password is incorrect.'});}
  if(!await verifyUserSecondFactor(connection,user,req.body||{})){await connection.rollback();transaction=false;return res.status(401).json({error:'Enter a valid unused authenticator or recovery code.'});}
  await connection.query(
   'UPDATE users SET two_factor_enabled=0,two_factor_secret_encrypted=NULL,two_factor_confirmed_at=NULL,two_factor_method=NULL,two_factor_last_used_step=NULL,token_version=token_version+1 WHERE id=?',
   [user.id]
  );
  await connection.query('UPDATE user_sessions SET revoked_at=NOW() WHERE user_id=? AND revoked_at IS NULL',[user.id]);
  await connection.query('DELETE FROM user_recovery_codes WHERE user_id=?',[user.id]);
  await writeSecurityEvent(connection,req,user.id,'two_factor_disabled');
  const [[sessionUser]]=await connection.query('SELECT id,name,email,role,token_version FROM users WHERE id=?',[user.id]);
  const session=await createSessionToken(connection,sessionUser,req,'password');
  await connection.commit();
  transaction=false;
  res.json({enabled:false,token:session.token,user:publicUser(sessionUser)});
 }catch(error){
  if(transaction){try{await connection.rollback()}catch(rollbackError){console.error('Authenticator disable rollback failed:',rollbackError)}}
  return handleTwoFactorError(res,error,'Authenticator disable failed','Could not disable the authenticator.');
 }finally{
  if(connection)connection.release();
 }
});

app.post('/api/auth/2fa/regenerate',twoFactorLimiter,...staff,async(req,res)=>{
 let connection;
 let transaction=false;
 try{
  const password=String(req.body?.password||'');
  if(!password)return res.status(400).json({error:'Enter your current password to regenerate recovery codes.'});
  connection=await pool.getConnection();
  await connection.beginTransaction();
  transaction=true;
  const [users]=await connection.query(
   'SELECT id,name,email,role,token_version,password_hash,two_factor_enabled,two_factor_secret_encrypted FROM users WHERE id=? FOR UPDATE',
   [req.user.id]
  );
  const user=users[0];
  if(!user){await connection.rollback();transaction=false;return res.status(404).json({error:'User account not found'});}
  if(!Number(user.two_factor_enabled)){await connection.rollback();transaction=false;return res.status(409).json({error:'Enable the authenticator before regenerating recovery codes.'});}
  if(!await bcrypt.compare(password,user.password_hash)){await connection.rollback();transaction=false;return res.status(401).json({error:'Current password is incorrect.'});}
  if(!await verifyUserSecondFactor(connection,user,req.body||{})){await connection.rollback();transaction=false;return res.status(401).json({error:'Enter a valid unused authenticator or recovery code.'});}
  const recoveryCodes=createRecoveryCodes();
  await connection.query('DELETE FROM user_recovery_codes WHERE user_id=?',[user.id]);
  await insertRecoveryCodes(connection,user.id,recoveryCodes);
  await connection.query('UPDATE users SET token_version=token_version+1 WHERE id=?',[user.id]);
  await connection.query('UPDATE user_sessions SET revoked_at=NOW() WHERE user_id=? AND revoked_at IS NULL',[user.id]);
  await writeSecurityEvent(connection,req,user.id,'recovery_codes_regenerated');
  const [[sessionUser]]=await connection.query('SELECT id,name,email,role,token_version FROM users WHERE id=?',[user.id]);
  const session=await createSessionToken(connection,sessionUser,req,'authenticator');
  await connection.commit();
  transaction=false;
  res.json({
   recovery_codes:recoveryCodes,
   token:session.token,user:publicUser(sessionUser)
  });
 }catch(error){
  if(transaction){try{await connection.rollback()}catch(rollbackError){console.error('Recovery-code rotation rollback failed:',rollbackError)}}
  return handleTwoFactorError(res,error,'Recovery-code rotation failed','Could not regenerate recovery codes.');
 }finally{
  if(connection)connection.release();
 }
});

// Admin-only user management: only ADMIN and MANAGER roles are supported.
app.get('/api/users',...admin,async(_,res)=>{const [r]=await pool.query('SELECT id,name,email,role,active,created_at FROM users ORDER BY id');res.json(r);});
app.post('/api/users',...admin,async(req,res)=>{
 const {name,email,password,role}=req.body;
 if(!name||!email||!password||!['ADMIN','MANAGER'].includes(role)) return res.status(400).json({error:'Name, email, password and valid role are required'});
 const hash=await bcrypt.hash(password,12);
 try {const [r]=await pool.query('INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)',[name,email.toLowerCase(),hash,role]);res.status(201).json({id:r.insertId});}
 catch(e){res.status(400).json({error:'Email may already exist'});}
});
app.patch('/api/users/:id',...admin,async(req,res)=>{
 const id=Number(req.params.id),{name,email,role,active}=req.body;
 if(!Number.isInteger(id)||id<1)return res.status(400).json({error:'Invalid user ID'});
 if(name!==undefined&&!String(name).trim())return res.status(400).json({error:'Name cannot be empty'});
 if(email!==undefined&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email)))return res.status(400).json({error:'Enter a valid email address'});
 if(role!==undefined&&!['ADMIN','MANAGER'].includes(role))return res.status(400).json({error:'Invalid role'});
 if(active!==undefined&&typeof active!=='boolean')return res.status(400).json({error:'Active must be true or false'});
 const [[target]]=await pool.query('SELECT id,role,active FROM users WHERE id=?',[id]);
 if(!target)return res.status(404).json({error:'User not found'});
 const nextRole=role??target.role,nextActive=active??Boolean(target.active);
 if(id===Number(req.user.id)&&!nextActive)return res.status(409).json({error:'You cannot deactivate your own account'});
 if(target.role==='ADMIN'&&target.active&&(!nextActive||nextRole!=='ADMIN')){
  const [[admins]]=await pool.query("SELECT COUNT(*) count FROM users WHERE role='ADMIN' AND active=1");
  if(Number(admins.count)<=1)return res.status(409).json({error:'At least one active admin account is required'});
 }
 try{
  await pool.query('UPDATE users SET name=COALESCE(?,name),email=COALESCE(?,email),role=COALESCE(?,role),active=COALESCE(?,active) WHERE id=?',
   [name===undefined?null:String(name).trim(),email===undefined?null:String(email).trim().toLowerCase(),role??null,active===undefined?null:Number(active),id]);
  res.json({ok:true});
 }catch(e){res.status(400).json({error:'Email may already be in use'});}
});

// Tables and QR
app.get('/api/tables',...staff,async(_,res)=>{
 const [rows]=await pool.query(`SELECT t.id,t.table_name,t.qr_token,t.active,s.id session_id,s.status session_status,s.started_at session_started_at,
 COALESCE(b.grand_total,0) grand_total,COALESCE(b.payment_status,'UNPAID') payment_status
 FROM cafe_tables t LEFT JOIN customer_sessions s ON s.table_id=t.id AND s.status<>'CLOSED'
 LEFT JOIN bills b ON b.session_id=s.id ORDER BY t.id`);
 res.json(rows);
});
app.post('/api/tables',...staff,async(req,res)=>{
 const name=String(req.body.table_name||'').trim(); if(!name)return res.status(400).json({error:'Table name required'});
 try {const token=crypto.randomBytes(24).toString('hex');const [r]=await pool.query('INSERT INTO cafe_tables(table_name,qr_token) VALUES(?,?)',[name,token]);res.status(201).json({id:r.insertId,table_name:name,qr_token:token});}
 catch(e){res.status(400).json({error:'Table name already exists'});}
});
app.delete('/api/tables/:id',...staff,async(req,res)=>{
 const [active]=await pool.query("SELECT id FROM customer_sessions WHERE table_id=? AND status<>'CLOSED'",[req.params.id]);
 if(active.length)return res.status(409).json({error:'End the active session before deactivating this table'});
 await pool.query('UPDATE cafe_tables SET active=0 WHERE id=?',[req.params.id]);res.json({ok:true});
});
app.get('/api/tables/:id/qr',...staff,async(req,res)=>{
 const [r]=await pool.query('SELECT qr_token FROM cafe_tables WHERE id=? AND active=1',[req.params.id]);
 if(!r.length)return res.status(404).json({error:'Table not found'});
 const base=(process.env.PUBLIC_BASE_URL||'http://localhost:5173').replace(/\/$/,'');
 const url=`${base}/customer/${r[0].qr_token}`;
 res.json({url,qr:await QRCode.toDataURL(url,{width:420,margin:2})});
});

// Public menu & table QR. Scanning joins the table's current active session or starts one.
app.get('/api/customer/:token',async(req,res)=>{
 const conn=await pool.getConnection();
 try{
  await conn.beginTransaction();
  const [t]=await conn.query('SELECT id,table_name FROM cafe_tables WHERE qr_token=? AND active=1 FOR UPDATE',[req.params.token]);
  if(!t.length){await conn.rollback();return res.status(404).json({error:'Invalid table QR'});}
  let [s]=await conn.query("SELECT * FROM customer_sessions WHERE table_id=? AND status<>'CLOSED' FOR UPDATE",[t[0].id]);
  let session=s[0];
  if(!session){const code=crypto.randomUUID();const [ins]=await conn.query("INSERT INTO customer_sessions(table_id,session_code,status) VALUES(?,?,'ACTIVE')",[t[0].id,code]);session={id:ins.insertId,session_code:code,status:'ACTIVE'};await conn.query('INSERT INTO bills(session_id) VALUES(?)',[session.id]);}
  await conn.commit();
  const [items]=await pool.query(`SELECT m.id,m.name,m.description,m.price,m.image_url,c.name category
   FROM menu_items m LEFT JOIN menu_categories c ON c.id=m.category_id WHERE m.available=1 ORDER BY c.name,m.name`);
  const [bill]=await pool.query('SELECT * FROM bills WHERE session_id=?',[session.id]);
  let paymentRequest=null,upiLink=null,upiQr=null;
  const [[request]]=await pool.query('SELECT * FROM payment_requests WHERE session_id=?',[session.id]);
  if(request){
   paymentRequest={id:request.id,method:request.method,status:request.status,reference:request.reference};
   if(request.method==='UPI'&&request.status!=='REJECTED'&&validUpiVpa(process.env.UPI_VPA)){
    try{upiLink=createUpiLink(request.reference,bill[0].grand_total,t[0].table_name);upiQr=await QRCode.toDataURL(upiLink,{width:260,margin:1});}
    catch(error){console.error('UPI payment instructions unavailable:',error.message);}
   }
  }
  res.json({table:t[0],session:{id:session.id,code:session.session_code,status:session.status},menu:items,bill:bill[0],
   payment_request:paymentRequest,upi_configured:validUpiVpa(process.env.UPI_VPA),upi_link:upiLink,upi_qr:upiQr});
 }catch(e){try{await conn.rollback()}catch(rollbackError){console.error('Customer menu rollback failed:',rollbackError)}console.error('Customer menu failed:',e);res.status(500).json({error:'Could not open menu'});}finally{conn.release();}
});
app.post('/api/customer/:token/orders',async(req,res)=>{
 const {items,notes,session_code,client_token,client_request_id}=req.body;
 if(!Array.isArray(items)||!items.length)return res.status(400).json({error:'Add at least one item'});
 if(!client_token||! /^[0-9a-f-]{36}$/i.test(client_token))return res.status(400).json({error:'Customer device token is required'});
 if(!client_request_id||! /^[0-9a-f-]{36}$/i.test(client_request_id))return res.status(400).json({error:'A unique order request ID is required'});
 const conn=await pool.getConnection();
 try{
  await conn.beginTransaction();
  const [t]=await conn.query('SELECT id FROM cafe_tables WHERE qr_token=? AND active=1',[req.params.token]);
  if(!t.length)throw new Error('Invalid table QR');
  const [ss]=await conn.query('SELECT * FROM customer_sessions WHERE table_id=? AND session_code=? FOR UPDATE',[t[0].id,session_code]);
  if(!ss.length)throw new Error('This customer session is closed');
  const session=ss[0];
  const [[existingOrder]]=await conn.query(
   'SELECT id,order_number FROM orders WHERE session_id=? AND client_request_id=?',
   [session.id,client_request_id]
  );
  if(existingOrder){
   const [[client]]=await conn.query(
    'SELECT id FROM session_ordering_clients WHERE session_id=? AND client_token=? LIMIT 1',
    [session.id,client_token]
   );
   if(!client)throw new Error('This customer device is not registered for the session');
   const [[total]]=await conn.query(
    'SELECT COALESCE(SUM(line_total),0) total FROM order_items WHERE order_id=?',
    [existingOrder.id]
   );
   await conn.commit();
   return res.json({order_id:existingOrder.id,order_number:existingOrder.order_number,total:total.total,duplicate:true});
  }
  if(session.status==='PAYMENT_REQUESTED')throw new Error('Ordering is locked because the final bill has been requested');
  if(session.status!=='ACTIVE')throw new Error('This customer session is closed');
  const ids=[...new Set(items.map(x=>Number(x.menu_item_id)))];
  await conn.query('INSERT IGNORE INTO session_ordering_clients(session_id,client_token) VALUES(?,?)',[session.id,client_token]);
  const [menu]=await conn.query(`SELECT id,name,price FROM menu_items WHERE available=1 AND id IN (${ids.map(()=>'?').join(',')})`,ids);
  if(menu.length!==ids.length)throw new Error('One or more items are unavailable');
  const orderNo=`E11-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const [o]=await conn.query(
   'INSERT INTO orders(session_id,order_number,client_request_id,notes) VALUES(?,?,?,?)',
   [session.id,orderNo,client_request_id,String(notes||'').slice(0,500)]
  );
  for(const item of items){
   const m=menu.find(x=>x.id===Number(item.menu_item_id));const q=Math.max(1,Math.min(50,Number(item.quantity)||1));
   await conn.query('INSERT INTO order_items(order_id,menu_item_id,item_name,unit_price,quantity,line_total) VALUES(?,?,?,?,?,?)',[o.insertId,m.id,m.name,m.price,q,money(m.price*q)]);
  }
  const [tot] = await conn.query(
   `SELECT COALESCE(SUM(oi.line_total), 0) AS subtotal
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    WHERE o.session_id = ?
    AND o.status <> 'CANCELLED'`,
   [session.id]
  );
  await conn.query('UPDATE bills SET subtotal=?,grand_total=? WHERE session_id=?',[tot[0].subtotal,tot[0].subtotal,session.id]);
  await conn.commit();res.status(201).json({order_id:o.insertId,order_number:orderNo,total:tot[0].subtotal});
 }catch(e){await conn.rollback();res.status(400).json({error:e.message||'Could not place order'});}finally{conn.release();}
});
app.get('/api/customer/session/:code',async(req,res)=>{
 const [s]=await pool.query(`SELECT s.id,s.status,s.started_at,t.table_name,b.id bill_id,b.subtotal,b.tax_amount,b.discount,b.grand_total,b.payment_status,b.payment_method,b.paid_amount,b.paid_at,
 pr.id payment_request_id,pr.method requested_method,pr.status payment_request_status,pr.reference payment_reference
 FROM customer_sessions s JOIN cafe_tables t ON t.id=s.table_id JOIN bills b ON b.session_id=s.id
 LEFT JOIN payment_requests pr ON pr.session_id=s.id WHERE s.session_code=?`,[req.params.code]);
 if(!s.length)return res.status(404).json({error:'Session not found'});
 const clientToken=String(req.query.client_token||'');
 const [registered]=clientToken ? await pool.query('SELECT id FROM session_ordering_clients WHERE session_id=? AND client_token=? LIMIT 1',[s[0].id,clientToken]) : [[]];
 if(s[0].status==='CLOSED'&&!registered.length)return res.status(410).json({error:'This customer session is closed'});
 const [orders]=registered.length ? await pool.query(`SELECT o.id,o.order_number,o.status,o.created_at,oi.item_name,oi.quantity,oi.unit_price,oi.line_total
 FROM orders o JOIN order_items oi ON oi.order_id=o.id WHERE o.session_id=? ORDER BY o.id DESC,oi.id`,[s[0].id]) : [[]];
 let upiLink=null,upiQr=null;
 if(s[0].status!=='CLOSED'&&s[0].payment_status!=='PAID'&&s[0].requested_method==='UPI'&&s[0].payment_request_status!=='REJECTED'&&validUpiVpa(process.env.UPI_VPA)){
  upiLink=createUpiLink(s[0].payment_reference,s[0].grand_total,s[0].table_name);
  upiQr=await QRCode.toDataURL(upiLink,{width:260,margin:1});
 }
 res.json({session:s[0],orders,client_ordered:registered.length>0,upi_link:upiLink,upi_qr:upiQr,upi_configured:validUpiVpa(process.env.UPI_VPA)});
});

app.post('/api/customer/session/:code/request-payment',async(req,res)=>{
 const clientToken=String(req.body?.client_token||'');
 if(!/^[0-9a-f-]{36}$/i.test(clientToken))return res.status(400).json({error:'Customer device token required'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();
  transaction=true;
  const [sessions]=await conn.query('SELECT id,status FROM customer_sessions WHERE session_code=? LIMIT 1 FOR UPDATE',[req.params.code]);
  if(!sessions.length){await conn.rollback();transaction=false;return res.status(404).json({error:'Session not found'});}
  const session=sessions[0];
  const [clients]=await conn.query('SELECT id FROM session_ordering_clients WHERE session_id=? AND client_token=? LIMIT 1',[session.id,clientToken]);
  if(!clients.length){await conn.rollback();transaction=false;return res.status(403).json({error:'Only a customer who placed an order can request the bill'});}
  if(session.status!=='ACTIVE'&&session.status!=='PAYMENT_REQUESTED'){
   await conn.rollback();transaction=false;return res.status(400).json({error:'Session is not active'});
  }
  const bill=session.status==='ACTIVE'
   ? await prepareFinalBill(conn,session.id)
   : (await conn.query('SELECT * FROM bills WHERE session_id=? FOR UPDATE',[session.id]))[0][0];
  if(!bill){await conn.rollback();transaction=false;return res.status(404).json({error:'Bill not found for this session'});}
  if(bill.subtotal<=0){await conn.rollback();transaction=false;return res.status(400).json({error:'Place an order before requesting the final bill'});}
  let [[paymentRequest]]=await conn.query('SELECT id,reference,status FROM payment_requests WHERE session_id=? FOR UPDATE',[session.id]);
  if(!paymentRequest){
   const reference=crypto.randomUUID();
   const [result]=await conn.query(
    "INSERT INTO payment_requests(session_id,status,reference) VALUES(?,'AWAITING_METHOD',?)",
    [session.id,reference]
   );
   paymentRequest={id:result.insertId,reference,status:'AWAITING_METHOD'};
  }
  await conn.query("UPDATE customer_sessions SET status='PAYMENT_REQUESTED' WHERE id=? AND status='ACTIVE'",[session.id]);
  await conn.commit();
  transaction=false;
  res.json({ok:true,message:'Final bill requested',payment_request_id:paymentRequest.id,total:bill.grand_total});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Final bill request rollback failed:',rollbackError)}}
  console.error('Customer bill request failed:',error);
  res.status(500).json({error:'Could not request final bill'});
 }finally{conn.release();}
});

app.post('/api/customer/session/:code/payment-request',async(req,res)=>{
 const clientToken=String(req.body?.client_token||'');
 const method=String(req.body?.method||'').toUpperCase();
 if(!/^[0-9a-f-]{36}$/i.test(clientToken))return res.status(400).json({error:'Customer device token required'});
 if(!['CASH','UPI'].includes(method))return res.status(400).json({error:'Choose cash or UPI payment'});
 if(method==='UPI'&&!validUpiVpa(process.env.UPI_VPA))return res.status(503).json({error:'UPI is not configured. Please choose cash or contact the cafe manager.'});
 const conn=await pool.getConnection();
 let transaction=false;
 let oldProofFiles=[];
 try{
  await conn.beginTransaction();
  transaction=true;
  const [sessions]=await conn.query('SELECT id,status FROM customer_sessions WHERE session_code=? LIMIT 1 FOR UPDATE',[req.params.code]);
  if(!sessions.length){await conn.rollback();transaction=false;return res.status(404).json({error:'Session not found'});}
  const session=sessions[0];
  if(session.status!=='PAYMENT_REQUESTED'){await conn.rollback();transaction=false;return res.status(409).json({error:'Request the final bill before choosing payment'});}
  const [clients]=await conn.query('SELECT id FROM session_ordering_clients WHERE session_id=? AND client_token=? LIMIT 1',[session.id,clientToken]);
  if(!clients.length){await conn.rollback();transaction=false;return res.status(403).json({error:'Only a customer who placed an order can choose payment'});}
  const [[request]]=await conn.query('SELECT * FROM payment_requests WHERE session_id=? FOR UPDATE',[session.id]);
  if(!request){await conn.rollback();transaction=false;return res.status(409).json({error:'Final bill request is missing. Request the bill again.'});}
  if(request.status==='VERIFIED'){await conn.rollback();transaction=false;return res.status(409).json({error:'Payment has already been verified.'});}
  const alreadyRequested=['REQUESTED','PROOF_UPLOADED'].includes(request.status);
  if(alreadyRequested&&request.method!==method){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'A payment method is already selected. Ask the cafe to reject it before choosing another.'});
  }
  const [[bill]]=await conn.query('SELECT grand_total FROM bills WHERE session_id=? FOR UPDATE',[session.id]);
  if(!bill||Number(bill.grand_total)<=0){await conn.rollback();transaction=false;return res.status(400).json({error:'The final bill has no payable amount.'});}
  let reference=request.reference;
  if(request.status==='REJECTED'){
   reference=crypto.randomUUID();
   const [proofs]=await conn.query('SELECT stored_name FROM payment_proofs WHERE payment_request_id=? FOR UPDATE',[request.id]);
   oldProofFiles=proofs.map(proof=>proof.stored_name);
   await conn.query('DELETE FROM payment_proofs WHERE payment_request_id=?',[request.id]);
  }
  if(!alreadyRequested){
   await conn.query(
    "UPDATE payment_requests SET method=?,status='REQUESTED',reference=?,requested_at=NOW(),rejection_reason=NULL WHERE id=?",
    [method,reference,request.id]
   );
   await conn.query('UPDATE bills SET payment_method=? WHERE session_id=?',[method,session.id]);
  }
  const [[table]]=await conn.query('SELECT t.table_name FROM customer_sessions s JOIN cafe_tables t ON t.id=s.table_id WHERE s.id=?',[session.id]);
  let upiLink=null,upiQr=null;
  if(method==='UPI'){
   upiLink=createUpiLink(reference,bill.grand_total,table.table_name);
   upiQr=await QRCode.toDataURL(upiLink,{width:260,margin:1});
  }
  await conn.commit();
  transaction=false;
  for(const storedName of oldProofFiles){
   try{await fs.promises.unlink(path.join(paymentProofDirectory,storedName))}catch(error){if(error.code!=='ENOENT')console.error('Rejected payment proof cleanup failed:',error)}
  }
  res.json({ok:true,method,reference,amount:Number(bill.grand_total),upi_link:upiLink,upi_qr:upiQr});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Payment request rollback failed:',rollbackError)}}
  console.error('Customer payment request failed:',error);
  res.status(500).json({error:'Could not create the payment request'});
 }finally{conn.release();}
});

app.post('/api/bills/:id/payment-proof',paymentProofLimiter,parsePaymentProof,async(req,res)=>{
 const paymentRequestId=Number(req.params.id);
 const sessionCode=String(req.body?.session_code||'');
 if(!req.file)return res.status(400).json({error:'Choose a payment proof image'});
 if(!Number.isSafeInteger(paymentRequestId)||paymentRequestId<1||!/^[0-9a-f-]{36}$/i.test(sessionCode)){
  try{await fs.promises.unlink(req.file.path)}catch(error){if(error.code!=='ENOENT')console.error('Invalid payment proof cleanup failed:',error)}
  return res.status(400).json({error:'A valid payment request and customer session are required'});
 }
 let conn;
 let transaction=false;
 let fileSaved=false;
 try{
  conn=await pool.getConnection();
  await conn.beginTransaction();
  transaction=true;
  const [requests]=await conn.query(
   `SELECT p.id,p.method,p.status
    FROM payment_requests p JOIN customer_sessions s ON s.id=p.session_id
    WHERE p.id=? AND s.session_code=? AND s.status='PAYMENT_REQUESTED' FOR UPDATE`,
   [paymentRequestId,sessionCode]
  );
  const request=requests[0];
  if(!request){await conn.rollback();transaction=false;return res.status(404).json({error:'Payment request not found for this customer session'});}
  if(request.method!=='UPI'||!['REQUESTED','PROOF_UPLOADED'].includes(request.status)){
   await conn.rollback();transaction=false;return res.status(409).json({error:'A UPI payment request is required before uploading proof'});
  }
  const originalName=String(req.file.originalname||'payment-proof').replace(/[\\/]/g,'_').slice(0,255);
  await conn.query(
   'INSERT INTO payment_proofs(payment_request_id,stored_name,original_name,mime_type,file_size) VALUES(?,?,?,?,?)',
   [paymentRequestId,req.file.filename,originalName,req.file.mimetype,req.file.size]
  );
  await conn.query("UPDATE payment_requests SET status='PROOF_UPLOADED' WHERE id=?",[paymentRequestId]);
  await conn.commit();
  transaction=false;
  fileSaved=true;
  res.json({ok:true,message:'Proof uploaded. The cafe must verify the payment in its bank or UPI app.'});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Payment proof rollback failed:',rollbackError)}}
  console.error('Payment proof upload failed:',error);
  res.status(500).json({error:'Could not save payment proof'});
 }finally{
  if(!fileSaved){try{await fs.promises.unlink(req.file.path)}catch(cleanupError){if(cleanupError.code!=='ENOENT')console.error('Rejected payment proof cleanup failed:',cleanupError)}}
  if(conn)conn.release();
 }
});

app.get('/api/admin/sessions',...staff,async(_,res)=>{
 try{
  const [sessions]=await pool.query(
   `SELECT s.id session_id,s.table_id,t.table_name,s.status session_status,s.started_at,
    b.subtotal,b.tax_amount,b.discount,b.grand_total,b.payment_status,b.payment_method,b.paid_amount,
    pr.id payment_request_id,pr.method requested_method,pr.status payment_request_status,pr.reference,pr.requested_at,
    (SELECT pp.id FROM payment_proofs pp WHERE pp.payment_request_id=pr.id ORDER BY pp.uploaded_at DESC,pp.id DESC LIMIT 1) proof_id,
    (SELECT COUNT(*) FROM orders o WHERE o.session_id=s.id) order_count
    FROM customer_sessions s JOIN cafe_tables t ON t.id=s.table_id
    JOIN bills b ON b.session_id=s.id
    LEFT JOIN payment_requests pr ON pr.session_id=s.id
    WHERE s.status<>'CLOSED' ORDER BY (s.status='PAYMENT_REQUESTED') DESC,s.started_at`
  );
  res.json(sessions);
 }catch(error){console.error('Live table sessions lookup failed:',error);res.status(500).json({error:'Could not load live table sessions'});}
});

app.get('/api/admin/sessions/:id',...staff,async(req,res)=>{
 const sessionId=Number(req.params.id);
 if(!Number.isSafeInteger(sessionId)||sessionId<1)return res.status(400).json({error:'Invalid session ID'});
 try{
  const [[session]]=await pool.query(
   `SELECT s.id session_id,s.table_id,t.table_name,s.status session_status,s.started_at,s.ended_at,
    b.id bill_id,b.subtotal,b.tax_amount,b.discount,b.grand_total,b.payment_status,b.payment_method,b.paid_amount,b.paid_at,
    pr.id payment_request_id,pr.method requested_method,pr.status payment_request_status,pr.reference,pr.requested_at,
    (SELECT pp.id FROM payment_proofs pp WHERE pp.payment_request_id=pr.id ORDER BY pp.uploaded_at DESC,pp.id DESC LIMIT 1) proof_id
    FROM customer_sessions s JOIN cafe_tables t ON t.id=s.table_id JOIN bills b ON b.session_id=s.id
    LEFT JOIN payment_requests pr ON pr.session_id=s.id
    WHERE s.id=?`,
   [sessionId]
  );
  if(!session)return res.status(404).json({error:'Table session not found'});
  const [rows]=await pool.query(
   `SELECT o.id,o.order_number,o.status,o.notes,o.created_at,oi.item_name,oi.quantity,oi.unit_price,oi.line_total
    FROM orders o JOIN order_items oi ON oi.order_id=o.id WHERE o.session_id=? ORDER BY o.id,oi.id`,
   [sessionId]
  );
  const orders=new Map();
  for(const row of rows){
   if(!orders.has(row.id))orders.set(row.id,{id:row.id,order_number:row.order_number,status:row.status,notes:row.notes,created_at:row.created_at,items:[],total:0});
   const order=orders.get(row.id);
   order.items.push({item_name:row.item_name,quantity:row.quantity,unit_price:row.unit_price,line_total:row.line_total});
   order.total+=Number(row.line_total);
  }
  res.json({...session,orders:[...orders.values()]});
 }catch(error){console.error('Table session details lookup failed:',error);res.status(500).json({error:'Could not load table session details'});}
});

app.get('/api/admin/tables/:id/history',...staff,async(req,res)=>{
 const tableId=Number(req.params.id);
 if(!Number.isSafeInteger(tableId)||tableId<1)return res.status(400).json({error:'Invalid table ID'});
 try{
  const [rows]=await pool.query(
   `SELECT s.id session_id,s.status session_status,s.started_at,s.ended_at,
    b.subtotal,b.tax_amount,b.discount,b.grand_total,b.payment_status,b.payment_method,b.paid_amount,b.paid_at,
    o.id order_id,o.order_number,o.status order_status,o.created_at order_created_at,
    oi.item_name,oi.quantity,oi.line_total
    FROM customer_sessions s JOIN bills b ON b.session_id=s.id
    LEFT JOIN orders o ON o.session_id=s.id
    LEFT JOIN order_items oi ON oi.order_id=o.id
    WHERE s.table_id=? ORDER BY s.started_at DESC,o.id DESC,oi.id`,
   [tableId]
  );
  const sessions=new Map();
  for(const row of rows){
   let session=sessions.get(row.session_id);
   if(!session){
    session={session_id:row.session_id,session_status:row.session_status,started_at:row.started_at,ended_at:row.ended_at,
     subtotal:row.subtotal,tax_amount:row.tax_amount,discount:row.discount,grand_total:row.grand_total,
     payment_status:row.payment_status,payment_method:row.payment_method,paid_amount:row.paid_amount,paid_at:row.paid_at,orders:[]};
    sessions.set(row.session_id,session);
   }
   if(row.order_id){
    let order=session.orders.find(item=>item.id===row.order_id);
    if(!order){order={id:row.order_id,order_number:row.order_number,status:row.order_status,created_at:row.order_created_at,items:[],total:0};session.orders.push(order);}
    if(row.item_name){order.items.push({item_name:row.item_name,quantity:row.quantity,line_total:row.line_total});order.total+=Number(row.line_total);}
   }
  }
  res.json([...sessions.values()]);
 }catch(error){console.error('Table history lookup failed:',error);res.status(500).json({error:'Could not load table history'});}
});

app.get('/api/admin/payment-proofs/:id',...staff,async(req,res)=>{
 const proofId=Number(req.params.id);
 if(!Number.isSafeInteger(proofId)||proofId<1)return res.status(400).json({error:'Invalid payment proof ID'});
 try{
  const [[proof]]=await pool.query('SELECT stored_name,mime_type FROM payment_proofs WHERE id=?',[proofId]);
  if(!proof)return res.status(404).json({error:'Payment proof not found'});
  res.set('Cache-Control','private, no-store');
  res.set('X-Content-Type-Options','nosniff');
  res.type(proof.mime_type).sendFile(path.join(paymentProofDirectory,proof.stored_name),error=>{
   if(error){console.error('Payment proof download failed:',error);if(!res.headersSent)res.status(500).json({error:'Could not load payment proof'});}
  });
 }catch(error){console.error('Payment proof lookup failed:',error);res.status(500).json({error:'Could not load payment proof'});}
});

app.post('/api/admin/payments/:id/verify',...staff,async(req,res)=>{
 const paymentRequestId=Number(req.params.id);
 if(!Number.isSafeInteger(paymentRequestId)||paymentRequestId<1)return res.status(400).json({error:'Invalid payment request ID'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();
  transaction=true;
  const [requests]=await conn.query(
   `SELECT p.id,p.session_id,p.method,p.status,p.reference,s.status session_status,b.grand_total,b.payment_status
    FROM payment_requests p JOIN customer_sessions s ON s.id=p.session_id
    JOIN bills b ON b.session_id=s.id WHERE p.id=? FOR UPDATE`,
   [paymentRequestId]
  );
  const request=requests[0];
  if(!request){await conn.rollback();transaction=false;return res.status(404).json({error:'Payment request not found'});}
  if(request.status==='VERIFIED'||request.payment_status==='PAID'){
   await conn.rollback();transaction=false;return res.status(409).json({error:'This payment has already been verified'});
  }
  if(!['CASH','UPI'].includes(request.method)){
   await conn.rollback();transaction=false;return res.status(409).json({error:'Choose a payment method before verification'});
  }
  if(!['REQUESTED','PROOF_UPLOADED'].includes(request.status)||request.session_status!=='PAYMENT_REQUESTED'){
   await conn.rollback();transaction=false;return res.status(409).json({error:'This session has no payable request'});
  }
  const amount=money(request.grand_total);
  if(amount<=0){await conn.rollback();transaction=false;return res.status(400).json({error:'Cannot verify a zero-value bill'});}
  await conn.query(
   'INSERT INTO payments(payment_request_id,session_id,method,amount,reference,verified_by,verified_at) VALUES(?,?,?,?,?,?,NOW())',
   [request.id,request.session_id,request.method,amount,request.reference,req.user.id]
  );
  await conn.query(
   "UPDATE payment_requests SET status='VERIFIED',verified_by=?,verified_at=NOW(),rejection_reason=NULL WHERE id=?",
   [req.user.id,request.id]
  );
  await conn.query(
   "UPDATE bills SET payment_status='PAID',payment_method=?,paid_amount=?,paid_at=NOW() WHERE session_id=?",
   [request.method,amount,request.session_id]
  );
  await conn.commit();
  transaction=false;
  res.json({ok:true,verified_amount:amount});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Payment verification rollback failed:',rollbackError)}}
  console.error('Payment verification failed:',error);
  res.status(500).json({error:'Could not verify this payment'});
 }finally{conn.release();}
});

app.post('/api/admin/payments/:id/reject',...staff,async(req,res)=>{
 const paymentRequestId=Number(req.params.id);
 if(!Number.isSafeInteger(paymentRequestId)||paymentRequestId<1)return res.status(400).json({error:'Invalid payment request ID'});
 const reason=String(req.body?.reason||'').trim().slice(0,255)||null;
 try{
  const [result]=await pool.query(
   "UPDATE payment_requests SET status='REJECTED',rejection_reason=? WHERE id=? AND status IN ('REQUESTED','PROOF_UPLOADED')",
   [reason,paymentRequestId]
  );
  if(!Number(result.affectedRows))return res.status(404).json({error:'Pending payment request not found'});
  res.json({ok:true});
 }catch(error){console.error('Payment rejection failed:',error);res.status(500).json({error:'Could not reject this payment'});}
});

app.post('/api/admin/sessions/:id/close',...staff,async(req,res)=>{
 const sessionId=Number(req.params.id);
 if(!Number.isSafeInteger(sessionId)||sessionId<1)return res.status(400).json({error:'Invalid session ID'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();
  transaction=true;
  const [sessions]=await conn.query(
   `SELECT s.status session_status,b.payment_status,p.status payment_request_status
    FROM customer_sessions s JOIN bills b ON b.session_id=s.id
    LEFT JOIN payment_requests p ON p.session_id=s.id WHERE s.id=? FOR UPDATE`,
   [sessionId]
  );
  const session=sessions[0];
  if(!session){await conn.rollback();transaction=false;return res.status(404).json({error:'Table session not found'});}
  if(session.session_status==='CLOSED'){await conn.rollback();transaction=false;return res.status(409).json({error:'Table session is already closed'});}
  if(session.session_status!=='PAYMENT_REQUESTED'||session.payment_status!=='PAID'||session.payment_request_status!=='VERIFIED'){
   await conn.rollback();transaction=false;return res.status(409).json({error:'Verify the payment before closing this table session'});
  }
  await conn.query(
   "UPDATE customer_sessions SET status='CLOSED',ended_at=NOW(),closed_by=? WHERE id=? AND status='PAYMENT_REQUESTED'",
   [req.user.id,sessionId]
  );
  await conn.commit();
  transaction=false;
  res.json({ok:true});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Session close rollback failed:',rollbackError)}}
  console.error('Table session close failed:',error);
  res.status(500).json({error:'Could not close this table session'});
 }finally{conn.release();}
});

// Public homepage menu. Customers only see items that are currently available.
app.get('/api/public/menu',async(_,res)=>{
 try{
  const [items]=await pool.query(`SELECT m.id,m.name,m.description,m.price,m.image_url,c.name category
   FROM menu_items m LEFT JOIN menu_categories c ON c.id=m.category_id
   WHERE m.available=1 ORDER BY c.name,m.name`);
  res.json(items);
 }catch(error){
  console.error('Public homepage menu failed:',error);
  res.status(500).json({error:'Could not load the menu'});
 }
});

// Menu management
app.get('/api/menu/categories',...staff,async(_,res)=>{
 const [rows]=await pool.query(`SELECT c.id,c.name,c.active,COUNT(m.id) item_count FROM menu_categories c
  LEFT JOIN menu_items m ON m.category_id=c.id GROUP BY c.id ORDER BY c.name`);
 res.json(rows);
});
app.post('/api/menu/categories',...staff,async(req,res)=>{
 const name=String(req.body.name||'').trim();
 if(!name||name.length>100)return res.status(400).json({error:'Category name is required and must be under 100 characters'});
 try{const [result]=await pool.query('INSERT INTO menu_categories(name) VALUES(?)',[name]);res.status(201).json({id:result.insertId,name})}
 catch(e){if(e.code==='ER_DUP_ENTRY')return res.status(409).json({error:'That category already exists'});throw e;}
});
app.patch('/api/menu/categories/:id',...staff,async(req,res)=>{
 const id=Number(req.params.id),name=String(req.body.name||'').trim();
 if(!Number.isInteger(id)||id<1)return res.status(400).json({error:'Invalid category ID'});
 if(!name||name.length>100)return res.status(400).json({error:'Category name is required and must be under 100 characters'});
 const [existing]=await pool.query('SELECT id FROM menu_categories WHERE id=?',[id]);if(!existing.length)return res.status(404).json({error:'Category not found'});
 try{await pool.query('UPDATE menu_categories SET name=? WHERE id=?',[name,id]);res.json({ok:true,id,name})}
 catch(e){if(e.code==='ER_DUP_ENTRY')return res.status(409).json({error:'That category already exists'});throw e;}
});
app.get('/api/menu',...staff,async(_,res)=>{const [r]=await pool.query('SELECT m.*,c.name category FROM menu_items m LEFT JOIN menu_categories c ON c.id=m.category_id ORDER BY m.id DESC');res.json(r);});
app.post('/api/menu',...staff,parseMenuImage,async(req,res)=>{
 const name=String(req.body.name||'').trim(),description=String(req.body.description||''),price=Number(req.body.price);
 const categoryId=req.body.category_id?Number(req.body.category_id):null;
 if(!name||name.length>150||!Number.isFinite(price)||price<0||description.length>500)return res.status(400).json({error:'Enter a valid item name, description and price'});
 if(categoryId!==null){if(!Number.isInteger(categoryId))return res.status(400).json({error:'Select a valid category'});const [categories]=await pool.query('SELECT id FROM menu_categories WHERE id=?',[categoryId]);if(!categories.length)return res.status(400).json({error:'Selected category does not exist'});}
 const imageUrl=req.file?`/uploads/${req.file.filename}`:String(req.body.image_url||'').trim()||null;
 if(imageUrl&&imageUrl.length>500)return res.status(400).json({error:'Image URL is too long'});
 const [result]=await pool.query('INSERT INTO menu_items(name,description,price,category_id,image_url) VALUES(?,?,?,?,?)',[name,description,price,categoryId,imageUrl]);
 res.status(201).json({id:result.insertId});
});
app.patch('/api/menu/:id',...staff,parseMenuImage,async(req,res)=>{
 const id=Number(req.params.id),{name,description,price,available}=req.body;
 if(!Number.isInteger(id)||id<1)return res.status(400).json({error:'Invalid menu item ID'});
 const [existing]=await pool.query('SELECT id FROM menu_items WHERE id=?',[id]);if(!existing.length)return res.status(404).json({error:'Menu item not found'});
 const updates=[],values=[];
 if(name!==undefined){const value=String(name).trim();if(!value||value.length>150)return res.status(400).json({error:'Item name is required and must be under 150 characters'});updates.push('name=?');values.push(value);}
 if(description!==undefined){if(typeof description!=='string'||description.length>500)return res.status(400).json({error:'Description must be under 500 characters'});updates.push('description=?');values.push(description);}
 if(price!==undefined){const value=Number(price);if(!Number.isFinite(value)||value<0)return res.status(400).json({error:'Enter a valid item price'});updates.push('price=?');values.push(value);}
 if(Object.prototype.hasOwnProperty.call(req.body,'category_id')){
  const categoryId=req.body.category_id===''||req.body.category_id===null?null:Number(req.body.category_id);
  if(categoryId!==null){if(!Number.isInteger(categoryId))return res.status(400).json({error:'Select a valid category'});const [categories]=await pool.query('SELECT id FROM menu_categories WHERE id=?',[categoryId]);if(!categories.length)return res.status(400).json({error:'Selected category does not exist'});}
  updates.push('category_id=?');values.push(categoryId);
 }
 if(req.file){updates.push('image_url=?');values.push(`/uploads/${req.file.filename}`)}
 else if(Object.prototype.hasOwnProperty.call(req.body,'image_url')){const value=String(req.body.image_url||'').trim();if(value.length>500)return res.status(400).json({error:'Image URL is too long'});updates.push('image_url=?');values.push(value||null);}
 if(available!==undefined){const value=available===true||available==='true'||available===1||available==='1'?1:available===false||available==='false'||available===0||available==='0'?0:null;if(value===null)return res.status(400).json({error:'Availability must be true or false'});updates.push('available=?');values.push(value);}
 if(!updates.length)return res.status(400).json({error:'No menu item changes were provided'});
 values.push(id);await pool.query(`UPDATE menu_items SET ${updates.join(',')} WHERE id=?`,values);
 res.json({ok:true});
});
app.delete('/api/menu/:id',...staff,async(req,res)=>{
 const id=Number(req.params.id);if(!Number.isInteger(id)||id<1)return res.status(400).json({error:'Invalid menu item ID'});
 const [result]=await pool.query('DELETE FROM menu_items WHERE id=?',[id]);if(!result.affectedRows)return res.status(404).json({error:'Menu item not found'});res.json({ok:true});
});


// Google review link configuration. Admin and Manager can update the cafe's review URL.
app.get('/api/settings/google-review',async(_,res)=>{
 try {
  const [r]=await pool.query("SELECT setting_value FROM cafe_settings WHERE setting_key='google_review_url'");
  res.json({url:r[0]?.setting_value||''});
 } catch { res.json({url:''}); }
});
app.put('/api/settings/google-review',...staff,async(req,res)=>{
 const url=String(req.body.url||'').trim();
 if(url && !/^https:\/\/(g\.page\/|search\.google\.com\/local\/writereview|maps\.app\.goo\.gl\/|www\.google\.com\/maps)/i.test(url))
  return res.status(400).json({error:'Enter a valid Google review link (Google Maps / g.page / Google review URL).'});
 await pool.query("INSERT INTO cafe_settings(setting_key,setting_value) VALUES('google_review_url',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",[url]);
 res.json({ok:true,url});
});
const preferenceDefaults={
 profile:{name:'The Elevene 11 Cafe',address:'',phone:'',email:''},
 payment:{upiLink:'',methods:['UPI','CARD','CASH']},
 notifications:{orderAlerts:true,emailAlerts:true,reviewPrompt:true},
 system:{currency:'INR',gstRate:5,language:'English'},
 businessHours:{open:'09:00',close:'23:00',days:[1,2,3,4,5,6,0]}
};
app.get('/api/settings/preferences',...staff,async(_,res)=>{
 const keys=Object.keys(preferenceDefaults),[rows]=await pool.query('SELECT setting_key,setting_value FROM cafe_settings WHERE setting_key LIKE "preferences_%"');
 const settings=Object.fromEntries(keys.map(key=>[key,{...preferenceDefaults[key]}]));
 for(const row of rows){
  const section=row.setting_key.replace(/^preferences_/,'');
  if(!keys.includes(section))continue;
  let value;
  try{value=JSON.parse(row.setting_value)}catch{return res.status(500).json({error:`Saved ${section} settings are invalid`});}
  if(!value||typeof value!=='object'||Array.isArray(value))return res.status(500).json({error:`Saved ${section} settings are invalid`});
  settings[section]={...settings[section],...value};
 }
 res.json(settings);
});
app.put('/api/settings/preferences/:section',...staff,async(req,res)=>{
 const {section}=req.params,value=req.body;
 if(!Object.prototype.hasOwnProperty.call(preferenceDefaults,section))return res.status(404).json({error:'Unknown settings section'});
 if(!value||typeof value!=='object'||Array.isArray(value))return res.status(400).json({error:'Settings must be an object'});
 if(section==='profile'){
  if(!String(value.name||'').trim()||String(value.name).length>120)return res.status(400).json({error:'Cafe name is required and must be under 120 characters'});
  for(const key of ['address','phone','email'])if(value[key]!==undefined&&typeof value[key]!=='string')return res.status(400).json({error:`${key} must be text`});
  if(value.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email))return res.status(400).json({error:'Enter a valid cafe email'});
 }else if(section==='payment'){
  const methods=['UPI','CARD','CASH','OTHER'];
  if(typeof value.upiLink!=='string'||value.upiLink.length>500||!Array.isArray(value.methods)||value.methods.some(method=>!methods.includes(method)))return res.status(400).json({error:'Enter a valid payment link and payment methods'});
 }else if(section==='notifications'){
  if(['orderAlerts','emailAlerts','reviewPrompt'].some(key=>typeof value[key]!=='boolean'))return res.status(400).json({error:'Notification options must be true or false'});
 }else if(section==='system'){
  if(!['INR','USD','GBP'].includes(value.currency)||!['English','Hindi'].includes(value.language)||!Number.isFinite(Number(value.gstRate))||Number(value.gstRate)<0||Number(value.gstRate)>100)return res.status(400).json({error:'Check currency, language and GST rate'});
 }else if(section==='businessHours'){
  const validTime=value=>typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  if(!validTime(value.open)||!validTime(value.close)||!Array.isArray(value.days)||value.days.some(day=>!Number.isInteger(day)||day<0||day>6))return res.status(400).json({error:'Enter valid opening hours and days'});
 }
 await pool.query('INSERT INTO cafe_settings(setting_key,setting_value) VALUES(?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)',[`preferences_${section}`,JSON.stringify(value)]);
 res.json({ok:true,section,value});
});
app.get('/api/settings/google-review/qr',...staff,async(_,res)=>{
 const [r]=await pool.query("SELECT setting_value FROM cafe_settings WHERE setting_key='google_review_url'");
 const url=r[0]?.setting_value||'';
 if(!url)return res.status(404).json({error:'Save your Google review link first'});
 res.json({url,qr:await QRCode.toDataURL(url,{width:420,margin:2})});
});

// Orders, kitchen workflow and session checkout
app.get('/api/orders',...staff,async(_,res)=>{
 const [r]=await pool.query(`SELECT o.*,t.table_name,s.session_code,oi.item_name,oi.quantity,oi.unit_price,oi.line_total
 FROM orders o JOIN customer_sessions s ON s.id=o.session_id JOIN cafe_tables t ON t.id=s.table_id
 JOIN order_items oi ON oi.order_id=o.id WHERE s.status<>'CLOSED' ORDER BY o.created_at DESC,oi.id`);
 res.json(r);
});
app.patch('/api/orders/:id/status',...staff,async(req,res)=>{
 const allowed=['ACCEPTED','PREPARING','READY','SERVED','CANCELLED'];
 if(!allowed.includes(req.body.status))return res.status(400).json({error:'Invalid order status'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();
  transaction=true;
  const [orders]=await conn.query(
   `SELECT o.id,o.session_id,o.status order_status,s.status session_status
    FROM orders o JOIN customer_sessions s ON s.id=o.session_id WHERE o.id=? FOR UPDATE`,
   [req.params.id]
  );
  const order=orders[0];
  if(!order){await conn.rollback();transaction=false;return res.status(404).json({error:'Order not found'});}
  if(order.session_status!=='ACTIVE'&&(order.order_status==='CANCELLED'||req.body.status==='CANCELLED')){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'Orders cannot be cancelled or reinstated after the final bill is requested'});
  }
  await conn.query('UPDATE orders SET status=? WHERE id=?',[req.body.status,order.id]);
  if((order.order_status==='CANCELLED')!==(req.body.status==='CANCELLED')){
   const [[totals]]=await conn.query(
    "SELECT COALESCE(SUM(oi.line_total),0) subtotal FROM orders o JOIN order_items oi ON oi.order_id=o.id WHERE o.session_id=? AND o.status<>'CANCELLED'",
    [order.session_id]
   );
   await conn.query(
    'UPDATE bills SET subtotal=?,grand_total=GREATEST(0,?+tax_amount-discount) WHERE session_id=?',
    [totals.subtotal,totals.subtotal,order.session_id]
   );
  }
  await conn.commit();
  transaction=false;
  res.json({ok:true});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Order status rollback failed:',rollbackError)}}
  console.error('Order status update failed:',error);
  res.status(500).json({error:'Could not update order status'});
 }finally{conn.release();}
});
app.post('/api/sessions/:id/request-payment',...staff,async(req,res)=>{
 const sessionId=Number(req.params.id);
 if(!Number.isSafeInteger(sessionId)||sessionId<1)return res.status(400).json({error:'Invalid session ID'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();
  transaction=true;
  const [sessions]=await conn.query('SELECT id,status FROM customer_sessions WHERE id=? FOR UPDATE',[sessionId]);
  const session=sessions[0];
  if(!session){await conn.rollback();transaction=false;return res.status(404).json({error:'Table session not found'});}
  if(!['ACTIVE','PAYMENT_REQUESTED'].includes(session.status)){
   await conn.rollback();transaction=false;return res.status(409).json({error:'This table session is not open'});
  }
  const bill=session.status==='ACTIVE'
   ? await prepareFinalBill(conn,sessionId)
   : (await conn.query('SELECT * FROM bills WHERE session_id=? FOR UPDATE',[sessionId]))[0][0];
  if(!bill||bill.subtotal<=0){await conn.rollback();transaction=false;return res.status(400).json({error:'Place an order before requesting the final bill'});}
  const [[request]]=await conn.query('SELECT id FROM payment_requests WHERE session_id=? FOR UPDATE',[sessionId]);
  if(!request)await conn.query(
   "INSERT INTO payment_requests(session_id,status,reference) VALUES(?,'AWAITING_METHOD',?)",
   [sessionId,crypto.randomUUID()]
  );
  await conn.query("UPDATE customer_sessions SET status='PAYMENT_REQUESTED' WHERE id=? AND status='ACTIVE'",[sessionId]);
  await conn.commit();
  transaction=false;
  res.json({ok:true,total:bill.grand_total});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Staff bill request rollback failed:',rollbackError)}}
  console.error('Staff bill request failed:',error);
  res.status(500).json({error:'Could not request the final bill'});
 }finally{conn.release();}
});
app.post('/api/sessions/:id/pay-and-close',...staff,async(req,res)=>{
 const paymentMethod=String(req.body?.payment_method||'').toUpperCase();
 const paidAmount=Number(req.body?.paid_amount);
 if(!['CASH','UPI'].includes(paymentMethod)||!Number.isFinite(paidAmount)||paidAmount<0)return res.status(400).json({error:'Enter the verified payment method and amount'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();
  transaction=true;
  const [sessions]=await conn.query(
   `SELECT s.status session_status,b.grand_total,b.payment_status,b.payment_method,p.status payment_request_status
    FROM customer_sessions s JOIN bills b ON b.session_id=s.id
    LEFT JOIN payment_requests p ON p.session_id=s.id WHERE s.id=? FOR UPDATE`,
   [req.params.id]
  );
  const session=sessions[0];
  if(!session){await conn.rollback();transaction=false;return res.status(404).json({error:'Table session not found'});}
  if(session.session_status==='CLOSED'){await conn.rollback();transaction=false;return res.status(409).json({error:'Session already closed'});}
  if(session.payment_request_status!=='VERIFIED'||session.payment_status!=='PAID'){
   await conn.rollback();transaction=false;return res.status(409).json({error:'Verify payment from Live Billing before closing this table'});
  }
  if(paymentMethod!==session.payment_method||paidAmount<Number(session.grand_total)){
   await conn.rollback();transaction=false;return res.status(400).json({error:'Payment method and amount must match the verified bill'});
  }
  await conn.query("UPDATE customer_sessions SET status='CLOSED',ended_at=NOW(),closed_by=? WHERE id=? AND status='PAYMENT_REQUESTED'",[req.user.id,req.params.id]);
  await conn.commit();
  transaction=false;
  res.json({ok:true,final_total:Number(session.grand_total)});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Legacy session close rollback failed:',rollbackError)}}
  console.error('Legacy session close failed:',error);
  res.status(500).json({error:'Could not close the table session'});
 }finally{conn.release();}
});
app.get('/api/reports/summary',...staff,async(_,res)=>{
 const [[sales]]=await pool.query("SELECT COALESCE(SUM(grand_total),0) revenue,COUNT(*) paid_bills FROM bills WHERE payment_status='PAID' AND DATE(paid_at)=CURDATE()");
 const [[orders]]=await pool.query("SELECT COUNT(*) total_orders FROM orders WHERE DATE(created_at)=CURDATE()");
 const [[tables]]=await pool.query("SELECT COUNT(DISTINCT table_id) active_tables FROM customer_sessions WHERE status<>'CLOSED'");
 const [[tableCount]]=await pool.query("SELECT COUNT(*) total_tables FROM cafe_tables WHERE active=1");
 const [[pending]]=await pool.query("SELECT COUNT(*) pending_orders FROM orders WHERE status IN ('NEW','ACCEPTED','PREPARING')");
 const [weeklySales]=await pool.query(`SELECT DATE(paid_at) day,COALESCE(SUM(grand_total),0) revenue
  FROM bills WHERE payment_status='PAID' AND paid_at>=CURDATE()-INTERVAL 6 DAY
  AND paid_at<CURDATE()+INTERVAL 1 DAY GROUP BY DATE(paid_at) ORDER BY day`);
 const [topItems]=await pool.query(`SELECT oi.item_name name,SUM(oi.quantity) quantity
  FROM order_items oi JOIN orders o ON o.id=oi.order_id
  WHERE o.status<>'CANCELLED' GROUP BY oi.item_name ORDER BY quantity DESC LIMIT 4`);
 const [payments]=await pool.query(`SELECT payment_method method,COALESCE(SUM(grand_total),0) amount
  FROM bills WHERE payment_status='PAID' AND DATE(paid_at)=CURDATE()
  GROUP BY payment_method`);
 res.json({revenue:sales.revenue,paid_bills:sales.paid_bills,total_orders:orders.total_orders,
  active_tables:tables.active_tables,total_tables:tableCount.total_tables,pending_orders:pending.pending_orders,
  weekly_sales:weeklySales,top_items:topItems,payments});
});

app.get('/api/reports/day',...staff,async(req,res)=>{
 const date=String(req.query.date||'');
 const parsedDate=new Date(`${date}T00:00:00.000Z`);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(parsedDate.getTime())||parsedDate.toISOString().slice(0,10)!==date){
  return res.status(400).json({error:'Enter a valid date in YYYY-MM-DD format'});
 }
 try{
  const [rows]=await pool.query(`SELECT o.id,o.session_id,o.order_number,o.status,o.created_at,t.table_name,s.status session_status,
   b.payment_status,b.payment_method,b.subtotal,b.tax_amount,b.discount,b.grand_total,b.paid_amount,
   oi.item_name,oi.quantity,oi.line_total
   FROM orders o JOIN customer_sessions s ON s.id=o.session_id
   JOIN cafe_tables t ON t.id=s.table_id LEFT JOIN bills b ON b.session_id=s.id
   JOIN order_items oi ON oi.order_id=o.id
   WHERE o.created_at>=? AND o.created_at<DATE_ADD(?,INTERVAL 1 DAY)
   ORDER BY o.created_at DESC,o.id DESC,oi.id`,[date,date]);
  const orderMap=new Map();
  for(const row of rows){
   let order=orderMap.get(row.id);
   if(!order){
    order={id:row.id,session_id:row.session_id,order_number:row.order_number,status:row.status,created_at:row.created_at,table_name:row.table_name,
     session_status:row.session_status,payment_status:row.payment_status||'UNPAID',payment_method:row.payment_method,
     subtotal:Number(row.subtotal||0),tax_amount:Number(row.tax_amount||0),discount:Number(row.discount||0),
     grand_total:Number(row.grand_total||0),paid_amount:Number(row.paid_amount||0),item_count:0,order_total:0,items:[]};
    orderMap.set(row.id,order);
   }
   const quantity=Number(row.quantity),lineTotal=Number(row.line_total);
   order.item_count+=quantity;order.order_total+=lineTotal;
   order.items.push({item_name:row.item_name,quantity,line_total:lineTotal});
  }
  const [[sales]]=await pool.query(`SELECT COALESCE(SUM(grand_total),0) revenue,COUNT(*) paid_bills
   FROM bills WHERE payment_status='PAID' AND paid_at>=? AND paid_at<DATE_ADD(?,INTERVAL 1 DAY)`,[date,date]);
  const orders=[...orderMap.values()];
  res.json({date,summary:{total_orders:orders.length,items_sold:orders.reduce((total,order)=>total+(order.status==='CANCELLED'?0:order.item_count),0),
   paid_bills:sales.paid_bills,revenue:sales.revenue},orders});
 }catch(error){
  console.error('Daily order report failed:',error);
  res.status(500).json({error:'Could not load daily order details'});
 }
});

const port=process.env.PORT||5000;
app.listen(port,()=>console.log(`Elevene 11 Cafe API running on ${port}`));
