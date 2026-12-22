import express from 'express';
import {createServer} from 'node:http';
import cors from 'cors';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import QRCode from 'qrcode';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import rateLimit from 'express-rate-limit';
import compression from 'compression';
import {Server as SocketServer} from 'socket.io';
import { pool } from './db.js';
import {computeOrderProgress, getProgressMilestones} from './order-tracking.js';
import {getSessionClosureReadiness} from './session-lifecycle.js';
import {allocateCustomerPayment, normalizeMobile} from './customer-ledger.js';
import {createUpiLink, validUpiReference, validUpiVpa} from './upi-payment.js';
import {aggregateBillSnapshots,calculateBill,paiseFromNumber,paiseToDecimal} from './billing-engine.js';
import {registerOrderHistoryRoutes} from './order-history.js';
import {normalizeMenuItemIds} from './menu-domain.js';
import {registerSurveyRoutes} from './survey-routes.js';
import {
 MAX_NOTIFICATION_REMINDERS,
 NOTIFICATION_REMINDER_INTERVAL_SECONDS,
 isZeroBalanceSession,
 nextNotificationReminder,
 validateSessionSettlement
} from './notification-domain.js';
import {
 hasValidImageSignature,
 imageExtensionForMime,
 normalizeMenuImportRows,
 normalizeMenuName
} from './menu-import-domain.js';
import {
 createSessionToken, signChallengeToken, verifyChallengeToken, requestDevice,
 requireAuth, allowRoles
} from './auth.js';
import {
 createRecoveryCodes, decryptTotpSecret, encryptTotpSecret, createTotpSecret,
 hashRecoveryCode, matchingTotpStep
} from './totp.js';
import {
 IP_LOGIN_REQUEST_LIMIT, IP_LOGIN_WINDOW_SECONDS, MAX_AUTH_FAILURES,
 hashAuthIdentity, nextAuthFailureState, normalizeLoginIdentifier
} from './auth-security.js';
dotenv.config();
const app = express();
app.set('trust proxy', 1);
app.use(compression({ threshold: 1024 }));
const httpServer=createServer(app);
const allowedOrigins = new Set((process.env.FRONTEND_URL || (process.env.NODE_ENV !== 'production' ? 'http://localhost:5173,http://localhost:5174' : '')).split(',').map(origin=>origin.trim()).filter(Boolean));
if(process.env.NODE_ENV!=='production'){
 for(const origin of ['http://localhost:5173','http://localhost:5174','http://127.0.0.1:5173','http://127.0.0.1:5174'])allowedOrigins.add(origin);
}
const io=new SocketServer(httpServer,{cors:{origin:(origin,callback)=>{
 if(!origin||allowedOrigins.has(origin))return callback(null,true);
 callback(new Error('Origin is not allowed by CORS'));
}}});
const orderProgressMilestones=getProgressMilestones();
io.use(async(socket,next)=>{
 const token=String(socket.handshake.auth?.token||'');
 if(!token)return next();
 let claims;
 try{claims=jwt.verify(token,process.env.JWT_SECRET)}
 catch{return next(new Error('Session expired. Please login again.'))}
 if(claims.purpose==='two_factor')return next(new Error('Complete authenticator verification first'));
 try{
  const [[user]]=await pool.query(
   `SELECT u.active,u.two_factor_enabled,u.token_version,u.cafe_id,s.id session_id,
    s.token_version session_token_version,s.revoked_at,
    (s.revoked_at IS NULL AND s.expires_at>NOW()) session_valid
    FROM users u LEFT JOIN user_sessions s ON s.id=? AND s.user_id=u.id WHERE u.id=?`,
   [claims.jti,claims.id]
  );
  if(!claims.jti||!user||!user.session_id||!Number(user.active)||!Number(user.session_valid)
      ||Number(user.token_version)!==Number(claims.token_version||0)
      ||Number(user.session_token_version)!==Number(claims.token_version||0)
      ||(Number(user.two_factor_enabled)&&claims.auth_level!=='authenticator')){
   return next(new Error('Session expired. Please login again.'));
  }
  socket.data.user={...claims,cafe_id:Number(user.cafe_id)};
  next();
 }catch(error){
  console.error('Socket session verification failed:',error);
  next(new Error('Could not verify your session'));
 }
});
io.on('connection',socket=>{
 socket.on('staff:subscribe',acknowledge=>{
  if(!['ADMIN','MANAGER'].includes(socket.data.user?.role)){
   if(typeof acknowledge==='function')acknowledge({error:'Staff sign-in required'});
   return;
  }
  socket.join('kitchen');
  socket.join(`staff:${Number(socket.data.user.cafe_id)}`);
  if(socket.data.user.role==='ADMIN')socket.join(`admin:${Number(socket.data.user.cafe_id)}`);
  if(typeof acknowledge==='function')acknowledge({ok:true});
 });
 socket.on('customer:subscribe',async(payload,acknowledge)=>{
  const acknowledgeIfPossible=typeof acknowledge==='function'?acknowledge:()=>{};
  const sessionCode=String(payload?.session_code||'');
  const clientToken=String(payload?.client_token||'');
  if(!/^[0-9a-f-]{36}$/i.test(sessionCode)||!/^[0-9a-f-]{36}$/i.test(clientToken)){
   acknowledgeIfPossible({error:'A valid customer session is required'});
   return;
  }
  try{
   const [[session]]=await pool.query(
    `SELECT s.id,s.status,
     EXISTS(SELECT 1 FROM session_ordering_clients c WHERE c.session_id=s.id AND c.client_token=?) registered
     FROM customer_sessions s WHERE s.session_code=?`,
    [clientToken,sessionCode]
   );
   if(!session||session.status==='CLOSED'){
    acknowledgeIfPossible({error:'Customer session is not available'});
    return;
   }
   socket.join(`customer-session:${session.id}`);
   acknowledgeIfPossible({ok:true});
  }catch(error){
   console.error('Customer socket subscription failed:',error);
   acknowledgeIfPossible({error:'Could not subscribe to order updates'});
  }
 });
});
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
const menuImportImageUpload=multer({
 storage:multer.memoryStorage(),
 limits:{fileSize:5*1024*1024,files:100,fields:2,fieldSize:1024*1024},
 fileFilter:(_req,file,callback)=>{
  if(!imageExtensions[file.mimetype])return callback(new Error('Menu photos must be JPG, PNG or WebP images'));
  callback(null,true);
 }
});
function parseMenuImportImages(req,res,next){
 menuImportImageUpload.array('images',100)(req,res,error=>{
  if(error)return res.status(400).json({error:error.message||'Menu photos could not be uploaded'});
  next();
 });
}
function menuImportSnapshot(item){
 return {
  name:String(item.name),
  description:String(item.description||''),
  category_id:item.category_id==null?null:Number(item.category_id),
  price:Number(Number(item.price).toFixed(2)),
  image_url:item.image_url||null,
  available:Number(item.available)
 };
}
function parseMenuImportSnapshot(value){
 return typeof value==='string'?JSON.parse(value):value;
}
function sameMenuImportSnapshot(item,snapshot){
 return item.name===snapshot.name
  &&String(item.description||'')===String(snapshot.description||'')
  &&(item.category_id==null?null:Number(item.category_id))===(snapshot.category_id==null?null:Number(snapshot.category_id))
  &&Number(item.price).toFixed(2)===Number(snapshot.price).toFixed(2)
  &&(item.image_url||null)===(snapshot.image_url||null)
  &&Number(item.available)===Number(snapshot.available);
}
app.use('/api/auth/login', rateLimit({windowMs:15*60*1000,limit:20}));
const admin = [requireAuth,allowRoles('ADMIN')];
const staff = [requireAuth,allowRoles('ADMIN','MANAGER')];
const khataStaff = [...staff,(req,res,next)=>{
 const cafeId=Number(req.user?.cafe_id);
 if(!Number.isSafeInteger(cafeId)||cafeId<1)return res.status(403).json({error:'Cafe access is not configured for this account'});
 next();
}];
registerOrderHistoryRoutes(app,pool,staff);
const money = n => Math.round(Number(n)*100)/100;
function resolveMappedTaxRules(config) {
 const taxRules=(Array.isArray(config?.tax_rules)?config.tax_rules:[])
  .filter(rule=>rule.active!==false)
  .map(rule=>({...rule,scope_type:rule.scope_type||'ALL',scope_id:rule.scope_id??null,
   rate_bps:Number(rule.rate_bps||0),components:Array.isArray(rule.components)?rule.components:[]}));
 const mappings=Array.isArray(config?.mappings)?config.mappings:[];
 const resolved=[];
 for(const mapping of mappings){
  if(mapping.target_type==='PRODUCT'){
   if(mapping.mapping_mode==='NO_TAX'){
    resolved.push({id:null,name:'No tax',scope_type:'PRODUCT',scope_id:Number(mapping.target_id),rate_bps:0,components:[],tax_inclusive:Boolean(config?.tax_inclusive)});
   }else if(mapping.tax_rule_id){
    const rule=taxRules.find(item=>String(item.id)===String(mapping.tax_rule_id)||Number(item.id)===Number(mapping.tax_rule_id));
    if(rule)resolved.push({...rule,scope_type:'PRODUCT',scope_id:Number(mapping.target_id)});
   }
  }
  if(mapping.target_type==='CATEGORY'){
   if(mapping.mapping_mode==='NO_TAX'){
    resolved.push({id:null,name:'No tax',scope_type:'CATEGORY',scope_id:Number(mapping.target_id),rate_bps:0,components:[],tax_inclusive:Boolean(config?.tax_inclusive)});
   }else if(mapping.tax_rule_id){
    const rule=taxRules.find(item=>String(item.id)===String(mapping.tax_rule_id)||Number(item.id)===Number(mapping.tax_rule_id));
    if(rule)resolved.push({...rule,scope_type:'CATEGORY',scope_id:Number(mapping.target_id)});
   }
  }
 }
 for(const rule of taxRules){
  if(!resolved.some(row=>{
   if(rule.scope_type==='PRODUCT')return row.scope_type==='PRODUCT'&&Number(row.scope_id)===Number(rule.scope_id);
   if(rule.scope_type==='CATEGORY')return row.scope_type==='CATEGORY'&&Number(row.scope_id)===Number(rule.scope_id);
   return row.scope_type==='ALL';
  }))resolved.push(rule);
 }
 return resolved;
}
const customerCafeId = user => Number(user?.cafe_id);
async function getCafeUpiConfig(executor,cafeId){
 const [[row]]=await executor.query(
  'SELECT upi_id,payee_name,upi_enabled,qr_enabled,app_enabled,cash_enabled,dynamic_amount FROM cafe_payment_settings WHERE cafe_id=?',
  [cafeId]
 );
 if(row)return{
  upi_id:String(row.upi_id||'').trim(),
  payee_name:String(row.payee_name||'The Elevene 11 Cafe'),
  upi_enabled:Boolean(Number(row.upi_enabled)),
  qr_enabled:Boolean(Number(row.qr_enabled)),
  app_enabled:Boolean(Number(row.app_enabled)),
  cash_enabled:Boolean(Number(row.cash_enabled)),
  dynamic_amount:Boolean(Number(row.dynamic_amount))
 };
 const legacyPrimaryCafe=Number(cafeId)===1;
 const upiId=legacyPrimaryCafe?String(process.env.UPI_VPA||'').trim():'';
 return{
  upi_id:upiId,
  payee_name:String(legacyPrimaryCafe?process.env.UPI_PAYEE_NAME||'The Elevene 11 Cafe':'The Elevene 11 Cafe').slice(0,70),
  upi_enabled:legacyPrimaryCafe&&validUpiVpa(upiId),
  qr_enabled:true,
  app_enabled:true,
  cash_enabled:true,
  dynamic_amount:true
 };
}
function publishOrderEvent(event,sessionId,payload){
 io.to('kitchen').emit(event,payload);
 io.to(`customer-session:${sessionId}`).emit(event,payload);
}
function parseStaffNotification(row){
 let payload=row.payload;
 if(Buffer.isBuffer(payload))payload=payload.toString('utf8');
 if(typeof payload==='string')payload=JSON.parse(payload);
 return {...row,id:Number(row.id),cafe_id:Number(row.cafe_id),reminder_count:Number(row.reminder_count||0),payload};
}
async function createStaffNotification(connection,{cafeId,eventKey,type,orderId=null,sessionId=null,paymentRequestId=null,orderPaymentRequestId=null,payload}){
 const [result]=await connection.query(
  `INSERT INTO staff_notifications(cafe_id,event_key,notification_type,order_id,session_id,payment_request_id,order_payment_request_id,payload,reminder_count,next_reminder_at)
   VALUES(?,?,?,?,?,?,?,?,0,DATE_ADD(NOW(),INTERVAL ${NOTIFICATION_REMINDER_INTERVAL_SECONDS} SECOND))
   ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id),payload=VALUES(payload),read_at=NULL,resolved_at=NULL,
    reminder_count=0,next_reminder_at=DATE_ADD(NOW(),INTERVAL ${NOTIFICATION_REMINDER_INTERVAL_SECONDS} SECOND),created_at=CURRENT_TIMESTAMP`,
  [cafeId,eventKey,type,orderId,sessionId,paymentRequestId,orderPaymentRequestId,JSON.stringify(payload)]
 );
 const [[row]]=await connection.query('SELECT * FROM staff_notifications WHERE id=?',[result.insertId]);
 if(!row)throw new Error('The saved notification could not be reloaded');
 return parseStaffNotification(row);
}
async function updateUpiNotificationReference(connection,paymentRequestId,customerReference){
 const [rows]=await connection.query(
  `SELECT * FROM staff_notifications
   WHERE payment_request_id=? AND notification_type='UPI_PAYMENT_REQUESTED' AND resolved_at IS NULL
   FOR UPDATE`,
  [paymentRequestId]
 );
 const updated=[];
 for(const row of rows){
  const notification=parseStaffNotification(row);
  const payload={...notification.payload,customer_reference:customerReference};
  await connection.query('UPDATE staff_notifications SET payload=? WHERE id=?',[JSON.stringify(payload),notification.id]);
  const [[saved]]=await connection.query('SELECT * FROM staff_notifications WHERE id=?',[notification.id]);
  if(!saved)throw new Error('The UPI notification could not be reloaded after updating the transaction reference');
  updated.push(parseStaffNotification(saved));
 }
 return updated;
}
function publishStaffNotification(notification){
 if(!notification)return;
 const room=notificationRoom(notification);
 io.to(room).emit('notification:new',notification);
 if(notification.notification_type==='BILL_REQUESTED')io.to(room).emit('bill:requested',notification);
 if(notification.notification_type==='UPI_PAYMENT_REQUESTED')io.to(room).emit('payment:upi_requested',notification);
 if(notification.notification_type==='CASH_PAYMENT_REQUESTED')io.to(room).emit('payment:cash_requested',notification);
 if(notification.notification_type==='SESSION_END_REQUESTED')io.to(room).emit('session:end_requested',notification);
}
function publishNotificationChanges(event,notifications){
 for(const notification of notifications){
  io.to(notificationRoom(notification)).emit(event,notification);
 }
}
function notificationRoom(notification){
 return `${notification.notification_type==='LOGIN_SECURITY_ALERT'?'admin':'staff'}:${notification.cafe_id}`;
}
async function resolveStaffNotifications(connection,{cafeId,orderId,sessionId,paymentRequestId,orderPaymentRequestId,types}){
 const conditions=[],values=[cafeId];
 if(orderId){conditions.push('order_id=?');values.push(orderId);}
 if(sessionId){conditions.push('session_id=?');values.push(sessionId);}
 if(paymentRequestId){conditions.push('payment_request_id=?');values.push(paymentRequestId);}
 if(orderPaymentRequestId){conditions.push('order_payment_request_id=?');values.push(orderPaymentRequestId);}
 if(!conditions.length)return[];
 let typeCondition='';
 if(types?.length){
  typeCondition=` AND notification_type IN (${types.map(()=>'?').join(',')})`;
  values.push(...types);
 }
 const [rows]=await connection.query(
  `SELECT id,cafe_id FROM staff_notifications WHERE cafe_id=? AND resolved_at IS NULL
   AND (${conditions.join(' OR ')})${typeCondition} FOR UPDATE`,
  values
 );
 if(!rows.length)return[];
 const ids=rows.map(row=>Number(row.id));
 await connection.query(
  `UPDATE staff_notifications SET resolved_at=NOW(),next_reminder_at=NULL WHERE id IN (${ids.map(()=>'?').join(',')})`,
  ids
 );
 return rows.map(row=>({id:Number(row.id),cafe_id:Number(row.cafe_id)}));
}
function parseOrderPaymentItems(value){
 const items=typeof value==='string'?JSON.parse(value):value;
 if(!Array.isArray(items)||!items.length)throw new Error('The saved order items are invalid');
 return items;
}
function parseBillingSnapshot(value){
 const snapshot=typeof value==='string'?JSON.parse(value):value;
 if(!snapshot||!Number.isSafeInteger(Number(snapshot.grand_total_paise))||Number(snapshot.grand_total_paise)<0){
  throw new Error('The saved checkout bill is invalid');
 }
 return snapshot;
}
async function saveCheckoutBillingSnapshot(connection,request,sessionId,orderId=null){
 const snapshot=parseBillingSnapshot(request.billing_snapshot);
 await connection.query(
  `INSERT INTO billing_order_snapshots(
    cafe_id,session_id,order_id,order_payment_request_id,checkout_id,config_version_id,currency,
    subtotal_paise,discount_paise,taxable_paise,tax_components,additional_charges_paise,
    rounding_paise,grand_total_paise,snapshot,calculation_hash
   ) VALUES(?,?,?,?,?,NULL,'INR',?,?,?,?,?,?,?,?,?)
   ON DUPLICATE KEY UPDATE
    session_id=IF(order_id IS NULL,VALUES(session_id),session_id),
    order_id=COALESCE(order_id,VALUES(order_id))`,
  [
   request.cafe_id,sessionId,orderId,request.id,request.checkout_id,
   snapshot.subtotal_paise,snapshot.discount_paise,snapshot.taxable_paise,
   JSON.stringify(snapshot.tax_components||[]),snapshot.additional_charges_paise||0,
   snapshot.rounding_paise||0,snapshot.grand_total_paise,JSON.stringify(snapshot),
   crypto.createHash('sha256').update(JSON.stringify(snapshot)).digest('hex')
  ]
 );
}
async function createOrJoinSessionForConfirmedOrder(connection,tableId){
 const [[table]]=await connection.query(
  'SELECT id,cafe_id FROM cafe_tables WHERE id=? FOR UPDATE',
  [tableId]
 );
 if(!table)throw new Error('The table is no longer available');
 const [[existing]]=await connection.query(
  `SELECT s.id,s.session_code,s.status,s.final_bill_requested_at
   FROM customer_sessions s
   WHERE s.table_id=? AND s.status='ACTIVE' AND s.final_bill_requested_at IS NULL
    AND (
     EXISTS(SELECT 1 FROM orders o WHERE o.session_id=s.id)
     OR EXISTS(SELECT 1 FROM order_payment_requests p WHERE p.session_id=s.id
      AND p.status IN ('PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING'))
     OR EXISTS(SELECT 1 FROM bills b WHERE b.session_id=s.id AND (b.paid_amount>0 OR b.customer_id IS NOT NULL))
    )
   ORDER BY s.started_at DESC,s.id DESC LIMIT 1 FOR UPDATE`,
  [table.id]
 );
 if(existing)return {...existing,cafe_id:Number(table.cafe_id)};
 const code=crypto.randomUUID();
 const [created]=await connection.query(
  "INSERT INTO customer_sessions(table_id,session_code,status) VALUES(?,?,'ACTIVE')",
  [table.id,code]
 );
 await connection.query('INSERT INTO bills(session_id,cafe_id) VALUES(?,?)',[created.insertId,table.cafe_id]);
 return {
  id:Number(created.insertId),
  session_code:code,
  status:'ACTIVE',
  final_bill_requested_at:null,
  cafe_id:Number(table.cafe_id)
 };
}
async function switchOrderPaymentRequest(connection,request,method,table){
 if(['VERIFIED','RECEIVED'].includes(request.status)||request.order_id){
  return {error:'Payment is already confirmed. The payment method cannot be changed.',confirmed:true,status:request.status};
 }
 if(['SUBMITTED','VERIFYING'].includes(request.status)){
  return {error:'This payment was submitted and is awaiting cafe verification. Ask the cafe to resolve it before switching.',verifying:true,status:request.status};
 }
 if(request.status==='LATE_PAYMENT_REVIEW'){
  return {error:'A late payment is under review. The cafe must resolve it before another payment method can be selected.',verifying:true,status:request.status};
 }
 if(!['PENDING','CASH_PENDING','KHATA_PENDING','REJECTED','FAILED','CANCELLED','EXPIRED'].includes(request.status)){
  return {error:`Payment status ${request.status} cannot be switched safely.`,status:request.status};
 }
 if(request.method===method&&['PENDING','CASH_PENDING','KHATA_PENDING'].includes(request.status)){
  return {request,changed:false,notification:null,resolvedNotifications:[]};
 }

 await connection.query(
  `INSERT INTO order_payment_method_history(
    order_payment_request_id,session_id,previous_method,next_method,previous_status,
    previous_reference,previous_customer_reference,previous_submitted_at,previous_cancelled_at,change_reason
   ) VALUES(?,?,?,?,?,?,?,?,?,?)`,
  [
   request.id,request.session_id,request.method,method,request.status,request.reference,
   request.customer_reference||null,request.submitted_at||null,request.cancelled_at||null,
   request.method===method?'CUSTOMER_RETRY':'CUSTOMER_METHOD_SWITCH'
  ]
 );
 const resolvedNotifications=await resolveStaffNotifications(connection,{
  cafeId:Number(request.cafe_id),
  orderPaymentRequestId:Number(request.id),
  types:['ORDER_PAYMENT_REQUESTED']
 });
 const reference=crypto.randomUUID();
 const nextStatus=method==='CASH'?'CASH_PENDING':method==='KHATA'?'KHATA_PENDING':'PENDING';
 await connection.query(
  `UPDATE order_payment_requests SET method=?,status=?,reference=?,customer_reference=NULL,
   submitted_at=IF(?='CASH',NOW(),NULL),verified_by=NULL,verified_at=NULL,rejection_reason=NULL,
   cancelled_at=NULL,late_payment_at=NULL,order_id=NULL,requested_at=NOW()
   WHERE id=?`,
  [method,nextStatus,reference,method,request.id]
 );
 const [[updated]]=await connection.query('SELECT * FROM order_payment_requests WHERE id=?',[request.id]);
 let notification=null;
 if(method==='CASH'||method==='KHATA'){
  const items=parseOrderPaymentItems(updated.items);
  notification=await createStaffNotification(connection,{
   cafeId:Number(updated.cafe_id),
   eventKey:`ORDER_PAYMENT:${updated.id}:${reference}`,
   type:'ORDER_PAYMENT_REQUESTED',
   sessionId:updated.session_id?Number(updated.session_id):null,
   orderPaymentRequestId:Number(updated.id),
   payload:{
    order_payment_request_id:Number(updated.id),
    order_number:updated.order_number,
    session_id:updated.session_id?Number(updated.session_id):null,
    table_name:table.table_name,
    method,
    payment_method:method,
    status:nextStatus,
    amount:Number(updated.amount),
    total:Number(updated.amount),
    items,
    requested_at:new Date().toISOString()
   }
  });
 }
 return {request:updated,changed:true,notification,resolvedNotifications};
}
async function createVerifiedOrder(connection,request,actorId,estimatedMinutes=null,estimatedSeconds=0){
 const noPaymentRequired=money(request.amount)===0;
 const acceptImmediately=!noPaymentRequired&&estimatedMinutes!==null;
 const estimatedDurationSeconds=Number(estimatedMinutes)*60+Number(estimatedSeconds);
 if(acceptImmediately&&(!Number.isInteger(estimatedMinutes)||estimatedMinutes<0
   ||!Number.isInteger(estimatedSeconds)||estimatedSeconds<0||estimatedSeconds>59
   ||estimatedDurationSeconds<1||estimatedDurationSeconds>14400)){
  throw new Error('Set a preparation duration from 1 second to 4 hours');
 }
 const items=parseOrderPaymentItems(request.items);
 const billingSnapshot=parseBillingSnapshot(request.billing_snapshot);
 if(!Number.isFinite(Number(request.amount))||Number(request.amount)<0){
  throw new Error('The saved checkout amount is invalid');
 }
 if(Number(billingSnapshot.grand_total_paise)!==Math.round(Number(request.amount)*100)){
  throw new Error('The saved checkout amount does not match its bill');
 }
 const [existing]=await connection.query('SELECT id FROM orders WHERE client_request_id=? FOR UPDATE',[request.client_request_id]);
 if(existing.length)throw new Error('An order already exists for this payment request');
 const [[slip]]=await connection.query(
  'SELECT COALESCE(MAX(slip_no),0)+1 slip_no FROM orders WHERE session_id=?',
  [request.session_id]
 );
 const orderNumber=request.order_number||`E11-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
 const [created]=await connection.query(
  `INSERT INTO orders(session_id,order_number,slip_no,client_request_id,status)
   VALUES(?,?,?,?,'NEW')`,
  [request.session_id,orderNumber,slip.slip_no,request.client_request_id]
 );
 const itemIds=[...new Set(items.map(item=>Number(item.menu_item_id)).filter(Number.isSafeInteger))];
 const [availableItems]=itemIds.length
  ?await connection.query(`SELECT id FROM menu_items WHERE id IN (${itemIds.map(()=>'?').join(',')})`,itemIds)
  :[[]];
 const existingItemIds=new Set(availableItems.map(item=>Number(item.id)));
 for(const item of items){
  const quantity=Number(item.quantity);
  const unitPrice=money(item.unit_price);
  const lineTotal=money(item.line_total);
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>50||unitPrice<0||lineTotal!==money(unitPrice*quantity)){
   throw new Error('The saved order contains invalid item details');
  }
  const menuItemId=existingItemIds.has(Number(item.menu_item_id))?Number(item.menu_item_id):null;
  await connection.query(
   'INSERT INTO order_items(order_id,menu_item_id,item_name,unit_price,quantity,line_total,category_name_snapshot) VALUES(?,?,?,?,?,?,?)',
   [created.insertId,menuItemId,String(item.item_name).slice(0,150),unitPrice,quantity,lineTotal,
    typeof item.category_name==='string'?item.category_name.slice(0,100):null]
  );
 }
 await connection.query(
  `INSERT INTO order_status_history(order_id,action,old_status,new_status,actor_type,changed_by)
   VALUES(?,'ORDER_CREATED',NULL,'NEW',?,?)`,
  [created.insertId,noPaymentRequired?'CUSTOMER':'STAFF',noPaymentRequired?null:actorId]
 );
 if(acceptImmediately){
  await connection.query(
    `UPDATE orders SET status='ACCEPTED',estimated_minutes=?,estimated_seconds=?,accepted_at=NOW(),
    estimated_ready_at=TIMESTAMPADD(SECOND,?,NOW()),timer_paused_at=NULL,total_paused_seconds=0
    WHERE id=? AND status='NEW'`,
    [estimatedMinutes,estimatedSeconds,estimatedDurationSeconds,created.insertId]
  );
  await connection.query(
   `INSERT INTO order_status_history(order_id,action,old_status,new_status,changed_by,actor_type)
    VALUES(?,'ORDER_ACCEPTED','NEW','ACCEPTED',?,'STAFF')`,
   [created.insertId,actorId]
  );
  await connection.query(
   'INSERT IGNORE INTO customer_order_experiences(order_id,session_id) VALUES(?,?)',
   [created.insertId,request.session_id]
  );
 }
 await saveCheckoutBillingSnapshot(connection,request,Number(request.session_id),Number(created.insertId));
 const [[billTotal]]=await connection.query(
  `SELECT COALESCE(SUM(order_subtotal),0) subtotal,
   COALESCE(SUM(COALESCE(order_grand_total,order_subtotal)),0) grand_total,
   COALESCE(SUM(order_discount),0) discount
   FROM (
    SELECT o.id,SUM(oi.line_total) order_subtotal,
     MAX(bos.grand_total_paise)/100 order_grand_total,
     MAX(bos.discount_paise)/100 order_discount
    FROM orders o JOIN order_items oi ON oi.order_id=o.id
    LEFT JOIN billing_order_snapshots bos ON bos.order_id=o.id
    WHERE o.session_id=? AND o.status<>'CANCELLED'
    GROUP BY o.id
   ) order_totals`,
  [request.session_id]
 );
 await connection.query(
  `UPDATE bills SET subtotal=?,discount=?,tax_amount=GREATEST(?-?+?,0),grand_total=?,
   amount_due=GREATEST(?-paid_amount,0),
   payment_status=CASE WHEN paid_amount>=? THEN 'PAID' WHEN paid_amount>0 THEN 'PARTIAL' ELSE 'UNPAID' END
   WHERE session_id=?`,
  [
   billTotal.subtotal,billTotal.discount,billTotal.grand_total,billTotal.subtotal,billTotal.discount,
   billTotal.grand_total,billTotal.grand_total,billTotal.grand_total,request.session_id
  ]
 );
 return {orderId:Number(created.insertId),orderNumber,slipNo:Number(slip.slip_no),total:money(request.amount)};
}
async function getSessionClosureState(connection,sessionId){
 const [[session]]=await connection.query(
  `SELECT s.id,s.session_code,s.status session_status,s.started_at,s.final_bill_requested_at,s.ended_at,
   s.closure_source,s.closure_reason,s.final_bill_snapshot,b.id bill_id,b.cafe_id,b.subtotal,b.tax_amount,b.discount,
   b.grand_total,b.paid_amount,b.amount_due,b.payment_status,t.table_name,
   COALESCE((SELECT l.amount FROM customer_ledger l
    WHERE l.cafe_id=b.cafe_id AND l.bill_id=b.id AND l.entry_type='BILL' LIMIT 1),0) khata_credit
   FROM customer_sessions s JOIN bills b ON b.session_id=s.id
   JOIN cafe_tables t ON t.id=s.table_id WHERE s.id=? FOR UPDATE`,
  [sessionId]
 );
 if(!session)return null;
 const [orders]=await connection.query(
  `SELECT id,order_number,slip_no,status,cancel_reason FROM orders
   WHERE session_id=? FOR UPDATE`,
  [sessionId]
 );
 const pendingOrders=orders.filter(order=>!['SERVED','CANCELLED'].includes(order.status));
 const cancelledOrdersMissingReasons=orders.filter(order=>
  order.status==='CANCELLED'&&!String(order.cancel_reason||'').trim()
 );
 const [pendingOrderPayments]=await connection.query(
  `SELECT id,order_number,method,status,amount FROM order_payment_requests
   WHERE session_id=? AND amount>0 AND status IN (
    'PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING','FAILED','LATE_PAYMENT_REVIEW','EXPIRED')
   FOR UPDATE`,
  [sessionId]
 );
 const [pendingPaymentRequests]=await connection.query(
  `SELECT pr.id,pr.method,pr.status,b.amount_due
   FROM payment_requests pr JOIN bills b ON b.session_id=pr.session_id
   WHERE pr.session_id=? AND b.grand_total>0 AND b.amount_due>0 AND (
    pr.status IN ('AWAITING_METHOD','REQUESTED','PROOF_UPLOADED')
    OR (pr.status='DUE' AND NOT EXISTS(
     SELECT 1 FROM customer_ledger l
     WHERE l.bill_id=b.id AND l.cafe_id=b.cafe_id AND l.entry_type='BILL'
    ))
   ) FOR UPDATE`,
  [sessionId]
 );
 const readiness=getSessionClosureReadiness({
  sessionStatus:session.session_status,
  finalBillRequestedAt:session.final_bill_requested_at
   ||(session.session_status==='PAYMENT_REQUESTED'?session.started_at:null),
  pendingOrders:pendingOrders.length,
  pendingOrderPayments:pendingOrderPayments.length,
  pendingPaymentRequests:pendingPaymentRequests.length,
  cancelledOrdersMissingReasons:cancelledOrdersMissingReasons.length,
  grandTotal:session.grand_total,
  paidAmount:session.paid_amount,
  amountDue:session.amount_due,
  khataCredit:session.khata_credit
 });
 const blockers=[];
 if(session.session_status==='CLOSED'){
  blockers.push({code:'SESSION_ALREADY_CLOSED',message:'This session is already closed.'});
 }
 if(pendingOrders.length){
  blockers.push({
   code:'ORDERS_NOT_SERVED',
   count:pendingOrders.length,
   order_ids:pendingOrders.map(order=>Number(order.id)),
   message:`${pendingOrders.length} order${pendingOrders.length===1?' is':'s are'} not served yet.`
  });
 }
 if(cancelledOrdersMissingReasons.length){
  blockers.push({
   code:'CANCEL_REASON_MISSING',
   count:cancelledOrdersMissingReasons.length,
   order_ids:cancelledOrdersMissingReasons.map(order=>Number(order.id)),
   message:`${cancelledOrdersMissingReasons.length} cancelled order${cancelledOrdersMissingReasons.length===1?' has':'s have'} no recorded reason.`
  });
 }
 const orderPaymentsByMethod=new Map();
 for(const payment of pendingOrderPayments){
  const method=String(payment.method||'OTHER').toUpperCase();
  const current=orderPaymentsByMethod.get(method)||{count:0,amount:0};
  current.count+=1;
  current.amount+=Number(payment.amount||0);
  orderPaymentsByMethod.set(method,current);
 }
 for(const [method,payment] of orderPaymentsByMethod){
  const plural=payment.count===1?'':'s';
  const message=method==='CASH'
   ?`₹${payment.amount.toFixed(2)} cash payment${plural} ${payment.count===1?'is':'are'} awaiting confirmation.`
   :method==='UPI'
    ?`${payment.count} UPI payment${plural} ${payment.count===1?'is':'are'} awaiting verification.`
    :`${payment.count} ${method} order payment${plural} need${payment.count===1?'s':''} resolution.`;
  blockers.push({code:`${method}_PAYMENT_PENDING`,method,count:payment.count,amount:payment.amount,message});
 }
 for(const payment of pendingPaymentRequests){
  const amount=Number(payment.amount_due||0);
  const method=String(payment.method||'').toUpperCase();
  const message=method==='CASH'
   ?`₹${amount.toFixed(2)} cash payment is awaiting confirmation.`
   :method==='UPI'
    ?`₹${amount.toFixed(2)} UPI payment is awaiting verification.`
    :`Choose a payment method for the final bill of ₹${amount.toFixed(2)}.`;
  blockers.push({code:'FINAL_PAYMENT_PENDING',payment_id:Number(payment.id),method:method||null,amount,message});
 }
 if(readiness.outstandingBalance>0){
  blockers.push({
   code:'OUTSTANDING_BALANCE',
   amount:readiness.outstandingBalance,
   message:`Outstanding balance is ₹${readiness.outstandingBalance.toFixed(2)}.`
  });
 }
 return {session,readiness,blockers};
}
async function closeSessionIfEligible(connection,sessionId,{source='AUTO',closedBy=null,reason=null,allowAutoClose=false}={}){
 const [[currentSession]]=await connection.query(
  'SELECT status FROM customer_sessions WHERE id=? FOR UPDATE',
  [sessionId]
 );
 if(!currentSession)return {closed:false,notFound:true};
 if(currentSession.status==='CLOSED'){
  return {
   closed:false,duplicate:true,alreadyClosed:true,
   readiness:getSessionClosureReadiness({sessionStatus:'CLOSED'})
  };
 }
 const finalBill=await prepareFinalBill(connection,sessionId);
 const state=await getSessionClosureState(connection,sessionId);
 if(!state)return {closed:false,notFound:true};
 const canClose=source==='AUTO'
  ?allowAutoClose&&state.readiness.autoCloseEligible
  :state.readiness.eligible;
 if(!canClose)return {closed:false,readiness:state.readiness,blockers:state.blockers};
 state.session.final_bill_snapshot=await createFinalInvoiceSnapshot(connection,sessionId,finalBill);
 const zeroAmountEligible=state.readiness.zeroAmountEligible;
 if(zeroAmountEligible){
  await connection.query(
   "UPDATE bills SET payment_status='NOT_REQUIRED',amount_due=0 WHERE id=? AND session_id=?",
   [state.session.bill_id,sessionId]
  );
  state.session.payment_status='NOT_REQUIRED';
  state.session.amount_due=0;
 }
 let savedInvoice=state.session.final_bill_snapshot;
 if(typeof savedInvoice==='string')savedInvoice=JSON.parse(savedInvoice);
 const [[paymentTotals]]=await connection.query(
  `SELECT
   COALESCE(SUM(CASE WHEN method='CASH' AND payment_type IN ('ORDER','SESSION') THEN amount ELSE 0 END),0) cash_received,
   COALESCE(SUM(CASE WHEN method='UPI' AND payment_type IN ('ORDER','SESSION') THEN amount ELSE 0 END),0) upi_verified
   FROM payments WHERE session_id=?`,
  [sessionId]
 );
 const billSnapshot={
  ...(savedInvoice||{}),
  bill_id:Number(state.session.bill_id),
  subtotal:Number(state.session.subtotal),
  tax_amount:Number(state.session.tax_amount),
  discount:Number(state.session.discount),
  grand_total:Number(state.session.grand_total),
  paid_amount:Number(state.session.paid_amount),
  amount_due:state.readiness.outstandingBalance,
  khata_credit:state.readiness.khataCredit,
  payment_status:state.session.payment_status,
  payment_summary:{
   ...(savedInvoice?.payment_summary||{}),
   payment_status:state.session.payment_status,
   cash_received:Number(paymentTotals.cash_received||0),
   upi_verified:Number(paymentTotals.upi_verified||0),
   khata_credit:state.readiness.khataCredit,
   outstanding_balance:state.readiness.outstandingBalance
  },
  pending_orders:state.readiness.pendingOrders,
  pending_order_payments:state.readiness.pendingOrderPayments,
  pending_payment_requests:state.readiness.pendingPaymentRequests
 };
 const closureReason=zeroAmountEligible
  ?'ZERO_AMOUNT_SESSION'
  :String(reason||'').trim().slice(0,255)||(source==='AUTO'?'All orders and payments are settled.':null);
 const [updated]=await connection.query(
  `UPDATE customer_sessions SET status='CLOSED',ended_at=NOW(),closed_by=?,closure_source=?,
   closure_reason=?,close_type=?,final_bill_snapshot=? WHERE id=? AND status<>'CLOSED'`,
  [closedBy,source,closureReason,zeroAmountEligible?'ZERO_AMOUNT':source==='SUPER_ADMIN'?'SUPER_ADMIN_FORCE':'ADMIN_MANUAL',JSON.stringify(billSnapshot),sessionId]
 );
 if(!updated.affectedRows)return {closed:false,duplicate:true,readiness:state.readiness};
 const notifications=await resolveStaffNotifications(connection,{
  cafeId:Number(state.session.cafe_id),
  sessionId:Number(sessionId),
  types:['NEW_ORDER','BILL_REQUESTED','UPI_PAYMENT_REQUESTED','CASH_PAYMENT_REQUESTED',
   'ORDER_PAYMENT_REQUESTED','SESSION_END_REQUESTED']
 });
 return {
  closed:true,
  sessionId:Number(sessionId),
  sessionCode:state.session.session_code,
  cafeId:Number(state.session.cafe_id),
  tableName:state.session.table_name,
  closureSource:source,
  notifications
 };
}
function publishSessionClosure(closure){
 if(!closure?.closed)return;
 publishNotificationChanges('notification:resolved',closure.notifications);
 const payload={
  session_id:closure.sessionId,
  table_name:closure.tableName,
  closure_source:closure.closureSource
 };
 io.to(`staff:${closure.cafeId}`).emit('session:ended',payload);
 io.to(`customer-session:${closure.sessionId}`).emit('session:ended',payload);
}
async function dispatchDueNotificationReminders(){
 const [due]=await pool.query(
  `SELECT id,cafe_id,reminder_count FROM staff_notifications
  WHERE resolved_at IS NULL AND notification_type<>'LOGIN_SECURITY_ALERT' AND reminder_count<${MAX_NOTIFICATION_REMINDERS} AND next_reminder_at<=NOW()
   ORDER BY next_reminder_at,id LIMIT 50`
 );
 for(const row of due){
 const nextReminder=nextNotificationReminder(row.reminder_count);
 if(!nextReminder)continue;
 const nextReminderAt=nextReminder.nextReminderInSeconds===null
  ?'NULL'
  :`DATE_ADD(NOW(),INTERVAL ${nextReminder.nextReminderInSeconds} SECOND)`;
  const [claimed]=await pool.query(
   `UPDATE staff_notifications
   SET next_reminder_at=${nextReminderAt},reminder_count=?
   WHERE id=? AND resolved_at IS NULL AND reminder_count=? AND reminder_count<${MAX_NOTIFICATION_REMINDERS} AND next_reminder_at<=NOW()`,
  [nextReminder.reminderCount,row.id,row.reminder_count]
  );
  if(!claimed.affectedRows)continue;
  const [[notification]]=await pool.query('SELECT * FROM staff_notifications WHERE id=?',[row.id]);
  if(notification){
   io.to(`staff:${Number(row.cafe_id)}`).emit('notification:reminder',parseStaffNotification(notification));
  }
 }
}
async function getSessionBillSnapshot(executor,sessionId,paymentMethod=null){
 const [[bill]]=await executor.query(
  'SELECT id,cafe_id,subtotal,tax_amount,discount,grand_total,paid_amount,amount_due,payment_status,payment_method FROM bills WHERE session_id=?',
  [sessionId]
 );
 const [[table]]=await executor.query(
  'SELECT t.table_name FROM customer_sessions s JOIN cafe_tables t ON t.id=s.table_id WHERE s.id=?',
  [sessionId]
 );
 if(!bill||!table)throw new Error('Could not load the table bill notification details');
 const [lines]=await executor.query(
  `SELECT o.id order_id,o.slip_no,oi.item_name,oi.quantity,oi.unit_price,oi.line_total
   FROM orders o JOIN order_items oi ON oi.order_id=o.id
   WHERE o.session_id=? AND o.status<>'CANCELLED' ORDER BY o.slip_no,oi.id`,
  [sessionId]
 );
 const slips=new Map();
 for(const line of lines){
  if(!slips.has(line.order_id)){
   slips.set(line.order_id,{slip_no:Number(line.slip_no),total:0,items:[]});
  }
  const slip=slips.get(line.order_id);
  slip.items.push({
   item_name:line.item_name,
   quantity:Number(line.quantity),
   unit_price:Number(line.unit_price),
   line_total:Number(line.line_total)
  });
  slip.total=money(slip.total+Number(line.line_total));
 }
 return{
  cafeId:Number(bill.cafe_id),
  payload:{
   bill_id:Number(bill.id),
   session_id:Number(sessionId),
   table_name:table.table_name,
   subtotal:Number(bill.subtotal),
   tax_amount:Number(bill.tax_amount),
   discount:Number(bill.discount),
   grand_total:Number(bill.grand_total),
   paid_amount:Number(bill.paid_amount),
   amount_due:Number(bill.amount_due),
   payment_status:bill.payment_status,
   payment_method:paymentMethod||bill.payment_method||null,
   slips:[...slips.values()]
  }
 };
}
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
const upiReferenceLimiter=rateLimit({
 windowMs:15*60*1000,
 limit:20,
 standardHeaders:true,
 legacyHeaders:false,
 message:{error:'Too many UPI reference submissions. Try again later.'}
});
const publicUser = user => ({id:user.id,name:user.name,email:user.email,role:user.role});

async function configuredGstRate(executor){
 const [[setting]]=await executor.query("SELECT setting_value FROM cafe_settings WHERE setting_key='preferences_system'");
 if(!setting)return 0;
 let preferences;
 try{preferences=JSON.parse(setting.setting_value)}catch{throw new Error('Saved tax settings are invalid');}
 const rate=Number(preferences.gstRate??5);
 if(!Number.isFinite(rate)||rate<0||rate>100)throw new Error('Saved tax rate is outside the supported range');
 return rate;
}

async function prepareFinalBill(connection,sessionId){
 const [[bill]]=await connection.query(
  `SELECT b.*,s.final_bill_requested_at FROM bills b
   JOIN customer_sessions s ON s.id=b.session_id WHERE b.session_id=? FOR UPDATE`,
  [sessionId]
 );
 if(!bill)throw new Error('Bill not found for this session');
 if(bill.final_bill_requested_at)return bill;
 const [[orderCounts]]=await connection.query(
  "SELECT COUNT(*) order_count FROM orders WHERE session_id=? AND status<>'CANCELLED'",
  [sessionId]
 );
 const [orderSnapshots]=await connection.query(
  `SELECT bos.subtotal_paise,bos.discount_paise,bos.taxable_paise,bos.tax_components,
   bos.additional_charges_paise,bos.rounding_paise,bos.grand_total_paise
   FROM orders o
   JOIN order_payment_requests opr ON opr.order_id=o.id AND opr.status IN ('VERIFIED','RECEIVED','NO_PAYMENT_REQUIRED')
   JOIN billing_order_snapshots bos ON bos.order_payment_request_id=opr.id
   WHERE o.session_id=? AND o.status<>'CANCELLED'`,
  [sessionId]
 );
 if(Number(orderCounts.order_count)>0&&orderSnapshots.length===Number(orderCounts.order_count)){
  const totals=aggregateBillSnapshots(orderSnapshots);
  const subtotal=money(totals.subtotal_paise/100);
  const discount=money(totals.discount_paise/100);
  const tax=money(totals.tax_paise/100);
  const total=money(totals.grand_total_paise/100);
  const amountDue=money(Math.max(0,total-Number(bill.paid_amount||0)));
  const paymentStatus=total===0?'NOT_REQUIRED':Number(bill.paid_amount||0)>=total?'PAID':Number(bill.paid_amount||0)>0?'PARTIAL':'UNPAID';
  await connection.query(
   `UPDATE bills SET subtotal=?,tax_amount=?,discount=?,grand_total=?,amount_due=?,
    payment_status=? WHERE session_id=?`,
   [subtotal,tax,discount,total,amountDue,paymentStatus,sessionId]
  );
  return{
   ...bill,subtotal,tax_amount:tax,discount,grand_total:total,amount_due:amountDue,
   payment_status:paymentStatus,
   invoice_totals:{
    taxable_amount:money(totals.taxable_paise/100),
    tax_components:totals.tax_components.map(component=>({name:component.name,amount:money(component.amount_paise/100)})),
    additional_charges:money(totals.additional_charges_paise/100),
    rounding:money(totals.rounding_paise/100)
   }
  };
 }
 const gstRate=await configuredGstRate(connection);
 const subtotal=Number(bill.subtotal),discount=Number(bill.discount||0);
 const tax=money(subtotal*gstRate/100),total=money(Math.max(0,subtotal+tax-discount));
 const amountDue=money(Math.max(0,total-Number(bill.paid_amount||0)));
 const paymentStatus=total===0?'NOT_REQUIRED':Number(bill.paid_amount||0)>=total?'PAID':Number(bill.paid_amount||0)>0?'PARTIAL':'UNPAID';
 await connection.query(
  `UPDATE bills SET tax_amount=?,grand_total=?,amount_due=GREATEST(?-paid_amount,0),
   payment_status=CASE WHEN paid_amount>=? THEN 'PAID' WHEN paid_amount>0 THEN 'PARTIAL' ELSE 'UNPAID' END
   WHERE session_id=?`,
  [tax,total,total,total,sessionId]
 );
 return {
  ...bill,subtotal,tax_amount:tax,discount,grand_total:total,amount_due:amountDue,payment_status:paymentStatus,
  invoice_totals:{
   taxable_amount:money(Math.max(0,subtotal-discount)),
   tax_components:tax?[{name:'GST',amount:tax}]:[],
   additional_charges:0,
   rounding:0
  }
 };
}

async function createFinalInvoiceSnapshot(connection,sessionId,bill){
 const [[session]]=await connection.query(
  `SELECT s.id,s.session_code,s.started_at,s.final_bill_requested_at,s.final_bill_snapshot,
   t.table_name,t.cafe_id,b.id bill_id,b.customer_id,c.customer_name,c.mobile
   FROM customer_sessions s JOIN cafe_tables t ON t.id=s.table_id
   JOIN bills b ON b.session_id=s.id
   LEFT JOIN customers c ON c.id=b.customer_id AND c.cafe_id=b.cafe_id
   WHERE s.id=? FOR UPDATE`,
  [sessionId]
 );
 if(!session)throw new Error('Could not load the session details for its invoice');
 let existing=session.final_bill_snapshot;
 if(typeof existing==='string')existing=JSON.parse(existing);
 if(existing?.invoice_number&&Array.isArray(existing.items))return existing;
 const [[latestConfig]]=await connection.query(
  'SELECT id,config FROM billing_config_versions WHERE cafe_id=? ORDER BY version_number DESC LIMIT 1',
  [session.cafe_id]
 );
 const savedConfig=latestConfig
  ?(typeof latestConfig.config==='string'?JSON.parse(latestConfig.config):latestConfig.config)
  :{};
 const prefix=String(savedConfig.invoice_prefix||'TH11').trim().slice(0,20)||'TH11';
 const createdAt=session.final_bill_requested_at||new Date();
 const issuedAt=new Date(createdAt);
 const year=issuedAt.getFullYear();
 const fiscalStart=issuedAt.getMonth()>=3?year:year-1;
 const fiscalYear=`${fiscalStart}-${String(fiscalStart+1).slice(-2)}`;
 await connection.query(
  `INSERT IGNORE INTO invoice_sequences(cafe_id,prefix,fiscal_year,next_number)
   VALUES(?,?,?,1)`,
  [session.cafe_id,prefix,fiscalYear]
 );
 const [[sequence]]=await connection.query(
  'SELECT next_number FROM invoice_sequences WHERE cafe_id=? AND prefix=? AND fiscal_year=? FOR UPDATE',
  [session.cafe_id,prefix,fiscalYear]
 );
 const sequenceNumber=Number(sequence.next_number);
 await connection.query(
  'UPDATE invoice_sequences SET next_number=? WHERE cafe_id=? AND prefix=? AND fiscal_year=?',
  [sequenceNumber+1,session.cafe_id,prefix,fiscalYear]
 );
 const [itemRows]=await connection.query(
  `SELECT o.id order_id,o.order_number,o.slip_no,o.created_at order_created_at,
   oi.id item_id,oi.item_name,oi.quantity,oi.unit_price,oi.line_total
   FROM orders o JOIN order_items oi ON oi.order_id=o.id
   WHERE o.session_id=? AND o.status<>'CANCELLED' ORDER BY o.id,oi.id`,
  [sessionId]
 );
 const [paymentRows]=await connection.query(
  `SELECT method,COALESCE(SUM(amount),0) amount FROM payments
   WHERE session_id=? AND payment_type IN ('ORDER','SESSION') GROUP BY method`,
  [sessionId]
 );
 const paymentAmounts=Object.fromEntries(paymentRows.map(row=>[row.method,Number(row.amount)]));
 const [[khata]]=await connection.query(
  `SELECT COALESCE(SUM(amount),0) amount FROM customer_ledger
   WHERE cafe_id=? AND bill_id=? AND entry_type='BILL'`,
  [session.cafe_id,session.bill_id]
 );
 const items=itemRows.map(item=>({
  order_id:Number(item.order_id),
  order_number:item.order_number||item.slip_no,
  item_name:item.item_name,
  quantity:Number(item.quantity),
  unit_price:Number(item.unit_price),
  line_total:Number(item.line_total)
 }));
 const invoiceSnapshot={
  version:1,
  invoice_number:`${prefix}-${fiscalYear}-${String(sequenceNumber).padStart(6,'0')}`,
  created_at:issuedAt.toISOString(),
  config:{
   cafe_name:savedConfig.cafe_name||'The Elevene 11 Cafe',
   billing_address:savedConfig.billing_address||'',
   gstin:savedConfig.gstin||'',
   phone:savedConfig.phone||savedConfig.mobile||'',
   currency:savedConfig.currency||'INR',
   invoice_prefix:prefix,
   bill_footer:savedConfig.bill_footer||'Thank you for visiting!',
   invoice_notes:savedConfig.invoice_notes||''
  },
  config_version_id:latestConfig?Number(latestConfig.id):null,
  table:{name:session.table_name},
  session:{id:Number(session.id),code:session.session_code,started_at:session.started_at},
  customer:{name:session.customer_name||'Walk-in Customer',mobile:session.mobile||''},
  items,
  subtotal:Number(bill.subtotal),
  discount:Number(bill.discount),
  taxable_amount:Number(bill.invoice_totals?.taxable_amount
   ??Math.max(0,Number(bill.subtotal)-Number(bill.discount))),
  tax_components:bill.invoice_totals?.tax_components
   ||(Number(bill.tax_amount)>0?[{name:'GST',amount:Number(bill.tax_amount)}]:[]),
  additional_charges:Number(bill.invoice_totals?.additional_charges||0),
  rounding:Number(bill.invoice_totals?.rounding||0),
  grand_total:Number(bill.grand_total),
  payment_summary:{
   payment_method:null,
   payment_status:bill.payment_status,
   cash_received:paymentAmounts.CASH||0,
   upi_verified:paymentAmounts.UPI||0,
   khata_credit:Number(khata.amount||0),
   outstanding_balance:Number(bill.amount_due)
  }
 };
 await connection.query(
  'UPDATE customer_sessions SET final_bill_snapshot=? WHERE id=?',
  [JSON.stringify(invoiceSnapshot),sessionId]
 );
 return invoiceSnapshot;
}

async function writeSecurityEvent(executor,req,userId,eventType){
 await executor.query('INSERT INTO user_security_events(user_id,event_type,ip_address) VALUES(?,?,?)',
  [userId,eventType,req.ip||null]);
}

async function writeLoginActivity(executor,req,userId,authMethod,status,sessionId=null,failureReason=null){
 const {device,browser}=requestDevice(req);
 const [result]=await executor.query(
  'INSERT INTO user_login_activity(user_id,auth_method,status,failure_reason,device_name,browser,ip_address,session_id) VALUES(?,?,?,?,?,?,?,?)',
  [userId,authMethod,status,failureReason,device,browser,req.ip||null,sessionId]
 );
 return result.insertId;
}
async function writeAuthAttemptAudit(executor,req,{userId=null,accountHash=null,authMethod,outcome,failureReason=null}){
 await executor.query(
  'INSERT INTO auth_attempt_audit(user_id,account_hash,auth_method,outcome,failure_reason,ip_address) VALUES(?,?,?,?,?,?)',
  [userId,accountHash,authMethod,outcome,failureReason,req.ip||null]
 );
}
async function lockAuthLimit(connection,scope,identityHash){
 await connection.query(
  'INSERT IGNORE INTO auth_login_limits(limit_scope,identity_hash) VALUES(?,?)',
  [scope,identityHash]
 );
 const [[row]]=await connection.query(
  `SELECT limit_scope,identity_hash,failed_attempts,lock_level,locked_until,
   GREATEST(0,TIMESTAMPDIFF(SECOND,NOW(),locked_until)) remaining_seconds,
   (locked_until IS NOT NULL AND locked_until<=NOW()) lock_expired
   FROM auth_login_limits WHERE limit_scope=? AND identity_hash=? FOR UPDATE`,
  [scope,identityHash]
 );
 if(!row)throw new Error('Authentication limit record could not be loaded');
 return row;
}
async function clearExpiredAuthLock(connection,req,row,user,authMethod,accountHash){
 if(!Number(row.lock_expired))return;
 await connection.query(
  'UPDATE auth_login_limits SET locked_until=NULL,failed_attempts=0 WHERE limit_scope=? AND identity_hash=?',
  [row.limit_scope,row.identity_hash]
 );
 if(user?.id){
  await writeSecurityEvent(connection,req,user.id,`${row.limit_scope.toLowerCase()}_lockout_expired`);
 }
 await writeAuthAttemptAudit(connection,req,{
  userId:user?.id||null,accountHash,authMethod,outcome:'PENDING',failureReason:'LOCKOUT_EXPIRED'
 });
 row.locked_until=null;
 row.remaining_seconds=0;
 row.lock_expired=0;
}
async function recordAuthFailure(connection,req,{scope,identityHash,user,authMethod,failureReason,accountHash,loginActivityId=null}){
 const row=await lockAuthLimit(connection,scope,identityHash);
 if(Number(row.remaining_seconds)>0){
  await writeAuthAttemptAudit(connection,req,{
   userId:user?.id||null,accountHash,authMethod,outcome:'LOCKED',failureReason:`${scope}_LOCKED`
  });
  if(user?.id){
   if(loginActivityId)await connection.query(
    "UPDATE user_login_activity SET failure_reason=? WHERE id=? AND user_id=? AND status='PENDING'",
    [`${scope}_LOCKED`,loginActivityId,user.id]
   );
   else await writeLoginActivity(connection,req,user.id,authMethod==='PASSWORD'?'PASSWORD':'TWO_FACTOR','FAILED',null,`${scope}_LOCKED`);
  }
  return {locked:true,remainingAttempts:0,remainingSeconds:Number(row.remaining_seconds),lockoutMinutes:0,lockLevel:Number(row.lock_level)};
 }
 await clearExpiredAuthLock(connection,req,row,user,authMethod,accountHash);
 const next=nextAuthFailureState(row.failed_attempts,row.lock_level,scope);
 await connection.query(
  `UPDATE auth_login_limits SET failed_attempts=?,lock_level=?,
   locked_until=CASE WHEN ?=0 THEN NULL ELSE TIMESTAMPADD(MINUTE,?,NOW()) END
   WHERE limit_scope=? AND identity_hash=?`,
  [next.failedAttempts,next.lockLevel,next.lockoutMinutes,next.lockoutMinutes,scope,identityHash]
 );
 const outcome=next.lockoutMinutes?'LOCKED':'FAILED';
 await writeAuthAttemptAudit(connection,req,{
  userId:user?.id||null,accountHash,authMethod,outcome,failureReason
 });
 if(user?.id){
  if(loginActivityId)await connection.query(
   "UPDATE user_login_activity SET failure_reason=? WHERE id=? AND user_id=? AND status='PENDING'",
   [failureReason,loginActivityId,user.id]
  );
  else await writeLoginActivity(connection,req,user.id,authMethod==='PASSWORD'?'PASSWORD':'TWO_FACTOR','FAILED',null,failureReason);
 }
 if(next.lockoutMinutes&&user?.id){
  const eventType=scope==='PASSWORD'?'password_lockout':'two_factor_lockout';
  await writeSecurityEvent(connection,req,user.id,eventType);
  const notification=await createStaffNotification(connection,{
   cafeId:Number(user.cafe_id),
   eventKey:`LOGIN_SECURITY:${scope}:${user.id}:${next.lockLevel}:${crypto.randomUUID()}`,
   type:'LOGIN_SECURITY_ALERT',
   payload:{
    account_name:user.name,
    account_email:user.email,
    auth_method:authMethod,
    failure_reason:failureReason,
    ip_address:req.ip||null,
    attempt_count:MAX_AUTH_FAILURES,
    lockout_minutes:next.lockoutMinutes,
    lock_level:next.lockLevel,
    attempted_at:new Date().toISOString()
   }
  });
  return {...next,locked:true,remainingSeconds:next.lockoutMinutes*60,notification};
 }
 return {...next,locked:false,remainingSeconds:0,notification:null};
}
async function resetAuthLimit(connection,scope,identityHash){
 await connection.query(
  'UPDATE auth_login_limits SET failed_attempts=0,lock_level=0,locked_until=NULL WHERE limit_scope=? AND identity_hash=?',
  [scope,identityHash]
 );
}
async function consumeLoginIpRequest(req){
 const ip=String(req.ip||req.socket.remoteAddress||'unknown');
 const ipHash=hashAuthIdentity('IP',ip,process.env.JWT_SECRET);
 const email=normalizeLoginIdentifier(req.body?.email);
 const accountHash=email?hashAuthIdentity('ACCOUNT',email,process.env.JWT_SECRET):null;
 const connection=await pool.getConnection();
 let transaction=false;
 try{
  await connection.beginTransaction();transaction=true;
  await connection.query(
   `INSERT IGNORE INTO auth_ip_rate_limits(ip_hash,request_count,window_started_at,window_ends_at)
    VALUES(?,0,NOW(),DATE_ADD(NOW(),INTERVAL ${IP_LOGIN_WINDOW_SECONDS} SECOND))`,
   [ipHash]
  );
  const [[limit]]=await connection.query(
   `SELECT request_count,window_ends_at,
    GREATEST(1,TIMESTAMPDIFF(SECOND,NOW(),window_ends_at)) retry_after_seconds,
    (window_ends_at<=NOW()) window_expired
    FROM auth_ip_rate_limits WHERE ip_hash=? FOR UPDATE`,
   [ipHash]
  );
  if(Number(limit.window_expired)){
   await connection.query(
    `UPDATE auth_ip_rate_limits SET request_count=1,window_started_at=NOW(),
     window_ends_at=DATE_ADD(NOW(),INTERVAL ${IP_LOGIN_WINDOW_SECONDS} SECOND) WHERE ip_hash=?`,
    [ipHash]
   );
   await connection.commit();transaction=false;
   return {allowed:true,remaining:IP_LOGIN_REQUEST_LIMIT-1};
  }
  if(Number(limit.request_count)>=IP_LOGIN_REQUEST_LIMIT){
   if(Number(limit.request_count)===IP_LOGIN_REQUEST_LIMIT){
    await writeAuthAttemptAudit(connection,req,{
     accountHash,authMethod:req.path.includes('recovery')?'RECOVERY':req.path.includes('2fa')?'TWO_FACTOR':'PASSWORD',
     outcome:'LOCKED',failureReason:'IP_RATE_LIMIT'
    });
   }
   await connection.commit();transaction=false;
   return {allowed:false,remaining:0,retryAfterSeconds:Number(limit.retry_after_seconds)};
  }
  const [result]=await connection.query(
   'UPDATE auth_ip_rate_limits SET request_count=request_count+1 WHERE ip_hash=? AND window_ends_at>NOW()',
   [ipHash]
  );
  if(!result.affectedRows)throw new Error('Login request window changed unexpectedly');
  await connection.commit();transaction=false;
  return {allowed:true,remaining:IP_LOGIN_REQUEST_LIMIT-Number(limit.request_count)-1};
 }catch(error){
  if(transaction){try{await connection.rollback()}catch(rollbackError){console.error('Login IP limiter rollback failed:',rollbackError)}}
  throw error;
 }finally{connection.release();}
}
async function enforceSharedLoginIpLimit(req,res,next){
 try{
  const limit=await consumeLoginIpRequest(req);
  res.setHeader('RateLimit-Limit',String(IP_LOGIN_REQUEST_LIMIT));
  res.setHeader('RateLimit-Remaining',String(limit.remaining));
  if(!limit.allowed){
   res.setHeader('Retry-After',String(limit.retryAfterSeconds));
   return res.status(429).json({
    error:'Too many login requests. Try again later.',
    locked:true,
    retry_after_seconds:limit.retryAfterSeconds
   });
  }
  next();
 }catch(error){
  console.error('Shared login IP limit check failed:',error);
  res.status(503).json({error:'Login service unavailable. Please try again later.'});
 }
}

app.get('/api/notifications',...khataStaff,async(req,res)=>{
 try{
  const cafeId=customerCafeId(req.user);
  const securityVisibility=req.user.role==='ADMIN'?"":" AND notification_type<>'LOGIN_SECURITY_ALERT'";
  const [pending]=await pool.query(
   `SELECT * FROM staff_notifications WHERE cafe_id=? AND resolved_at IS NULL${securityVisibility} ORDER BY created_at DESC,id DESC`,
   [cafeId]
  );
  const [history]=await pool.query(
   `SELECT * FROM staff_notifications WHERE cafe_id=? AND resolved_at IS NOT NULL${securityVisibility} ORDER BY created_at DESC,id DESC LIMIT 100`,
   [cafeId]
  );
  const rows=[...pending,...history].sort((left,right)=>new Date(right.created_at)-new Date(left.created_at));
  res.json(rows.map(parseStaffNotification));
 }catch(error){
  console.error('Staff notification lookup failed:',error);
  res.status(500).json({error:'Could not load notifications'});
 }
});
app.patch('/api/notifications/:id/acknowledge-security',...admin,async(req,res)=>{
 const notificationId=Number(req.params.id),cafeId=customerCafeId(req.user);
 if(!Number.isSafeInteger(notificationId)||notificationId<1)return res.status(400).json({error:'Invalid notification ID'});
 try{
  const [result]=await pool.query(
   `UPDATE staff_notifications SET read_at=COALESCE(read_at,NOW()),resolved_at=COALESCE(resolved_at,NOW()),next_reminder_at=NULL
    WHERE id=? AND cafe_id=? AND notification_type='LOGIN_SECURITY_ALERT' AND resolved_at IS NULL`,
   [notificationId,cafeId]
  );
  if(!Number(result.affectedRows)){
   const [[existing]]=await pool.query(
    'SELECT * FROM staff_notifications WHERE id=? AND cafe_id=? AND notification_type=?',
    [notificationId,cafeId,'LOGIN_SECURITY_ALERT']
   );
   if(!existing)return res.status(404).json({error:'Security notification not found'});
   return res.json(parseStaffNotification(existing));
  }
  const [[row]]=await pool.query('SELECT * FROM staff_notifications WHERE id=? AND cafe_id=?',[notificationId,cafeId]);
  const notification=parseStaffNotification(row);
  publishNotificationChanges('notification:resolved',[notification]);
  res.json(notification);
 }catch(error){
  console.error('Security notification acknowledgement failed:',error);
  res.status(500).json({error:'Could not acknowledge this security notification'});
 }
});
app.patch('/api/notifications/:id/read',...khataStaff,async(req,res)=>{
 const notificationId=Number(req.params.id),cafeId=customerCafeId(req.user);
 if(!Number.isSafeInteger(notificationId)||notificationId<1)return res.status(400).json({error:'Invalid notification ID'});
 try{
  const [[existing]]=await pool.query(
   'SELECT notification_type FROM staff_notifications WHERE id=? AND cafe_id=?',
   [notificationId,cafeId]
  );
  if(!existing||(existing.notification_type==='LOGIN_SECURITY_ALERT'&&req.user.role!=='ADMIN')){
   return res.status(404).json({error:'Notification not found'});
  }
  await pool.query(
   'UPDATE staff_notifications SET read_at=COALESCE(read_at,NOW()) WHERE id=? AND cafe_id=?',
   [notificationId,cafeId]
  );
  const [[row]]=await pool.query(
   'SELECT * FROM staff_notifications WHERE id=? AND cafe_id=?',
   [notificationId,cafeId]
  );
  if(!row)return res.status(404).json({error:'Notification not found'});
  const notification=parseStaffNotification(row);
  publishNotificationChanges('notification:read',[{
   id:notification.id,
   cafe_id:notification.cafe_id,
   read_at:notification.read_at
  }]);
  res.json(notification);
 }catch(error){
  console.error('Staff notification read update failed:',error);
  res.status(500).json({error:'Could not update this notification'});
 }
});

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

app.get('/health',(_req,res)=>{
 res.set('Cache-Control','no-store');
 res.status(200).json({ok:true,brand:'The Elevene 11 Cafe'});
});

app.get('/api/health',async(_,res)=>{
 try{
  await pool.query('SELECT id FROM users LIMIT 1');
  res.json({ok:true,brand:'The Elevene 11 Cafe',database:'connected'});
 }catch(error){
  console.error('Database health check failed:',error);
  res.status(503).json({ok:false,error:'Database unavailable'});
 }
});

app.patch('/api/customers/:id',...khataStaff,async(req,res)=>{
 const customerId=Number(req.params.id),cafeId=customerCafeId(req.user);
 if(!Number.isSafeInteger(customerId)||customerId<1)return res.status(400).json({error:'Invalid customer ID'});
 const updates=[],values=[];
 if(Object.prototype.hasOwnProperty.call(req.body,'customer_name')){
  const name=String(req.body.customer_name||'').trim();
  if(!name||name.length>150)return res.status(400).json({error:'Customer name is required and must be under 150 characters'});
  updates.push('customer_name=?');values.push(name);
 }
 if(Object.prototype.hasOwnProperty.call(req.body,'mobile')){
  const mobile=normalizeMobile(req.body.mobile);
  if(!mobile)return res.status(400).json({error:'Enter a valid mobile number'});
  updates.push('mobile=?');values.push(mobile);
 }
 for(const field of ['address','notes']){
  if(Object.prototype.hasOwnProperty.call(req.body,field)){
   const value=String(req.body[field]||'').trim(),limit=field==='address'?500:1000;
   if(value.length>limit)return res.status(400).json({error:`Customer ${field} exceeds the allowed length`});
   updates.push(`${field}=?`);values.push(value||null);
  }
 }
 if(!updates.length)return res.status(400).json({error:'No customer changes were provided'});
 try{
  values.push(customerId,cafeId);
  const [result]=await pool.query(`UPDATE customers SET ${updates.join(',')} WHERE id=? AND cafe_id=?`,values);
  if(!Number(result.affectedRows)){
   const [[existing]]=await pool.query('SELECT id FROM customers WHERE id=? AND cafe_id=?',[customerId,cafeId]);
   if(!existing)return res.status(404).json({error:'Customer not found'});
  }
  const [[customer]]=await pool.query(
   `SELECT id,customer_name,mobile,address,notes,created_at,updated_at
    FROM customers WHERE id=? AND cafe_id=?`,
   [customerId,cafeId]
  );
  res.json({customer});
 }catch(error){
  if(error.code==='ER_DUP_ENTRY')return res.status(409).json({error:'A customer with this mobile number already exists'});
  console.error('Customer update failed:',error);res.status(500).json({error:'Could not update customer'});
 }
});

const dummyLoginPasswordHash=bcrypt.hash(crypto.randomBytes(32).toString('hex'),12);
app.post('/api/auth/login',enforceSharedLoginIpLimit,async(req,res)=>{
 let connection;
 let transaction=false;
 let notification=null;
 try{
  const email=normalizeLoginIdentifier(req.body?.email);
  const password=req.body?.password;
  const identityHash=hashAuthIdentity('PASSWORD',email,process.env.JWT_SECRET);
  const accountHash=email?hashAuthIdentity('ACCOUNT',email,process.env.JWT_SECRET):null;
  connection=await pool.getConnection();
  await connection.beginTransaction();
  transaction=true;
  let user=null;
  if(email){
   const [users]=await connection.query(
    'SELECT id,cafe_id,name,email,password_hash,role,active,two_factor_enabled,token_version FROM users WHERE email=? LIMIT 1',
    [email]
   );
   user=users[0]||null;
  }
  const limit=await lockAuthLimit(connection,'PASSWORD',identityHash);
  await clearExpiredAuthLock(connection,req,limit,user,'PASSWORD',accountHash);
  if(Number(limit.remaining_seconds)>0){
   await writeAuthAttemptAudit(connection,req,{
    userId:user?.id||null,accountHash,authMethod:'PASSWORD',outcome:'LOCKED',failureReason:'PASSWORD_LOCKED'
   });
   if(user)await writeLoginActivity(connection,req,user.id,'PASSWORD','FAILED',null,'PASSWORD_LOCKED');
   await connection.commit();transaction=false;
   return res.status(423).json({
    error:'Too many failed attempts. Try again later.',
    locked:true,
    remaining_attempts:0,
    retry_after_seconds:Number(limit.remaining_seconds)
   });
  }
  const usableUser=user&&Number(user.active)===1?user:null;
  const passwordMatches=await bcrypt.compare(
   typeof password==='string'?password:'',
   usableUser?user.password_hash:await dummyLoginPasswordHash
  );
  if(!usableUser||!passwordMatches){
   const failure=await recordAuthFailure(connection,req,{
    scope:'PASSWORD',identityHash,user,authMethod:'PASSWORD',
    failureReason:'INVALID_PASSWORD',accountHash
   });
   notification=failure.notification;
   await connection.commit();transaction=false;
   publishStaffNotification(notification);
   if(failure.locked)return res.status(423).json({
    error:'Too many failed attempts. Try again later.',
    locked:true,
    remaining_attempts:0,
    retry_after_seconds:failure.remainingSeconds,
    lock_level:failure.lockLevel
   });
   return res.status(401).json({error:'Invalid email or password',remaining_attempts:failure.remainingAttempts});
  }
  await resetAuthLimit(connection,'PASSWORD',identityHash);
  if(Number(user.two_factor_enabled)){
   const twoFactorHash=hashAuthIdentity('TWO_FACTOR',user.id,process.env.JWT_SECRET);
   const twoFactorLimit=await lockAuthLimit(connection,'TWO_FACTOR',twoFactorHash);
   await clearExpiredAuthLock(connection,req,twoFactorLimit,user,'TWO_FACTOR',accountHash);
   if(Number(twoFactorLimit.remaining_seconds)>0){
    await writeAuthAttemptAudit(connection,req,{
     userId:user.id,accountHash,authMethod:'TWO_FACTOR',outcome:'LOCKED',failureReason:'TWO_FACTOR_LOCKED'
    });
    await writeLoginActivity(connection,req,user.id,'TWO_FACTOR','FAILED',null,'TWO_FACTOR_LOCKED');
    await connection.commit();transaction=false;
    return res.status(423).json({
     error:'Too many failed attempts. Try again later.',
     locked:true,
     remaining_attempts:0,
     retry_after_seconds:Number(twoFactorLimit.remaining_seconds)
    });
   }
   const activityId=await writeLoginActivity(connection,req,user.id,'TWO_FACTOR','PENDING');
   await writeAuthAttemptAudit(connection,req,{
    userId:user.id,accountHash,authMethod:'PASSWORD',outcome:'PENDING'
   });
   const challengeToken=signChallengeToken(user,activityId);
   await connection.commit();transaction=false;
   return res.json({two_factor_required:true,challenge_token:challengeToken,remaining_attempts:MAX_AUTH_FAILURES});
  }
  const session=await createSessionToken(connection,user,req,'password');
  await writeLoginActivity(connection,req,user.id,'PASSWORD','SUCCESS',session.sessionId);
  await writeAuthAttemptAudit(connection,req,{
   userId:user.id,accountHash,authMethod:'PASSWORD',outcome:'SUCCESS'
  });
  await writeSecurityEvent(connection,req,user.id,'password_login');
  await connection.commit();transaction=false;
  res.json({token:session.token,user:publicUser(user)});
 }catch(error){
  if(transaction){try{await connection.rollback()}catch(rollbackError){console.error('Login rollback failed:',rollbackError)}}
  console.error('Login request failed:',error);
  res.status(500).json({error:'Login service unavailable. Please try again later.'});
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
   'SELECT id,auth_method,status,failure_reason,device_name,browser,ip_address,session_id,created_at FROM user_login_activity WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 20',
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
 let notification=null;
 try{
  connection=await pool.getConnection();
  await connection.beginTransaction();
  transaction=true;
  const [users]=await connection.query(
   'SELECT id,cafe_id,name,email,role,active,two_factor_enabled,two_factor_secret_encrypted,token_version FROM users WHERE id=? AND active=1 AND two_factor_enabled=1 FOR UPDATE',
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
  const accountHash=hashAuthIdentity('ACCOUNT',normalizeLoginIdentifier(user.email),process.env.JWT_SECRET);
  const identityHash=hashAuthIdentity('TWO_FACTOR',user.id,process.env.JWT_SECRET);
  const limit=await lockAuthLimit(connection,'TWO_FACTOR',identityHash);
  await clearExpiredAuthLock(connection,req,limit,user,'TWO_FACTOR',accountHash);
  if(Number(limit.remaining_seconds)>0){
   await connection.query(
    "UPDATE user_login_activity SET status='FAILED',failure_reason='TWO_FACTOR_LOCKED' WHERE id=? AND user_id=? AND status='PENDING'",
    [activity.id,user.id]
   );
   await writeAuthAttemptAudit(connection,req,{
    userId:user.id,accountHash,authMethod:'TWO_FACTOR',outcome:'LOCKED',failureReason:'TWO_FACTOR_LOCKED'
   });
   await connection.commit();transaction=false;
   return res.status(423).json({
    error:'Too many failed attempts. Try again later.',
    locked:true,
    remaining_attempts:0,
    retry_after_seconds:Number(limit.remaining_seconds)
   });
  }
  const recoveryLogin=typeof req.body?.recovery_code==='string'&&req.body.recovery_code.trim()!=='';
  const authMethod=recoveryLogin?'RECOVERY':'TWO_FACTOR';
  const verified=await verifyUserSecondFactor(connection,user,req.body||{});
  if(!verified){
   const failure=await recordAuthFailure(connection,req,{
    scope:'TWO_FACTOR',identityHash,user,authMethod,
    failureReason:recoveryLogin?'INVALID_RECOVERY_CODE':'INVALID_TWO_FACTOR_CODE',
    accountHash,loginActivityId:activity.id
   });
   notification=failure.notification;
   await connection.commit();transaction=false;
   publishStaffNotification(notification);
   if(failure.locked)return res.status(423).json({
    error:'Too many failed attempts. Try again later.',
    locked:true,
    remaining_attempts:0,
    retry_after_seconds:failure.remainingSeconds
   });
   return res.status(401).json({
    error:'Invalid or already-used authenticator or recovery code.',
    remaining_attempts:failure.remainingAttempts
   });
  }
  await resetAuthLimit(connection,'TWO_FACTOR',identityHash);
  if(typeof req.body?.recovery_code==='string'&&req.body.recovery_code.trim()){
   await connection.query('UPDATE users SET token_version=token_version+1 WHERE id=?',[user.id]);
   await connection.query('UPDATE user_sessions SET revoked_at=NOW() WHERE user_id=? AND revoked_at IS NULL',[user.id]);
   const [[updatedUser]]=await connection.query('SELECT id,name,email,role,token_version FROM users WHERE id=?',[user.id]);
   user=updatedUser;
  }
  const session=await createSessionToken(connection,user,req,'authenticator');
  await connection.query('UPDATE user_login_activity SET status=?,failure_reason=NULL,session_id=? WHERE id=? AND user_id=?',
   ['SUCCESS',session.sessionId,activity.id,user.id]);
  await writeAuthAttemptAudit(connection,req,{
   userId:user.id,accountHash,authMethod,outcome:'SUCCESS'
  });
  await writeSecurityEvent(connection,req,user.id,recoveryLogin?'two_factor_recovery_login':'two_factor_login');
  await connection.commit();transaction=false;
  res.json({token:session.token,user:publicUser(user)});
 }catch(error){
  if(transaction){try{await connection.rollback()}catch(rollbackError){console.error('Authenticator login rollback failed:',rollbackError)}}
  return handleTwoFactorError(res,error,'Authenticator login verification failed','Could not verify the authenticator code.');
 }finally{
  if(connection)connection.release();
 }
}

app.post('/api/auth/2fa/verify',enforceSharedLoginIpLimit,twoFactorLimiter,completeTwoFactorLogin);
app.post('/api/auth/2fa/recovery',enforceSharedLoginIpLimit,twoFactorLimiter,completeTwoFactorLogin);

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
app.get('/api/tables',...staff,async(req,res)=>{
 const [rows]=await pool.query(`SELECT t.id,t.table_name,t.area,t.qr_token,t.active,s.id session_id,s.status session_status,s.started_at session_started_at,
 s.final_bill_requested_at,
 COALESCE(b.grand_total,0) grand_total,COALESCE(b.payment_status,'UNPAID') payment_status,
 (SELECT COUNT(*) FROM order_payment_requests opr
  WHERE opr.table_id=t.id AND opr.status IN ('PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING','LATE_PAYMENT_REVIEW')) pending_order_payments,
 (SELECT COUNT(*) FROM orders pending_order JOIN customer_sessions pending_session ON pending_session.id=pending_order.session_id
  WHERE pending_session.table_id=t.id AND pending_session.status<>'CLOSED' AND pending_order.status='NEW') new_orders,
 (SELECT COUNT(*) FROM orders accepted_order JOIN customer_sessions accepted_session ON accepted_session.id=accepted_order.session_id
  WHERE accepted_session.table_id=t.id AND accepted_session.status<>'CLOSED'
   AND accepted_order.status IN ('ACCEPTED','PREPARING','READY')) accepted_orders
 ,(SELECT COUNT(*) FROM orders table_order JOIN customer_sessions table_order_session ON table_order_session.id=table_order.session_id
  WHERE table_order_session.table_id=t.id AND table_order_session.status<>'CLOSED' AND table_order.status<>'CANCELLED') order_count,
 UNIX_TIMESTAMP(NOW(3))*1000 server_now_ms,
 timer_order.id timer_order_id,timer_order.status timer_order_status,
 timer_order.estimated_minutes timer_order_estimated_minutes,
 timer_order.estimated_seconds timer_order_estimated_seconds,
 timer_order.accepted_at timer_order_accepted_at,
 timer_order.estimated_ready_at timer_order_estimated_ready_at,
 timer_order.timer_paused_at timer_order_timer_paused_at,
 timer_order.total_paused_seconds timer_order_total_paused_seconds,
 UNIX_TIMESTAMP(timer_order.accepted_at)*1000 timer_order_accepted_at_ms,
 UNIX_TIMESTAMP(timer_order.estimated_ready_at)*1000 timer_order_estimated_ready_at_ms,
 UNIX_TIMESTAMP(timer_order.timer_paused_at)*1000 timer_order_timer_paused_at_ms
 FROM cafe_tables t LEFT JOIN customer_sessions s ON s.id=(
  SELECT current_session.id FROM customer_sessions current_session
  WHERE current_session.table_id=t.id AND current_session.status<>'CLOSED'
  ORDER BY current_session.started_at DESC,current_session.id DESC LIMIT 1
 )
 LEFT JOIN bills b ON b.session_id=s.id
 LEFT JOIN orders timer_order ON timer_order.id=(
  SELECT active_order.id FROM orders active_order
  JOIN customer_sessions active_order_session ON active_order_session.id=active_order.session_id
  WHERE active_order_session.table_id=t.id AND active_order_session.status<>'CLOSED'
   AND active_order.status IN ('ACCEPTED','PREPARING','READY')
  ORDER BY active_order.id DESC LIMIT 1
 )
 WHERE t.cafe_id=? AND t.active=1 ORDER BY t.id`,[req.user.cafe_id]);
 for(const row of rows){
  row.server_now_ms=Number(row.server_now_ms||0);
  row.order_count=Number(row.order_count||0);
  row.timer_order_id=row.timer_order_id?Number(row.timer_order_id):null;
  if(row.timer_order_id){
   row.timer_order={
    id:row.timer_order_id,status:row.timer_order_status,
    estimated_minutes:row.timer_order_estimated_minutes===null?null:Number(row.timer_order_estimated_minutes),
    estimated_seconds:Number(row.timer_order_estimated_seconds||0),
    accepted_at_ms:Number(row.timer_order_accepted_at_ms||0),
    estimated_ready_at_ms:Number(row.timer_order_estimated_ready_at_ms||0),
    timer_paused_at_ms:Number(row.timer_order_timer_paused_at_ms||0),
    timer_paused:Boolean(row.timer_order_timer_paused_at_ms),
    total_paused_seconds:Number(row.timer_order_total_paused_seconds||0),
    server_now_ms:row.server_now_ms
   };
   Object.assign(row.timer_order,computeOrderProgress(row.timer_order,row.server_now_ms,orderProgressMilestones));
  }
 }
 res.json(rows);
});
app.post('/api/tables',...staff,async(req,res)=>{
 const name=String(req.body.table_name||'').trim(),area=String(req.body.area||'INDOOR').trim().toUpperCase();
 if(!name||name.length>60)return res.status(400).json({error:'Table name is required and must be 60 characters or fewer'});
 if(!['INDOOR','OUTDOOR'].includes(area))return res.status(400).json({error:'Choose Indoor or Outdoor for the table location'});
 try {const token=crypto.randomBytes(24).toString('hex');const [r]=await pool.query('INSERT INTO cafe_tables(cafe_id,table_name,area,qr_token) VALUES(?,?,?,?)',[req.user.cafe_id,name,area,token]);res.status(201).json({id:r.insertId,table_name:name,area,qr_token:token});}
 catch(e){if(e.code==='ER_DUP_ENTRY')return res.status(409).json({error:'A table with that name already exists'});console.error('Table creation failed:',e);return res.status(500).json({error:'Could not create table'});}
});
app.patch('/api/tables/:id',...admin,async(req,res)=>{
 const tableId=Number(req.params.id),name=String(req.body?.table_name||'').trim();
 if(!Number.isSafeInteger(tableId)||tableId<1)return res.status(400).json({error:'Invalid table ID'});
 if(!name||name.length>60)return res.status(400).json({error:'Table name is required and must be 60 characters or fewer'});
 try{
  const [updated]=await pool.query(
   'UPDATE cafe_tables SET table_name=? WHERE id=? AND cafe_id=? AND active=1',
   [name,tableId,req.user.cafe_id]
  );
  if(!updated.affectedRows){
   const [[existing]]=await pool.query('SELECT id FROM cafe_tables WHERE id=? AND cafe_id=? AND active=1',[tableId,req.user.cafe_id]);
   if(!existing)return res.status(404).json({error:'Table not found'});
  }
  res.json({ok:true,table_name:name});
 }catch(error){
  if(error.code==='ER_DUP_ENTRY')return res.status(409).json({error:'A table with that name already exists'});
  console.error('Table rename failed:',error);
  res.status(500).json({error:'Could not rename this table'});
 }
});
app.delete('/api/tables/:id',...admin,async(req,res)=>{
 const tableId=Number(req.params.id);
 if(!Number.isSafeInteger(tableId)||tableId<1)return res.status(400).json({error:'Invalid table ID'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();transaction=true;
  const [[table]]=await conn.query(
   'SELECT id FROM cafe_tables WHERE id=? AND cafe_id=? AND active=1 FOR UPDATE',
   [tableId,req.user.cafe_id]
  );
  if(!table){await conn.rollback();transaction=false;return res.status(404).json({error:'Table not found'});}
  const [[work]]=await conn.query(
   `SELECT
    (SELECT COUNT(*) FROM customer_sessions WHERE table_id=? AND status<>'CLOSED') active_sessions,
    (SELECT COUNT(*) FROM orders o JOIN customer_sessions s ON s.id=o.session_id
     WHERE s.table_id=? AND s.status<>'CLOSED' AND o.status IN ('NEW','ACCEPTED','PREPARING','READY')) active_orders,
    (SELECT COUNT(*) FROM order_payment_requests opr
     WHERE opr.table_id=?
      AND opr.status IN ('PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING','LATE_PAYMENT_REVIEW')) pending_order_payments,
    (SELECT COUNT(*) FROM payment_requests pr JOIN customer_sessions s ON s.id=pr.session_id
     WHERE s.table_id=? AND s.status<>'CLOSED'
      AND pr.status IN ('AWAITING_METHOD','REQUESTED','PROOF_UPLOADED')) pending_final_payments,
    (SELECT COUNT(*) FROM bills b JOIN customer_sessions s ON s.id=b.session_id
     LEFT JOIN (SELECT bill_id,SUM(amount) credit FROM customer_ledger WHERE entry_type='BILL' GROUP BY bill_id) khata
      ON khata.bill_id=b.id
     WHERE s.table_id=? AND GREATEST(b.amount_due-COALESCE(khata.credit,0),0)>0) outstanding_bills`,
   [tableId,tableId,tableId,tableId,tableId]
  );
  if(Number(work.active_sessions)||Number(work.active_orders)||Number(work.pending_order_payments)
    ||Number(work.pending_final_payments)||Number(work.outstanding_bills)){
   await conn.rollback();transaction=false;
   const reasons=[];
   if(Number(work.active_sessions))reasons.push('an active session');
   if(Number(work.active_orders))reasons.push(`${work.active_orders} unresolved order(s)`);
   if(Number(work.pending_order_payments))reasons.push(`${work.pending_order_payments} pending order payment(s)`);
   if(Number(work.pending_final_payments))reasons.push(`${work.pending_final_payments} pending final payment(s)`);
   if(Number(work.outstanding_bills))reasons.push('an outstanding balance');
   return res.status(409).json({error:`This table cannot be archived while it has ${reasons.join(', ')}.`});
  }
  await conn.query('UPDATE cafe_tables SET active=0 WHERE id=? AND cafe_id=?',[tableId,req.user.cafe_id]);
  await conn.commit();transaction=false;
  res.json({ok:true,archived:true});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Table archive rollback failed:',rollbackError)}}
  console.error('Table archive failed:',error);
  res.status(500).json({error:'Could not archive this table'});
 }finally{conn.release();}
});
app.get('/api/tables/:id/qr',...staff,async(req,res)=>{
 const [r]=await pool.query('SELECT qr_token FROM cafe_tables WHERE id=? AND active=1',[req.params.id]);
 if(!r.length)return res.status(404).json({error:'Table not found'});
 const base=(process.env.PUBLIC_BASE_URL||'http://localhost:5173').replace(/\/$/,'');
 const url=`${base}/customer/${r[0].qr_token}`;
 res.json({url,qr:await QRCode.toDataURL(url,{width:420,margin:2})});
});

// Public menu & table QR. A session is created only after an order is confirmed.
app.get('/api/customer/:token',async(req,res)=>{
 const conn=await pool.getConnection();
 try{
  await conn.beginTransaction();
  const [t]=await conn.query('SELECT id,table_name,area,cafe_id FROM cafe_tables WHERE qr_token=? AND active=1 FOR UPDATE',[req.params.token]);
  if(!t.length){await conn.rollback();return res.status(404).json({error:'Invalid table QR'});}
  const [sessions]=await conn.query(
   `SELECT s.* FROM customer_sessions s
    WHERE s.table_id=? AND s.status<>'CLOSED'
     AND (
      s.final_bill_requested_at IS NOT NULL
      OR EXISTS(SELECT 1 FROM orders o WHERE o.session_id=s.id)
      OR EXISTS(SELECT 1 FROM order_payment_requests p WHERE p.session_id=s.id
       AND p.status IN ('PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING'))
      OR EXISTS(SELECT 1 FROM bills b WHERE b.session_id=s.id AND (b.paid_amount>0 OR b.customer_id IS NOT NULL))
     )
    ORDER BY s.started_at DESC,s.id DESC LIMIT 1 FOR UPDATE`,
   [t[0].id]
  );
  const session=sessions[0]||null;
  if(typeof session?.final_bill_snapshot==='string')session.final_bill_snapshot=JSON.parse(session.final_bill_snapshot);
  await conn.commit();
  const clientToken=String(req.query.client_token||'');
  const [itemResult,billResult,upiConfig,requestResult,billingConfigResult,checkoutPaymentResult]=await Promise.all([
   pool.query(`SELECT m.id,m.name,m.description,m.price,m.image_url,c.name category
    FROM menu_items m LEFT JOIN menu_categories c ON c.id=m.category_id WHERE m.available=1 ORDER BY c.name,m.name`),
   session
    ?pool.query('SELECT * FROM bills WHERE session_id=?',[session.id])
    :Promise.resolve([[]]),
   getCafeUpiConfig(pool,t[0].cafe_id),
   session
    ?pool.query('SELECT * FROM payment_requests WHERE session_id=?',[session.id])
    :Promise.resolve([[]]),
   pool.query('SELECT config FROM billing_config_versions WHERE cafe_id=? ORDER BY version_number DESC LIMIT 1',[t[0].cafe_id]),
   /^[0-9a-f-]{36}$/i.test(clientToken)
    ?pool.query(
      `SELECT * FROM order_payment_requests WHERE table_id=? AND client_token=?
       ORDER BY created_at DESC,id DESC LIMIT 1`,
      [t[0].id,clientToken]
     )
    :Promise.resolve([[]])
  ]);
  const [items]=itemResult,[billRows]=billResult,[requestRows]=requestResult,[billingConfigRows]=billingConfigResult,[checkoutPaymentRows]=checkoutPaymentResult;
  const bill=billRows[0]||{
   id:null,cafe_id:Number(t[0].cafe_id),session_id:null,subtotal:0,tax_amount:0,discount:0,
   grand_total:0,payment_status:'UNPAID',payment_method:null,paid_amount:0,amount_due:0,paid_at:null
  };
  const request=requestRows[0]||null;
  const billingConfigRow=billingConfigRows[0];
  const billingConfig=billingConfigRow
   ?typeof billingConfigRow.config==='string'?JSON.parse(billingConfigRow.config):billingConfigRow.config
   :{};
  const [paymentTotalRows]=session?await pool.query(
   `SELECT
    COALESCE(SUM(CASE WHEN method='CASH' AND payment_type IN ('ORDER','SESSION') THEN amount ELSE 0 END),0) cash_received,
    COALESCE(SUM(CASE WHEN method='UPI' AND payment_type IN ('ORDER','SESSION') THEN amount ELSE 0 END),0) upi_verified
    FROM payments WHERE session_id=?`,
   [session.id]
  ): [[{cash_received:0,upi_verified:0}]];
  const paymentTotals=paymentTotalRows[0];
  const [khataCreditRows]=session?await pool.query(
   `SELECT COALESCE(SUM(amount),0) amount FROM customer_ledger
    WHERE cafe_id=? AND bill_id=? AND entry_type='BILL'`,
   [t[0].cafe_id,bill.id]
  ): [[{amount:0}]];
  const khataCredit=khataCreditRows[0];
  const upiConfigured=upiConfig.upi_enabled&&validUpiVpa(upiConfig.upi_id);
  let paymentRequest=null,upiLink=null,upiQr=null;
  if(request){
   paymentRequest={id:request.id,method:request.method,status:request.status,reference:request.reference,customer_reference:request.customer_reference};
   if(request.method==='UPI'&&['REQUESTED','PROOF_UPLOADED'].includes(request.status)&&upiConfigured){
    try{
     const uri=createUpiLink(request.reference,bill.amount_due,t[0].table_name,upiConfig);
     if(upiConfig.app_enabled)upiLink=uri;
     if(upiConfig.qr_enabled)upiQr=await QRCode.toDataURL(uri,{width:260,margin:1});
    }
    catch(error){console.error('UPI payment instructions unavailable:',error.message);}
   }
  }
  const checkoutPayment=checkoutPaymentRows[0]||null;
  let checkoutUpiLink=null,checkoutUpiQr=null;
  if(checkoutPayment?.method==='UPI'&&['PENDING','SUBMITTED','VERIFYING'].includes(checkoutPayment.status)&&upiConfigured){
   const uri=createUpiLink(checkoutPayment.reference,checkoutPayment.amount,t[0].table_name,upiConfig);
   if(upiConfig.app_enabled)checkoutUpiLink=uri;
   if(upiConfig.qr_enabled)checkoutUpiQr=await QRCode.toDataURL(uri,{width:360,margin:2,errorCorrectionLevel:'H'});
  }
  let checkoutSavedBill=null;
  if(checkoutPayment?.checkout_id){
   const [[saved]]=await pool.query(
    'SELECT snapshot FROM billing_order_snapshots WHERE checkout_id=? LIMIT 1',
    [checkoutPayment.checkout_id]
   );
   if(saved)checkoutSavedBill=typeof saved.snapshot==='string'?JSON.parse(saved.snapshot):saved.snapshot;
  }
  const customerSession=session?{
   id:Number(session.id),
   code:session.session_code,
   status:session.status,
   started_at:session.started_at,
   final_bill_requested_at:session.final_bill_requested_at,
   closure_source:session.closure_source,
   closure_reason:session.closure_reason,
   final_bill_snapshot:session.final_bill_snapshot,
   payment_summary:{
    cash_received:Number(paymentTotals.cash_received||0),
    upi_verified:Number(paymentTotals.upi_verified||0),
    khata_credit:Number(khataCredit.amount||0),
    outstanding_balance:Number(bill.amount_due||0)
   }
  }:{
   id:null,code:null,status:'CHECKOUT',started_at:null,final_bill_requested_at:null,
   closure_source:null,closure_reason:null,final_bill_snapshot:null,
   pending_orders:0,pending_order_payments:0,pending_payment_requests:0,
   payment_summary:{cash_received:0,upi_verified:0,khata_credit:0,outstanding_balance:0}
  };
  res.json({table:t[0],session:customerSession,menu:items,bill,
   payment_request:paymentRequest,upi_enabled:upiConfig.upi_enabled,upi_configured:upiConfigured,upi_link:upiLink,upi_qr:upiQr,
   upi_payee_name:upiConfig.payee_name,upi_qr_enabled:upiConfig.qr_enabled,upi_app_enabled:upiConfig.app_enabled,
   upi_dynamic_amount:upiConfig.dynamic_amount,cash_enabled:upiConfig.cash_enabled,
   khata_enabled:billingConfig.khata_enabled!==false,
   order_payment_request:checkoutPayment?{
    id:Number(checkoutPayment.id),checkout_id:checkoutPayment.checkout_id,
    client_request_id:checkoutPayment.client_request_id,method:checkoutPayment.method,
    status:checkoutPayment.status,amount:Number(checkoutPayment.amount),reference:checkoutPayment.reference,
    customer_reference:checkoutPayment.customer_reference,items:parseOrderPaymentItems(checkoutPayment.items),
    order_number:checkoutPayment.order_number,order_id:checkoutPayment.order_id?Number(checkoutPayment.order_id):null,
    rejection_reason:checkoutPayment.rejection_reason,saved_bill:checkoutSavedBill,
    upi_link:checkoutUpiLink,upi_qr:checkoutUpiQr,upi_id:checkoutPayment.method==='UPI'?upiConfig.upi_id:null,
    payee_name:checkoutPayment.method==='UPI'?upiConfig.payee_name:null,automatic_verification:false
   }:null});
 }catch(e){try{await conn.rollback()}catch(rollbackError){console.error('Customer menu rollback failed:',rollbackError)}console.error('Customer menu failed:',e);res.status(500).json({error:'Could not open menu'});}finally{conn.release();}
});
app.post('/api/customer/:token/orders',async(req,res)=>{
 res.status(409).json({error:'Orders are created only after the cafe verifies payment. Start checkout from the cart.'});
});
app.post('/api/customer/:token/billing/quote',async(req,res)=>{
 const items=Array.isArray(req.body?.items)?req.body.items:[];
 if(!items.length)return res.status(400).json({error:'Add at least one item'});
 const conn=await pool.getConnection();
 try{
  await conn.beginTransaction();
  const [[table]]=await conn.query('SELECT id,cafe_id FROM cafe_tables WHERE qr_token=? AND active=1 FOR UPDATE',[req.params.token]);
  if(!table){await conn.rollback();return res.status(404).json({error:'Invalid table QR'});}
  const ids=[...new Set(items.map(item=>Number(item.menu_item_id)).filter(Number.isSafeInteger))];
  if(ids.length!==items.length){
   await conn.rollback();
   return res.status(400).json({error:'Cart items are invalid'});
  }
  const [rows]=await conn.query(
   `SELECT mi.id,mi.name,mi.price,mi.category_id FROM menu_items mi
    WHERE mi.available=1 AND mi.id IN (${ids.map(()=>'?').join(',')})`,
   ids
  );
  if(rows.length!==ids.length){await conn.rollback();return res.status(409).json({error:'One or more cart items are no longer available'});}
  const [[latest]]=await conn.query('SELECT id,config FROM billing_config_versions WHERE cafe_id=? ORDER BY version_number DESC LIMIT 1',[table.cafe_id]);
  const config=latest?typeof latest.config==='string'?JSON.parse(latest.config):latest.config:{};
  const normalized=items.map(item=>{
   const product=rows.find(row=>Number(row.id)===Number(item.menu_item_id));
   const quantity=Number(item.quantity);
   if(!Number.isSafeInteger(quantity)||quantity<1||quantity>50)throw new Error('Invalid cart quantity');
   return {menu_item_id:product.id,name:product.name,category_id:product.category_id,quantity,unit_price:Number(product.price).toFixed(2)};
  });
  const bill=calculateBill({
   items:normalized,
   taxRules:resolveMappedTaxRules(config),
   discountRules:(config.discounts||[]).filter(rule=>rule.active!==false),
   defaultTaxRateBps:0,
   taxInclusive:Boolean(config.tax_inclusive),
   discountBeforeTax:config.discount_before_tax!==false,
   roundingMethod:config.rounding_method||'NONE'
  });
  await conn.commit();
  res.json({
   quote:true,
   config_version_id:latest?Number(latest.id):null,
   subtotal_paise:bill.subtotal_paise,
   discount_paise:bill.discount_paise,
   taxable_paise:bill.taxable_paise,
   tax_components:bill.tax_components,
   additional_charges_paise:bill.additional_charges_paise||0,
   rounding_paise:bill.rounding_paise,
   grand_total_paise:bill.grand_total_paise,
   grand_total:paiseToDecimal(bill.grand_total_paise),
   items:bill.items,
   invoice_config:{
    cafe_name:config.cafe_name||'The Elevene 11 Cafe',
    billing_address:config.billing_address||'',
    gstin:config.gstin||'',
    phone:config.phone||config.mobile||'',
    currency:config.currency||'INR',
    bill_footer:config.bill_footer||'Thank you for visiting!',
    invoice_notes:config.invoice_notes||''
   }
  });
 }catch(error){
  await conn.rollback().catch(()=>{});
  res.status(error.message==='Invalid cart quantity'?400:500).json({error:error.message==='Invalid cart quantity'?error.message:'Could not calculate billing quote'});
 }finally{conn.release();}
});
app.post('/api/customer/:token/order-payment-requests',async(req,res)=>{
 const {items,session_code,client_token,client_request_id,checkout_id}=req.body;
 const method=String(req.body?.method||'').toUpperCase();
 if(!Array.isArray(items)||!items.length)return res.status(400).json({error:'Add at least one item'});
 if(!['CASH','UPI','KHATA'].includes(method))return res.status(400).json({error:'Choose cash, UPI or Khata payment'});
 if(!/^[0-9a-f-]{36}$/i.test(String(client_token||'')))return res.status(400).json({error:'Customer device token is required'});
 if(!/^[0-9a-f-]{36}$/i.test(String(client_request_id||'')))return res.status(400).json({error:'A unique payment request ID is required'});
 if(!/^[0-9a-f-]{36}$/i.test(String(checkout_id||'')))return res.status(400).json({error:'A unique checkout ID is required'});
 const normalizedItems=[];
 const seenItemIds=new Set();
 for(const item of items){
  const menuItemId=Number(item?.menu_item_id),quantity=Number(item?.quantity);
  if(!Number.isSafeInteger(menuItemId)||menuItemId<1||!Number.isSafeInteger(quantity)||quantity<1||quantity>50||seenItemIds.has(menuItemId)){
   return res.status(400).json({error:'Cart items or quantities are invalid'});
  }
  seenItemIds.add(menuItemId);
  normalizedItems.push({menu_item_id:menuItemId,quantity});
 }
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();transaction=true;
  const [[table]]=await conn.query(
   'SELECT id,table_name,cafe_id FROM cafe_tables WHERE qr_token=? AND active=1 FOR UPDATE',
   [req.params.token]
  );
  if(!table){await conn.rollback();transaction=false;return res.status(404).json({error:'Invalid table QR'});}
  const [[closingSession]]=await conn.query(
   "SELECT id FROM customer_sessions WHERE table_id=? AND status<>'CLOSED' AND final_bill_requested_at IS NOT NULL LIMIT 1 FOR UPDATE",
   [table.id]
  );
  if(closingSession){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'This table session has requested its final bill and is not accepting new orders'});
  }
  let session=null;
  if(session_code){
   const [[currentSession]]=await conn.query(
    'SELECT id,status,final_bill_requested_at FROM customer_sessions WHERE table_id=? AND session_code=? FOR UPDATE',
    [table.id,session_code]
   );
   session=currentSession||null;
  }else{
   const [[currentSession]]=await conn.query(
    `SELECT s.id,s.status,s.final_bill_requested_at FROM customer_sessions s
     WHERE s.table_id=? AND s.status='ACTIVE' AND s.final_bill_requested_at IS NULL
      AND (
       EXISTS(SELECT 1 FROM orders o WHERE o.session_id=s.id)
       OR EXISTS(SELECT 1 FROM order_payment_requests p WHERE p.session_id=s.id
        AND p.status IN ('PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING'))
       OR EXISTS(SELECT 1 FROM bills b WHERE b.session_id=s.id AND (b.paid_amount>0 OR b.customer_id IS NOT NULL))
      )
     ORDER BY s.started_at DESC,s.id DESC LIMIT 1 FOR UPDATE`,
    [table.id]
   );
   session=currentSession||null;
  }
  if(session&&(session.status!=='ACTIVE'||session.final_bill_requested_at)){
   await conn.rollback();transaction=false;return res.status(409).json({error:'This table session is not accepting orders'});
  }
  const config=await getCafeUpiConfig(conn,table.cafe_id);
  if(method==='CASH'&&!config.cash_enabled){
   await conn.rollback();transaction=false;return res.status(409).json({error:'Cash payments are disabled by the cafe'});
  }
  if(method==='UPI'&&(!config.upi_enabled||!validUpiVpa(config.upi_id)||(!config.qr_enabled&&!config.app_enabled))){
   await conn.rollback();transaction=false;return res.status(409).json({error:'UPI is not currently configured by the cafe'});
  }
  const [[billingLatest]]=await conn.query(
   'SELECT id,config FROM billing_config_versions WHERE cafe_id=? ORDER BY version_number DESC LIMIT 1',
   [table.cafe_id]
  );
  const billingConfig=billingLatest
   ?typeof billingLatest.config==='string'?JSON.parse(billingLatest.config):billingLatest.config
   :{};
  if(method==='KHATA'&&billingConfig.khata_enabled===false){
   await conn.rollback();transaction=false;return res.status(409).json({error:'Khata credit is disabled by the cafe'});
  }
  const ids=normalizedItems.map(item=>item.menu_item_id);
  const [menu]=await conn.query(
   `SELECT mi.id,mi.name,mi.price,mi.category_id,mc.name category_name
    FROM menu_items mi LEFT JOIN menu_categories mc ON mc.id=mi.category_id
    WHERE mi.available=1 AND mi.id IN (${ids.map(()=>'?').join(',')})`,
   ids
  );
  if(menu.length!==ids.length){
   await conn.rollback();transaction=false;return res.status(409).json({error:'One or more cart items are no longer available'});
  }
  const snapshot=normalizedItems.map(item=>{
   const product=menu.find(row=>Number(row.id)===item.menu_item_id);
   const unitPrice=money(product.price);
   return {
    menu_item_id:item.menu_item_id,
    item_name:String(product.name),
    category_name:product.category_name||null,
    unit_price:unitPrice,
    quantity:item.quantity,
    line_total:money(unitPrice*item.quantity)
   };
  });
  const billingItems=snapshot.map(item=>({...item,category_id:menu.find(row=>Number(row.id)===item.menu_item_id)?.category_id??null,unit_price:item.unit_price.toFixed(2)}));
  let billingBill=calculateBill({
   items:billingItems,
   taxRules:resolveMappedTaxRules(billingConfig),
   discountRules:(billingConfig.discounts||[]).filter(rule=>rule.active!==false),
   defaultTaxRateBps:0,
   taxInclusive:Boolean(billingConfig.tax_inclusive),
   discountBeforeTax:billingConfig.discount_before_tax!==false,
   roundingMethod:billingConfig.rounding_method||'NONE'
  });
  let amount=Number(paiseToDecimal(billingBill.grand_total_paise));
  if(amount<0){await conn.rollback();transaction=false;return res.status(400).json({error:'Order amount cannot be negative'});}
  if(!session){
   session=await createOrJoinSessionForConfirmedOrder(conn,table.id);
  }
  const requestHash=crypto.createHash('sha256').update(JSON.stringify({items:snapshot})).digest('hex');
  const [[requestById]]=await conn.query(
   'SELECT * FROM order_payment_requests WHERE client_request_id=? FOR UPDATE',
   [client_request_id]
  );
  let existing=requestById;
  if(!existing){
   const [[requestByCheckout]]=await conn.query(
    'SELECT * FROM order_payment_requests WHERE checkout_id=? FOR UPDATE',
    [checkout_id]
   );
   existing=requestByCheckout;
  }
  if(existing){
   let savedBillingSnapshot=existing.billing_snapshot;
   if(!savedBillingSnapshot){
    const [[legacySnapshot]]=await conn.query(
     'SELECT snapshot FROM billing_order_snapshots WHERE checkout_id=? LIMIT 1 FOR UPDATE',
     [checkout_id]
    );
    savedBillingSnapshot=legacySnapshot?.snapshot||null;
   }
   if(savedBillingSnapshot)billingBill=parseBillingSnapshot(savedBillingSnapshot);
   amount=Number(existing.amount);
  }
  let request=existing;
  let notification=null;
  let resolvedNotifications=[];
  let createdNew=false;
  let createdOrder=null;
  if(existing){
   if(Number(existing.table_id)!==Number(table.id)||existing.client_token!==client_token||existing.request_hash!==requestHash||(existing.checkout_id&&existing.checkout_id!==checkout_id)){
    await conn.rollback();transaction=false;return res.status(409).json({error:'This payment request ID was already used for a different cart'});
   }
   if(existing.request_hash!==requestHash){
    await conn.rollback();transaction=false;
    return res.status(409).json({error:'The saved checkout no longer matches this cart. Return to the menu and start a new checkout.'});
   }
   if(!existing.session_id){
    await conn.query('UPDATE order_payment_requests SET session_id=? WHERE id=?',[session.id,existing.id]);
    existing.session_id=session.id;
   }
   if(Number(existing.amount)===0&&!existing.order_id){
    await conn.query(
     "UPDATE order_payment_requests SET method=?,status='NO_PAYMENT_REQUIRED',billing_snapshot=?,submitted_at=NULL,customer_reference=NULL,verified_by=NULL,verified_at=NULL,rejection_reason=NULL WHERE id=?",
     [method,JSON.stringify(billingBill),existing.id]
    );
    [[request]]=await conn.query('SELECT * FROM order_payment_requests WHERE id=?',[existing.id]);
   }else if(existing.method!==method||['REJECTED','FAILED','CANCELLED','EXPIRED'].includes(existing.status)){
    const switched=await switchOrderPaymentRequest(conn,existing,method,table);
    if(switched.error){
     await conn.rollback();transaction=false;
     return res.status(409).json({
      error:switched.error,status:switched.status,
      confirmed:switched.confirmed||false,verifying:switched.verifying||false
     });
    }
    request=switched.request;
    notification=switched.notification;
    resolvedNotifications=switched.resolvedNotifications;
   }
   if(!request.billing_snapshot&&billingBill){
    await conn.query('UPDATE order_payment_requests SET billing_snapshot=? WHERE id=?',[JSON.stringify(billingBill),request.id]);
    request.billing_snapshot=billingBill;
   }
  }else{
   const reference=crypto.randomUUID();
   const orderNumber=`E11-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
   const requestStatus=amount===0?'NO_PAYMENT_REQUIRED':method==='CASH'?'CASH_PENDING':method==='KHATA'?'KHATA_PENDING':'PENDING';
   const [created]=await conn.query(
    `INSERT INTO order_payment_requests(cafe_id,table_id,session_id,checkout_id,client_token,client_request_id,request_hash,method,status,reference,amount,items,billing_snapshot,order_number,submitted_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,IF(?='CASH',NOW(),NULL))`,
    [table.cafe_id,table.id,session.id,checkout_id,client_token,client_request_id,requestHash,method,requestStatus,
     reference,amount,JSON.stringify(snapshot),JSON.stringify(billingBill),orderNumber,amount>0&&method==='CASH'?'CASH':'']
   );
   [[request]]=await conn.query('SELECT * FROM order_payment_requests WHERE id=?',[created.insertId]);
   createdNew=true;
   if(amount>0&&(method==='CASH'||method==='KHATA')){
    notification=await createStaffNotification(conn,{
     cafeId:Number(table.cafe_id),
     eventKey:`ORDER_PAYMENT:${created.insertId}:${reference}`,
     type:'ORDER_PAYMENT_REQUESTED',
     sessionId:session?Number(session.id):null,
     orderPaymentRequestId:Number(created.insertId),
     payload:{
      order_payment_request_id:Number(created.insertId),
      order_number:orderNumber,
      session_id:session?Number(session.id):null,
      table_name:table.table_name,
      method,
      payment_method:method,
      status:requestStatus,
      amount,
      total:amount,
      subtotal:paiseToDecimal(billingBill.subtotal_paise),
      discount:paiseToDecimal(billingBill.discount_paise),
      tax_amount:paiseToDecimal(billingBill.tax_components.reduce((sum,component)=>sum+Number(component.amount_paise||0),0)),
      grand_total:paiseToDecimal(billingBill.grand_total_paise),
      items:snapshot,
      requested_at:new Date().toISOString()
     }
    });
   }
  }
  if(!request.order_number){
   request.order_number=`E11-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
   await conn.query('UPDATE order_payment_requests SET order_number=? WHERE id=? AND order_number IS NULL',[request.order_number,request.id]);
  }
  if(Number(request.amount)===0&&request.status==='NO_PAYMENT_REQUIRED'&&!request.order_id){
   const confirmedSession=await createOrJoinSessionForConfirmedOrder(conn,table.id);
   request.session_id=confirmedSession.id;
   await conn.query('UPDATE order_payment_requests SET session_id=? WHERE id=?',[confirmedSession.id,request.id]);
   await conn.query(
    'INSERT INTO session_ordering_clients(session_id,client_token) VALUES(?,?) ON DUPLICATE KEY UPDATE id=id',
    [confirmedSession.id,request.client_token]
   );
   createdOrder=await createVerifiedOrder(conn,request,null);
   await conn.query(
    "UPDATE order_payment_requests SET order_id=?,status='NO_PAYMENT_REQUIRED' WHERE id=?",
    [createdOrder.orderId,request.id]
   );
   request.order_id=createdOrder.orderId;
   const orderItems=parseOrderPaymentItems(request.items);
   notification=await createStaffNotification(conn,{
    cafeId:Number(table.cafe_id),
    eventKey:`NEW_ORDER:${createdOrder.orderId}`,
    type:'NEW_ORDER',
    orderId:createdOrder.orderId,
    sessionId:Number(confirmedSession.id),
    payload:{
     order_id:createdOrder.orderId,
     order_number:createdOrder.orderNumber,
     slip_no:createdOrder.slipNo,
     session_id:Number(confirmedSession.id),
     table_name:table.table_name,
     status:'NEW',
     payment_status:'NO_PAYMENT_REQUIRED',
     amount:0,
     items:orderItems
    }
   });
   session=confirmedSession;
  }
  let upiLink=null,upiQr=null;
  if(request.method==='UPI'&&['PENDING','SUBMITTED','VERIFYING'].includes(request.status)){
   const uri=createUpiLink(request.reference,request.amount,table.table_name,config);
   if(config.app_enabled)upiLink=uri;
   if(config.qr_enabled)upiQr=await QRCode.toDataURL(uri,{width:360,margin:2,errorCorrectionLevel:'H'});
  }
  await conn.commit();transaction=false;
  publishStaffNotification(notification);
  publishNotificationChanges('notification:resolved',resolvedNotifications);
  if(createdOrder){
   publishOrderEvent('order:created',session.id,{
    order_id:createdOrder.orderId,
    session_id:Number(session.id),
    slip_no:createdOrder.slipNo,
    order_number:createdOrder.orderNumber,
    status:'NEW',
    payment_status:'NO_PAYMENT_REQUIRED'
   });
  }
  res.status(createdNew?201:200).json({
   id:Number(request.id),
   checkout_id:request.checkout_id,
   session_code:session?.session_code||null,
   client_request_id:request.client_request_id,
   saved_bill:{
    subtotal_paise:billingBill.subtotal_paise,
    discount_paise:billingBill.discount_paise,
    taxable_paise:billingBill.taxable_paise,
    tax_components:billingBill.tax_components,
    additional_charges_paise:billingBill.additional_charges_paise||0,
    rounding_paise:billingBill.rounding_paise,
    grand_total_paise:billingBill.grand_total_paise,
    grand_total:paiseToDecimal(billingBill.grand_total_paise),
    items:billingBill.items,
    invoice_config:{
     cafe_name:config.cafe_name||'The Elevene 11 Cafe',
     billing_address:config.billing_address||'',
     gstin:config.gstin||'',
     phone:config.phone||config.mobile||'',
     currency:config.currency||'INR',
     bill_footer:config.bill_footer||'Thank you for visiting!',
     invoice_notes:config.invoice_notes||''
    }
   },
   method:request.method,
   status:request.status,
   amount:Number(request.amount),
   order_number:request.order_number,
   reference:request.reference,
   customer_reference:request.customer_reference,
   items:typeof request.items==='string'?JSON.parse(request.items):request.items,
   order_id:request.order_id?Number(request.order_id):null,
   rejection_reason:request.rejection_reason,
   upi_id:request.method==='UPI'?config.upi_id:null,
   payee_name:request.method==='UPI'?config.payee_name:null,
   upi_link:upiLink,
   upi_qr:upiQr,
   automatic_verification:false
  });
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Order payment request rollback failed:',rollbackError)}}
  console.error('Order payment request failed:',error);
  if(error.code==='ER_DUP_ENTRY')return res.status(409).json({error:'This order payment request was already submitted'});
  res.status(500).json({error:'Could not start payment for this order'});
 }finally{conn.release();}
});
app.post('/api/customer/:token/order-payment-requests/:id/switch-method',async(req,res)=>{
 const requestId=Number(req.params.id);
 const method=String(req.body?.method||'').toUpperCase();
 const sessionCode=String(req.body?.session_code||'');
 const clientToken=String(req.body?.client_token||'');
 if(!Number.isSafeInteger(requestId)||requestId<1)return res.status(400).json({error:'Invalid payment request ID'});
 if(!['CASH','UPI','KHATA'].includes(method))return res.status(400).json({error:'Choose cash, UPI or Khata payment'});
 if((sessionCode&&!/^[0-9a-f-]{36}$/i.test(sessionCode))||!/^[0-9a-f-]{36}$/i.test(clientToken)){
  return res.status(400).json({error:'A valid customer device is required'});
 }
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();transaction=true;
  const [[request]]=await conn.query(
   `SELECT p.*,s.status session_status,s.final_bill_requested_at,s.session_code,
    t.table_name,t.qr_token,t.cafe_id
    FROM order_payment_requests p
    LEFT JOIN customer_sessions s ON s.id=p.session_id
    JOIN cafe_tables t ON t.id=p.table_id
    WHERE p.id=? AND p.client_token=? AND (? IS NULL OR s.session_code=?) AND t.qr_token=? AND t.active=1
    FOR UPDATE`,
   [requestId,clientToken,sessionCode||null,sessionCode||null,req.params.token]
  );
  if(!request){await conn.rollback();transaction=false;return res.status(404).json({error:'Payment request not found for this table session'});}
  if(request.session_id&&(request.session_status!=='ACTIVE'||request.final_bill_requested_at)){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'This table session is no longer accepting payment changes'});
  }
  if(request.status==='NO_PAYMENT_REQUIRED'){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'No payment is required for this order.',code:'NO_PAYMENT_REQUIRED'});
  }
  const config=await getCafeUpiConfig(conn,request.cafe_id);
  if(method==='CASH'&&!config.cash_enabled){
   await conn.rollback();transaction=false;return res.status(409).json({error:'Cash payments are disabled by the cafe'});
  }
  if(method==='UPI'&&(!config.upi_enabled||!validUpiVpa(config.upi_id)||(!config.qr_enabled&&!config.app_enabled))){
   await conn.rollback();transaction=false;return res.status(409).json({error:'UPI is not currently configured by the cafe'});
  }
  if(method==='KHATA'){
   const [[billingLatest]]=await conn.query(
    'SELECT config FROM billing_config_versions WHERE cafe_id=? ORDER BY version_number DESC LIMIT 1',
    [request.cafe_id]
   );
   const billingConfig=billingLatest
    ?typeof billingLatest.config==='string'?JSON.parse(billingLatest.config):billingLatest.config
    :{};
   if(billingConfig.khata_enabled===false){
    await conn.rollback();transaction=false;return res.status(409).json({error:'Khata credit is disabled by the cafe'});
   }
  }
  const switched=await switchOrderPaymentRequest(conn,request,method,request);
  if(switched.error){
   await conn.rollback();transaction=false;
   return res.status(409).json({
    error:switched.error,status:switched.status,
    confirmed:switched.confirmed||false,verifying:switched.verifying||false
   });
  }
  const current=switched.request;
  const [history]=await conn.query(
   `SELECT previous_method,next_method,previous_status,previous_reference,
    previous_customer_reference,change_reason,created_at
    FROM order_payment_method_history WHERE order_payment_request_id=?
    ORDER BY created_at,id`,
   [requestId]
  );
  let upiLink=null,upiQr=null;
  if(current.method==='UPI'&&['PENDING','SUBMITTED','VERIFYING'].includes(current.status)){
   const uri=createUpiLink(current.reference,current.amount,request.table_name,config);
   if(config.app_enabled)upiLink=uri;
   if(config.qr_enabled)upiQr=await QRCode.toDataURL(uri,{width:360,margin:2,errorCorrectionLevel:'H'});
  }
  await conn.commit();transaction=false;
  publishNotificationChanges('notification:resolved',switched.resolvedNotifications||[]);
  publishStaffNotification(switched.notification);
  res.json({
   id:Number(current.id),
   checkout_id:current.checkout_id,
   session_code:current.session_code||null,
   client_request_id:current.client_request_id,
   method:current.method,
   status:current.status,
   amount:Number(current.amount),
   order_number:current.order_number,
   reference:current.reference,
   customer_reference:current.customer_reference,
   items:parseOrderPaymentItems(current.items),
   order_id:current.order_id?Number(current.order_id):null,
   rejection_reason:current.rejection_reason,
   method_history:history,
   upi_id:current.method==='UPI'?config.upi_id:null,
   payee_name:current.method==='UPI'?config.payee_name:null,
   upi_link:upiLink,
   upi_qr:upiQr,
   changed:switched.changed,
   automatic_verification:false
  });
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Payment method switch rollback failed:',rollbackError)}}
  console.error('Customer payment method switch failed:',error);
  res.status(500).json({error:'Could not safely switch the payment method'});
 }finally{conn.release();}
});
app.get('/api/customer/order-payments/:id/status',async(req,res)=>{
 const requestId=Number(req.params.id);
 const sessionCode=String(req.query.session_code||'');
 const checkoutId=String(req.query.checkout_id||'');
 const clientToken=String(req.query.client_token||'');
 if(!Number.isSafeInteger(requestId)||requestId<1||!/^[0-9a-f-]{36}$/i.test(clientToken)
  ||(sessionCode&&!/^[0-9a-f-]{36}$/i.test(sessionCode))
  ||(checkoutId&&!/^[0-9a-f-]{36}$/i.test(checkoutId))
  ||(!sessionCode&&!checkoutId)){
  return res.status(400).json({error:'A valid payment attempt and checkout are required'});
 }
 const [[request]]=await pool.query(
  `SELECT p.id,p.checkout_id,p.method,p.status,p.amount,p.reference,p.customer_reference,p.order_id,p.rejection_reason,
   s.session_code,s.id session_id,o.status order_status
   FROM order_payment_requests p
   LEFT JOIN customer_sessions s ON s.id=p.session_id
   LEFT JOIN orders o ON o.id=p.order_id
   WHERE p.id=? AND p.client_token=? AND (? IS NULL OR p.checkout_id=?) AND (? IS NULL OR s.session_code=?)`,
  [requestId,clientToken,checkoutId||null,checkoutId||null,sessionCode||null,sessionCode||null]
 );
 if(!request)return res.status(404).json({error:'Payment attempt not found'});
 const confirmed=['VERIFIED','RECEIVED','KHATA_APPROVED','NO_PAYMENT_REQUIRED'].includes(request.status)||Boolean(request.order_id);
 const uncertain=['SUBMITTED','VERIFYING'].includes(request.status);
 res.json({
  id:Number(request.id),
  checkout_id:request.checkout_id,
  session_code:request.session_code||null,
  session_id:request.session_id?Number(request.session_id):null,
  method:request.method,
  payment_status:request.status,
  status:confirmed?'CONFIRMED':request.status,
  confirmed,
  uncertain,
  cancellable:['PENDING','FAILED','REJECTED','CANCELLED'].includes(request.status),
  amount:Number(request.amount),
  order_id:request.order_id?Number(request.order_id):null,
  order_status:request.order_status||null,
  rejection_reason:request.rejection_reason
 });
});

app.post('/api/customer/order-payments/:id/cancel',async(req,res)=>{
 const requestId=Number(req.params.id);
 const sessionCode=String(req.body?.session_code||'');
 const checkoutId=String(req.body?.checkout_id||'');
 const clientToken=String(req.body?.client_token||'');
 if(!Number.isSafeInteger(requestId)||requestId<1||!/^[0-9a-f-]{36}$/i.test(clientToken)
  ||(sessionCode&&!/^[0-9a-f-]{36}$/i.test(sessionCode))
  ||(checkoutId&&!/^[0-9a-f-]{36}$/i.test(checkoutId))
  ||(!sessionCode&&!checkoutId)){
  return res.status(400).json({error:'A valid payment attempt and checkout are required'});
 }
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();transaction=true;
  const [[request]]=await conn.query(
   `SELECT p.*,s.status session_status,s.final_bill_requested_at
    FROM order_payment_requests p LEFT JOIN customer_sessions s ON s.id=p.session_id
    WHERE p.id=? AND p.client_token=? AND (? IS NULL OR p.checkout_id=?)
     AND (? IS NULL OR s.session_code=?) FOR UPDATE`,
   [requestId,clientToken,checkoutId||null,checkoutId||null,sessionCode||null,sessionCode||null]
  );
  if(!request){await conn.rollback();transaction=false;return res.status(404).json({error:'Payment attempt not found'});}
  if(['VERIFIED','RECEIVED','KHATA_APPROVED','NO_PAYMENT_REQUIRED'].includes(request.status)||request.order_id){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'This UPI payment was already confirmed and cannot be cancelled.',confirmed:true,status:'CONFIRMED'});
  }
  if(['SUBMITTED','VERIFYING'].includes(request.status)){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'Payment status is uncertain. Check the UPI/bank status before switching methods.',uncertain:true,status:request.status});
  }
  if(request.method!=='UPI'){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'Only an unresolved UPI payment attempt can be cancelled.',status:request.status});
  }
  if(request.status==='CANCELLED'){
   await conn.commit();transaction=false;
   return res.json({ok:true,status:'CANCELLED',cancellable:true,confirmed:false,uncertain:false,reference:request.reference});
  }
  if(!['PENDING','FAILED','REJECTED'].includes(request.status)){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'Payment status could not be reconciled safely.',uncertain:true,status:request.status});
  }
  await conn.query(
   "UPDATE order_payment_requests SET status='CANCELLED',cancelled_at=NOW(),rejection_reason='Cancelled by customer' WHERE id=?",
   [request.id]
  );
  const resolved=await resolveStaffNotifications(conn,{
   cafeId:Number(request.cafe_id),
   orderPaymentRequestId:Number(request.id),
   types:['ORDER_PAYMENT_REQUESTED']
  });
  await conn.commit();transaction=false;
  publishNotificationChanges('notification:resolved',resolved);
  res.json({ok:true,status:'CANCELLED',cancellable:true,confirmed:false,uncertain:false,reference:request.reference});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('UPI cancellation rollback failed:',rollbackError)}}
  console.error('UPI cancellation failed:',error);
  res.status(500).json({error:'Could not reconcile and cancel this UPI payment attempt'});
 }finally{conn.release();}
});

app.post('/api/customer/order-payments/:id/submit',upiReferenceLimiter,parsePaymentProof,async(req,res)=>{
 const requestId=Number(req.params.id);
 const sessionCode=String(req.body?.session_code||'');
 const checkoutId=String(req.body?.checkout_id||'');
 const clientToken=String(req.body?.client_token||'');
 const customerReference=String(req.body?.customer_reference||'').trim();
 if(!req.file&&!customerReference){
  return res.status(400).json({error:'Enter the UPI transaction reference'});
 }
 if(!Number.isSafeInteger(requestId)||requestId<1||!/^[0-9a-f-]{36}$/i.test(clientToken)
  ||(sessionCode&&!/^[0-9a-f-]{36}$/i.test(sessionCode))
  ||(checkoutId&&!/^[0-9a-f-]{36}$/i.test(checkoutId))
  ||(!sessionCode&&!checkoutId)||customerReference.length>255){
  if(req.file){try{await fs.promises.unlink(req.file.path)}catch(error){if(error.code!=='ENOENT')console.error('Invalid order payment proof cleanup failed:',error)}}
  return res.status(400).json({error:'A valid customer session, device and UPI reference are required'});
 }
 if(customerReference&&!validUpiReference(customerReference)){
  if(req.file){try{await fs.promises.unlink(req.file.path)}catch(error){if(error.code!=='ENOENT')console.error('Invalid order payment proof cleanup failed:',error)}}
  return res.status(400).json({error:'Enter a valid UPI transaction reference'});
 }
 const conn=await pool.getConnection();
 let transaction=false,fileSaved=false;
 try{
  await conn.beginTransaction();transaction=true;
  const [[request]]=await conn.query(
   `SELECT p.*,s.status session_status,s.final_bill_requested_at,s.session_code,t.table_name
    FROM order_payment_requests p
    LEFT JOIN customer_sessions s ON s.id=p.session_id
    JOIN cafe_tables t ON t.id=p.table_id
    WHERE p.id=? AND p.client_token=? AND (? IS NULL OR p.checkout_id=?)
     AND (? IS NULL OR s.session_code=?) FOR UPDATE`,
   [requestId,clientToken,checkoutId||null,checkoutId||null,sessionCode||null,sessionCode||null]
  );
  if(!request){await conn.rollback();transaction=false;return res.status(404).json({error:'Order payment request not found'});}
  if(request.method!=='UPI'){await conn.rollback();transaction=false;return res.status(409).json({error:'This payment request is not UPI'});}
  if(['CANCELLED','EXPIRED','LATE_PAYMENT_REVIEW'].includes(request.status)){
   await conn.query(
    "UPDATE order_payment_requests SET status='LATE_PAYMENT_REVIEW',late_payment_at=NOW(),customer_reference=? WHERE id=?",
    [customerReference||request.customer_reference,request.id]
   );
   await conn.commit();transaction=false;
   return res.status(409).json({
    error:'Late payment reported. This attempt requires admin review and is not an approved payment.',
    status:'LATE_PAYMENT_REVIEW',
    late_payment_review:true
   });
  }
  if(request.status==='SUBMITTED'){
   if(customerReference&&request.customer_reference!==customerReference){
    await conn.rollback();transaction=false;return res.status(409).json({error:'This payment has already been submitted for verification'});
   }
   await conn.commit();transaction=false;
   return res.json({ok:true,status:request.status,duplicate:true});
  }
  if(request.status!=='PENDING'||(request.session_id&&(request.session_status!=='ACTIVE'||request.final_bill_requested_at))){
   await conn.rollback();transaction=false;return res.status(409).json({error:'This order payment cannot be submitted now'});
  }
  let proofId=null;
  if(req.file){
   const originalName=String(req.file.originalname||'payment-proof').replace(/[\\/]/g,'_').slice(0,255);
   const [proof]=await conn.query(
    'INSERT INTO payment_proofs(order_payment_request_id,stored_name,original_name,mime_type,file_size) VALUES(?,?,?,?,?)',
    [request.id,req.file.filename,originalName,req.file.mimetype,req.file.size]
   );
   proofId=Number(proof.insertId);
  }
  await conn.query(
   "UPDATE order_payment_requests SET customer_reference=?,status='SUBMITTED',submitted_at=NOW() WHERE id=?",
   [customerReference||null,request.id]
  );
  const items=parseOrderPaymentItems(request.items);
  const notification=await createStaffNotification(conn,{
   cafeId:Number(request.cafe_id),
   eventKey:`ORDER_PAYMENT:${request.id}`,
   type:'ORDER_PAYMENT_REQUESTED',
   sessionId:request.session_id?Number(request.session_id):null,
   orderPaymentRequestId:Number(request.id),
   payload:{
    order_payment_request_id:Number(request.id),
    order_number:request.order_number,
    session_id:request.session_id?Number(request.session_id):null,
    table_name:request.table_name,
    method:'UPI',
    payment_method:'UPI',
    status:'SUBMITTED',
    amount:Number(request.amount),
    total:Number(request.amount),
    customer_reference:customerReference||null,
    proof_id:proofId,
    items,
    requested_at:new Date().toISOString()
   }
  });
  await conn.commit();transaction=false;fileSaved=Boolean(req.file);
  publishStaffNotification(notification);
  res.json({ok:true,status:'SUBMITTED',message:'Payment sent for cafe verification. A screenshot or reference is not automatic confirmation.'});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Order payment submission rollback failed:',rollbackError)}}
  console.error('Order payment submission failed:',error);
  res.status(500).json({error:'Could not submit this order payment'});
 }finally{
  if(req.file&&!fileSaved){try{await fs.promises.unlink(req.file.path)}catch(error){if(error.code!=='ENOENT')console.error('Order payment proof cleanup failed:',error)}}
  conn.release();
 }
});
app.get('/api/customer/session/:code',async(req,res)=>{
 const [s]=await pool.query(`SELECT s.id,s.status,s.started_at,s.final_bill_requested_at,s.ended_at,s.closure_source,s.closure_reason,s.final_bill_snapshot,
 t.table_name,b.cafe_id,
 b.id bill_id,b.subtotal,b.tax_amount,b.discount,b.grand_total,b.payment_status,b.payment_method,b.paid_amount,b.amount_due,b.customer_id,c.customer_name,c.mobile customer_mobile,b.paid_at,
 pr.id payment_request_id,pr.method requested_method,pr.status payment_request_status,pr.reference payment_reference,pr.customer_reference
 FROM customer_sessions s JOIN cafe_tables t ON t.id=s.table_id JOIN bills b ON b.session_id=s.id
 LEFT JOIN customers c ON c.id=b.customer_id AND c.cafe_id=b.cafe_id
 LEFT JOIN payment_requests pr ON pr.session_id=s.id WHERE s.session_code=?`,[req.params.code]);
 if(!s.length)return res.status(404).json({error:'Session not found'});
 if(typeof s[0].final_bill_snapshot==='string')s[0].final_bill_snapshot=JSON.parse(s[0].final_bill_snapshot);
 const clientToken=String(req.query.client_token||'');
 const [registered]=clientToken ? await pool.query('SELECT id FROM session_ordering_clients WHERE session_id=? AND client_token=? LIMIT 1',[s[0].id,clientToken]) : [[]];
 if(s[0].status==='CLOSED')return res.status(410).json({error:'This customer session is closed'});
 const [orders]=await pool.query(
  `SELECT o.id,o.order_number,o.slip_no,o.status,o.created_at,o.estimated_minutes,o.estimated_seconds,
   o.cancel_reason,o.total_paused_seconds,
   UNIX_TIMESTAMP(o.accepted_at)*1000 accepted_at_ms,
   UNIX_TIMESTAMP(o.estimated_ready_at)*1000 estimated_ready_at_ms,
   UNIX_TIMESTAMP(o.timer_paused_at)*1000 timer_paused_at_ms,
   UNIX_TIMESTAMP(NOW(3))*1000 server_now_ms,
   oi.item_name,oi.quantity,oi.unit_price,oi.line_total,
   COALESCE(pay.method,opr.method) payment_method,
   CASE WHEN pay.id IS NOT NULL THEN 'VERIFIED'
    WHEN opr.status IN ('CASH_PENDING','KHATA_PENDING') THEN 'PENDING'
    WHEN opr.status IN ('PENDING','SUBMITTED','VERIFYING') THEN 'PENDING'
    ELSE COALESCE(opr.status,'NOT_REQUIRED') END payment_status,
   bos.snapshot billing_snapshot,bcv.config billing_config_snapshot,
   UNIX_TIMESTAMP(e.confirmation_started_at)*1000 confirmation_started_at_ms,
   UNIX_TIMESTAMP(e.confirmation_dismissed_at)*1000 confirmation_dismissed_at_ms,
   e.feedback_status,e.feedback_completed_at
   FROM orders o JOIN order_items oi ON oi.order_id=o.id
   LEFT JOIN order_payment_requests opr ON opr.order_id=o.id
   LEFT JOIN payments pay ON pay.order_id=o.id AND pay.payment_type='ORDER'
   LEFT JOIN billing_order_snapshots bos ON bos.order_payment_request_id=opr.id
   LEFT JOIN billing_config_versions bcv ON bcv.id=bos.config_version_id
   LEFT JOIN customer_order_experiences e ON e.order_id=o.id AND e.session_id=o.session_id
   WHERE o.session_id=? ORDER BY o.id DESC,oi.id`,
  [s[0].id]
 );
 for(const row of orders){
  if(typeof row.billing_snapshot==='string')row.billing_snapshot=JSON.parse(row.billing_snapshot);
  if(typeof row.billing_config_snapshot==='string')row.billing_config_snapshot=JSON.parse(row.billing_config_snapshot);
  Object.assign(row,computeOrderProgress(row,Number(row.server_now_ms),orderProgressMilestones));
 }
 const upiConfig=await getCafeUpiConfig(pool,s[0].cafe_id);
 const upiConfigured=upiConfig.upi_enabled&&validUpiVpa(upiConfig.upi_id);
 let upiLink=null,upiQr=null;
 if(s[0].status!=='CLOSED'&&Number(s[0].amount_due)>0&&s[0].requested_method==='UPI'
    &&['REQUESTED','PROOF_UPLOADED'].includes(s[0].payment_request_status)&&upiConfigured){
  const uri=createUpiLink(s[0].payment_reference,s[0].amount_due,s[0].table_name,upiConfig);
  if(upiConfig.app_enabled)upiLink=uri;
  if(upiConfig.qr_enabled)upiQr=await QRCode.toDataURL(uri,{width:260,margin:1});
 }
 const [orderPaymentRows]=clientToken?await pool.query(
  `SELECT id,checkout_id,client_request_id,method,status,reference,customer_reference,amount,items,order_number,order_id,rejection_reason,created_at
   FROM order_payment_requests WHERE session_id=? AND client_token=? ORDER BY id DESC LIMIT 10`,
  [s[0].id,clientToken]
 ): [[]];
 const methodHistoryByRequest=new Map();
 if(orderPaymentRows.length){
  const historyIds=orderPaymentRows.map(row=>Number(row.id));
  const [historyRows]=await pool.query(
 `SELECT order_payment_request_id,previous_method,next_method,previous_status,previous_reference,
  previous_customer_reference,change_reason,created_at
  FROM order_payment_method_history WHERE order_payment_request_id IN (${historyIds.map(()=>'?').join(',')})
  ORDER BY created_at,id`,
 historyIds
  );
  for(const history of historyRows){
 const requestHistory=methodHistoryByRequest.get(Number(history.order_payment_request_id))||[];
 requestHistory.push(history);
 methodHistoryByRequest.set(Number(history.order_payment_request_id),requestHistory);
  }
 }
 const orderPayments=[];
 for(const payment of orderPaymentRows){
  let orderUpiLink=null,orderUpiQr=null;
  if(payment.method==='UPI'&&['PENDING','SUBMITTED','VERIFYING'].includes(payment.status)&&upiConfigured){
   const uri=createUpiLink(payment.reference,payment.amount,s[0].table_name,upiConfig);
   if(upiConfig.app_enabled)orderUpiLink=uri;
   if(upiConfig.qr_enabled)orderUpiQr=await QRCode.toDataURL(uri,{width:360,margin:2,errorCorrectionLevel:'H'});
  }
  orderPayments.push({
   ...payment,
   id:Number(payment.id),
   amount:Number(payment.amount),
   order_id:payment.order_id?Number(payment.order_id):null,
   items:parseOrderPaymentItems(payment.items),
   method_history:methodHistoryByRequest.get(Number(payment.id))||[],
   upi_link:orderUpiLink,
   upi_qr:orderUpiQr
  });
 }
 const [[sessionCounts]]=await pool.query(
  `SELECT
   (SELECT COUNT(*) FROM orders WHERE session_id=? AND status NOT IN ('SERVED','CANCELLED')) pending_orders,
   (SELECT COUNT(*) FROM order_payment_requests WHERE session_id=? AND amount>0 AND status IN ('PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING','FAILED','LATE_PAYMENT_REVIEW','EXPIRED')) pending_order_payments,
   (SELECT COUNT(*) FROM payment_requests WHERE session_id=? AND status IN ('AWAITING_METHOD','REQUESTED','PROOF_UPLOADED','DUE')) pending_payment_requests`,
  [s[0].id,s[0].id,s[0].id]
 );
 s[0].pending_orders=Number(sessionCounts.pending_orders);
 s[0].pending_order_payments=Number(sessionCounts.pending_order_payments);
 s[0].pending_payment_requests=Number(sessionCounts.pending_payment_requests);
 const [[paymentTotals]]=await pool.query(
  `SELECT
   COALESCE(SUM(CASE WHEN method='CASH' AND payment_type IN ('ORDER','SESSION') THEN amount ELSE 0 END),0) cash_received,
   COALESCE(SUM(CASE WHEN method='UPI' AND payment_type IN ('ORDER','SESSION') THEN amount ELSE 0 END),0) upi_verified
   FROM payments WHERE session_id=?`,
  [s[0].id]
 );
 const [[khataCredit]]=await pool.query(
  `SELECT COALESCE(SUM(amount),0) amount FROM customer_ledger
   WHERE cafe_id=? AND bill_id=? AND entry_type='BILL'`,
  [s[0].cafe_id,s[0].bill_id]
 );
 s[0].payment_summary={
  cash_received:Number(paymentTotals.cash_received||0),
  upi_verified:Number(paymentTotals.upi_verified||0),
  khata_credit:Number(khataCredit.amount||0),
  outstanding_balance:Number(s[0].amount_due||0)
 };
 res.json({session:s[0],orders,client_ordered:registered.length>0,progress_milestones:orderProgressMilestones,upi_link:upiLink,upi_qr:upiQr,
  order_payment_requests:orderPayments,
  upi_enabled:upiConfig.upi_enabled,upi_configured:upiConfigured,upi_payee_name:upiConfig.payee_name,upi_qr_enabled:upiConfig.qr_enabled,
  upi_app_enabled:upiConfig.app_enabled,upi_dynamic_amount:upiConfig.dynamic_amount,cash_enabled:upiConfig.cash_enabled});
});

app.post('/api/customer/session/:code/request-payment',async(req,res)=>{
 const clientToken=String(req.body?.client_token||'');
 if(!/^[0-9a-f-]{36}$/i.test(clientToken))return res.status(400).json({error:'Customer device token required'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();
  transaction=true;
  const [sessions]=await conn.query(
   'SELECT id,status,final_bill_requested_at FROM customer_sessions WHERE session_code=? LIMIT 1 FOR UPDATE',
   [req.params.code]
  );
  if(!sessions.length){await conn.rollback();transaction=false;return res.status(404).json({error:'Session not found'});}
  const session=sessions[0];
  const [clients]=await conn.query('SELECT id FROM session_ordering_clients WHERE session_id=? AND client_token=? LIMIT 1',[session.id,clientToken]);
  if(!clients.length){await conn.rollback();transaction=false;return res.status(403).json({error:'Only a customer who placed an order can request the bill'});}
  if(session.status!=='ACTIVE'&&session.status!=='PAYMENT_REQUESTED'){
   await conn.rollback();transaction=false;return res.status(400).json({error:'Session is not active'});
  }
  const [[pendingOrderPayments]]=await conn.query(
   `SELECT COUNT(*) pending_count FROM order_payment_requests
    WHERE session_id=? AND status IN ('PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING')`,
   [session.id]
  );
  if(Number(pendingOrderPayments.pending_count)>0){
   await conn.rollback();transaction=false;
   return res.status(409).json({
    error:'Finish or resolve the pending order payment before requesting the final bill.',
    pending_order_payments:Number(pendingOrderPayments.pending_count)
   });
  }
  const bill=await prepareFinalBill(conn,session.id);
  if(!bill){await conn.rollback();transaction=false;return res.status(404).json({error:'Bill not found for this session'});}
  const [[orderState]]=await conn.query(
   `SELECT COUNT(*) order_count,
    SUM(CASE WHEN status NOT IN ('SERVED','CANCELLED') THEN 1 ELSE 0 END) pending_orders
    FROM orders WHERE session_id=? AND status<>'CANCELLED'`,
   [session.id]
  );
  if(!Number(orderState.order_count)){
   await conn.rollback();transaction=false;
   return res.status(400).json({error:'Place an order before opening the final bill'});
  }
  const firstFinalBillRequest=!session.final_bill_requested_at;
  await conn.query(
   'UPDATE customer_sessions SET final_bill_requested_at=COALESCE(final_bill_requested_at,NOW()) WHERE id=?',
   [session.id]
  );
  await createFinalInvoiceSnapshot(conn,session.id,bill);
  if(Number(orderState.pending_orders||0)>0){
   let notification=null;
   if(firstFinalBillRequest){
    const snapshot=await getSessionBillSnapshot(conn,session.id);
    notification=await createStaffNotification(conn,{
     cafeId:snapshot.cafeId,
     eventKey:`BILL:${session.id}`,
     type:'BILL_REQUESTED',
     sessionId:Number(session.id),
     payload:{...snapshot.payload,requested_at:new Date().toISOString(),
      pending_orders:Number(orderState.pending_orders),pending_order_payments:0}
    });
   }
   await conn.commit();transaction=false;
   publishStaffNotification(notification);
   io.to(`customer-session:${Number(session.id)}`).emit('session:final_bill_requested',{
    session_id:Number(session.id),
    pending_orders:Number(orderState.pending_orders)
   });
   return res.json({
    ok:true,
    pending:true,
    message:'Final bill requested. The session remains active until all orders are served.',
    pending_orders:Number(orderState.pending_orders),
    pending_order_payments:0,
    amount_due:Number(bill.amount_due),
    total:Number(bill.grand_total)
   });
  }
  if(Number(bill.amount_due)<=0){
   const closure=await closeSessionIfEligible(conn,Number(session.id),{source:'AUTO'});
   await conn.commit();transaction=false;
   publishSessionClosure(closure);
   return res.json({
    ok:true,
    closed:closure.closed,
    message:closure.closed?'Your table session is complete. Thank you for visiting!':'Final bill requested.',
    total:Number(bill.grand_total),
    amount_due:0
   });
  }
  let [[paymentRequest]]=await conn.query(
   'SELECT id,reference,status FROM payment_requests WHERE session_id=? FOR UPDATE',
   [session.id]
  );
  if(!paymentRequest){
   const reference=crypto.randomUUID();
   const [result]=await conn.query(
    "INSERT INTO payment_requests(session_id,status,reference) VALUES(?,'AWAITING_METHOD',?)",
    [session.id,reference]
   );
   paymentRequest={id:result.insertId,reference,status:'AWAITING_METHOD'};
  }
  let notification=null;
  if(firstFinalBillRequest){
   const billSnapshot=await getSessionBillSnapshot(conn,session.id);
   notification=await createStaffNotification(conn,{
    cafeId:billSnapshot.cafeId,
    eventKey:`BILL:${session.id}`,
    type:'BILL_REQUESTED',
    sessionId:session.id,
    paymentRequestId:paymentRequest.id,
    payload:{...billSnapshot.payload,payment_request_id:Number(paymentRequest.id),requested_at:new Date().toISOString()}
   });
  }
  await conn.commit();
  transaction=false;
  publishStaffNotification(notification);
  io.to(`customer-session:${Number(session.id)}`).emit('session:final_bill_requested',{
   session_id:Number(session.id),
   pending_orders:0,
   amount_due:Number(bill.amount_due)
  });
  res.json({
   ok:true,
   message:'Final bill requested',
   payment_request_id:paymentRequest.id,
   total:Number(bill.grand_total),
   amount_due:Number(bill.amount_due)
  });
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
 const conn=await pool.getConnection();
 let transaction=false;
 let oldProofFiles=[];
 try{
  await conn.beginTransaction();
  transaction=true;
  const [sessions]=await conn.query(
   'SELECT s.id,s.status,s.final_bill_requested_at,t.cafe_id FROM customer_sessions s JOIN cafe_tables t ON t.id=s.table_id WHERE s.session_code=? LIMIT 1 FOR UPDATE',
   [req.params.code]
  );
  if(!sessions.length){await conn.rollback();transaction=false;return res.status(404).json({error:'Session not found'});}
  const session=sessions[0];
  const upiConfig=await getCafeUpiConfig(conn,session.cafe_id);
  if(method==='UPI'&&(!upiConfig.upi_enabled||!validUpiVpa(upiConfig.upi_id))){
   await conn.rollback();transaction=false;
   return res.status(503).json({error:'UPI is not configured. Please choose cash or contact the cafe manager.'});
  }
  if(method==='CASH'&&!upiConfig.cash_enabled){
   await conn.rollback();transaction=false;
   return res.status(503).json({error:'Cash payments are currently disabled. Please choose UPI or contact the cafe manager.'});
  }
  if(!['ACTIVE','PAYMENT_REQUESTED'].includes(session.status)||!session.final_bill_requested_at){
   await conn.rollback();transaction=false;return res.status(409).json({error:'Request the final bill before choosing payment'});
  }
  const [[pendingState]]=await conn.query(
   `SELECT
    (SELECT COUNT(*) FROM orders WHERE session_id=? AND status NOT IN ('SERVED','CANCELLED')) pending_orders,
    (SELECT COUNT(*) FROM order_payment_requests WHERE session_id=? AND amount>0 AND status IN ('PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING')) pending_order_payments`,
   [session.id,session.id]
  );
  if(Number(pendingState.pending_orders)||Number(pendingState.pending_order_payments)){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'The final bill cannot be paid until all orders and order payments are complete.'});
  }
  const [clients]=await conn.query('SELECT id FROM session_ordering_clients WHERE session_id=? AND client_token=? LIMIT 1',[session.id,clientToken]);
  if(!clients.length){await conn.rollback();transaction=false;return res.status(403).json({error:'Only a customer who placed an order can choose payment'});}
  let [[request]]=await conn.query('SELECT * FROM payment_requests WHERE session_id=? FOR UPDATE',[session.id]);
  if(!request){
   const reference=crypto.randomUUID();
   const [created]=await conn.query(
    "INSERT INTO payment_requests(session_id,status,reference) VALUES(?,'AWAITING_METHOD',?)",
    [session.id,reference]
   );
   [[request]]=await conn.query('SELECT * FROM payment_requests WHERE id=? FOR UPDATE',[created.insertId]);
  }
  if(request.status==='VERIFIED'){await conn.rollback();transaction=false;return res.status(409).json({error:'Payment has already been verified.'});}
  if(request.status==='DUE'){await conn.rollback();transaction=false;return res.status(409).json({error:'This bill has already been transferred to the customer account.'});}
  const alreadyRequested=['REQUESTED','PROOF_UPLOADED'].includes(request.status);
  if(alreadyRequested&&request.method!==method){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'A payment method is already selected. Ask the cafe to reject it before choosing another.'});
  }
  const [[bill]]=await conn.query('SELECT grand_total,amount_due FROM bills WHERE session_id=? FOR UPDATE',[session.id]);
  if(!bill||Number(bill.amount_due)<=0){await conn.rollback();transaction=false;return res.status(400).json({error:'The final bill has no payable amount.'});}
  let reference=request.reference;
  if(request.status==='REJECTED'){
   reference=crypto.randomUUID();
   const [proofs]=await conn.query('SELECT stored_name FROM payment_proofs WHERE payment_request_id=? FOR UPDATE',[request.id]);
   oldProofFiles=proofs.map(proof=>proof.stored_name);
   await conn.query('DELETE FROM payment_proofs WHERE payment_request_id=?',[request.id]);
  }
  if(!alreadyRequested){
   await conn.query(
    "UPDATE payment_requests SET method=?,status='REQUESTED',reference=?,customer_reference=NULL,requested_at=NOW(),rejection_reason=NULL WHERE id=?",
    [method,reference,request.id]
   );
   await conn.query('UPDATE bills SET payment_method=? WHERE session_id=?',[method,session.id]);
  }
  const [[table]]=await conn.query('SELECT t.table_name FROM customer_sessions s JOIN cafe_tables t ON t.id=s.table_id WHERE s.id=?',[session.id]);
  let upiLink=null,upiQr=null;
  if(method==='UPI'){
   const uri=createUpiLink(reference,bill.amount_due,table.table_name,upiConfig);
   if(upiConfig.app_enabled)upiLink=uri;
   if(upiConfig.qr_enabled)upiQr=await QRCode.toDataURL(uri,{width:260,margin:1});
  }
  let paymentNotification=null;
  let resolvedBillNotifications=[];
  if(!alreadyRequested){
   const billSnapshot=await getSessionBillSnapshot(conn,session.id,method);
   paymentNotification=await createStaffNotification(conn,{
    cafeId:billSnapshot.cafeId,
    eventKey:`${method}:${request.id}:${reference}`,
    type:method==='CASH'?'CASH_PAYMENT_REQUESTED':'UPI_PAYMENT_REQUESTED',
    sessionId:session.id,
    paymentRequestId:request.id,
    payload:{...billSnapshot.payload,payment_request_id:Number(request.id),requested_at:new Date().toISOString()}
   });
   resolvedBillNotifications=await resolveStaffNotifications(conn,{
    cafeId:billSnapshot.cafeId,
    sessionId:session.id,
    types:['BILL_REQUESTED']
   });
  }
  await conn.commit();
  transaction=false;
  publishNotificationChanges('notification:resolved',resolvedBillNotifications);
  publishStaffNotification(paymentNotification);
  for(const storedName of oldProofFiles){
   try{await fs.promises.unlink(path.join(paymentProofDirectory,storedName))}catch(error){if(error.code!=='ENOENT')console.error('Rejected payment proof cleanup failed:',error)}
  }
  res.json({ok:true,method,reference,amount:Number(bill.amount_due),upi_link:upiLink,upi_qr:upiQr,
   upi_dynamic_amount:upiConfig.dynamic_amount,upi_payee_name:upiConfig.payee_name});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Payment request rollback failed:',rollbackError)}}
  console.error('Customer payment request failed:',error);
  res.status(500).json({error:'Could not create the payment request'});
 }finally{conn.release();}
});

app.post('/api/bills/:id/upi-reference',upiReferenceLimiter,async(req,res)=>{
 const paymentRequestId=Number(req.params.id);
 const sessionCode=String(req.body?.session_code||'');
 const clientToken=String(req.body?.client_token||'');
 const rawCustomerReference=req.body?.customer_reference;
 const customerReference=typeof rawCustomerReference==='string'?rawCustomerReference.trim():'';
 if(!Number.isSafeInteger(paymentRequestId)||paymentRequestId<1
    ||!/^[0-9a-f-]{36}$/i.test(sessionCode)||!/^[0-9a-f-]{36}$/i.test(clientToken)){
  return res.status(400).json({error:'A valid payment request and customer session are required.'});
 }
 if(typeof rawCustomerReference!=='string'||!validUpiReference(customerReference)){
  return res.status(400).json({error:'Enter a valid UPI transaction reference (up to 255 characters).'});
 }
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();
  transaction=true;
  const [[request]]=await conn.query(
   `SELECT p.id,p.method,p.status,p.customer_reference,s.id session_id,s.status session_status,s.final_bill_requested_at
    FROM payment_requests p JOIN customer_sessions s ON s.id=p.session_id
    WHERE p.id=? AND s.session_code=? FOR UPDATE`,
   [paymentRequestId,sessionCode]
  );
  if(!request){await conn.rollback();transaction=false;return res.status(404).json({error:'Payment request not found for this customer session.'});}
  if(request.method!=='UPI'||!['REQUESTED','PROOF_UPLOADED'].includes(request.status)
     ||!['ACTIVE','PAYMENT_REQUESTED'].includes(request.session_status)
     ||!request.final_bill_requested_at){
   await conn.rollback();transaction=false;return res.status(409).json({error:'An active UPI payment request is required to submit a transaction reference.'});
  }
  const [[registered]]=await conn.query(
   'SELECT id FROM session_ordering_clients WHERE session_id=? AND client_token=? LIMIT 1',
   [request.session_id,clientToken]
  );
  if(!registered){await conn.rollback();transaction=false;return res.status(403).json({error:'Only a customer who placed an order can submit this reference.'});}
  if(request.customer_reference!==customerReference){
   await conn.query('UPDATE payment_requests SET customer_reference=? WHERE id=?',[customerReference,request.id]);
  }
  const notifications=request.customer_reference===customerReference
   ?[]
   :await updateUpiNotificationReference(conn,request.id,customerReference);
  await conn.commit();
  transaction=false;
  for(const notification of notifications){
   io.to(`staff:${notification.cafe_id}`).emit('notification:updated',notification);
  }
  res.json({
   ok:true,
   message:'Transaction reference submitted. The cafe must verify the payment in its bank or UPI app.',
   customer_reference:customerReference
  });
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('UPI reference submission rollback failed:',rollbackError)}}
  console.error('UPI transaction reference submission failed:',error);
  res.status(500).json({error:'Could not submit the UPI transaction reference.'});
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
    WHERE p.id=? AND s.session_code=? AND s.status IN ('ACTIVE','PAYMENT_REQUESTED')
     AND s.final_bill_requested_at IS NOT NULL FOR UPDATE`,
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

app.get('/api/admin/sessions',...khataStaff,async(req,res)=>{
 try{
  const [sessions]=await pool.query(
   `SELECT s.id session_id,s.table_id,t.table_name,s.status session_status,s.started_at,
    s.final_bill_requested_at,s.ended_at,s.closure_source,s.closure_reason,
    b.subtotal,b.tax_amount,b.discount,b.grand_total,b.payment_status,b.payment_method,b.paid_amount,b.amount_due,b.customer_id,
    pr.id payment_request_id,pr.method requested_method,pr.status payment_request_status,pr.reference,pr.customer_reference,pr.requested_at,
    (SELECT pp.id FROM payment_proofs pp WHERE pp.payment_request_id=pr.id ORDER BY pp.uploaded_at DESC,pp.id DESC LIMIT 1) proof_id,
    (SELECT COUNT(*) FROM orders o WHERE o.session_id=s.id) order_count,
    (SELECT COUNT(*) FROM orders o WHERE o.session_id=s.id AND o.status='SERVED') served_orders,
    (SELECT COUNT(*) FROM orders o WHERE o.session_id=s.id AND o.status NOT IN ('SERVED','CANCELLED')) pending_orders,
    (SELECT COUNT(*) FROM order_payment_requests opr WHERE opr.session_id=s.id AND opr.amount>0 AND opr.status IN ('PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING','FAILED','LATE_PAYMENT_REVIEW','EXPIRED')) pending_order_payments,
    (SELECT COUNT(*) FROM orders o WHERE o.session_id=s.id AND o.status='CANCELLED' AND (o.cancel_reason IS NULL OR TRIM(o.cancel_reason)='')) cancelled_orders_missing_reasons,
    (SELECT COUNT(*) FROM payment_requests pr2 JOIN bills pb ON pb.session_id=pr2.session_id
      WHERE pr2.session_id=s.id AND pb.grand_total>0 AND pb.amount_due>0
       AND (
        pr2.status IN ('AWAITING_METHOD','REQUESTED','PROOF_UPLOADED')
        OR (pr2.status='DUE' AND NOT EXISTS(
         SELECT 1 FROM customer_ledger l
         WHERE l.bill_id=pb.id AND l.cafe_id=pb.cafe_id AND l.entry_type='BILL'
        ))
       )) pending_payment_requests,
    GREATEST(b.grand_total-b.paid_amount,b.amount_due,0) outstanding_balance,
    TIMESTAMPDIFF(MINUTE,s.started_at,COALESCE(s.ended_at,NOW())) session_duration_minutes
    FROM customer_sessions s JOIN cafe_tables t ON t.id=s.table_id
    JOIN bills b ON b.session_id=s.id
    LEFT JOIN payment_requests pr ON pr.session_id=s.id
    WHERE s.status<>'CLOSED' AND b.cafe_id=?
    ORDER BY (s.final_bill_requested_at IS NOT NULL OR s.status='PAYMENT_REQUESTED') DESC,s.started_at`,
   [req.user.cafe_id]
  );
  res.json(sessions.map(session=>({
   ...session,
   closure_readiness:getSessionClosureReadiness({
    sessionStatus:session.session_status,
    finalBillRequestedAt:session.final_bill_requested_at,
    pendingOrders:session.pending_orders,
    pendingOrderPayments:session.pending_order_payments,
    pendingPaymentRequests:session.pending_payment_requests,
    cancelledOrdersMissingReasons:session.cancelled_orders_missing_reasons,
    grandTotal:session.grand_total,
    paidAmount:session.paid_amount,
    amountDue:session.amount_due
   })
  })));
 }catch(error){console.error('Live table sessions lookup failed:',error);res.status(500).json({error:'Could not load live table sessions'});}
});

app.get('/api/admin/sessions/:id',...khataStaff,async(req,res)=>{
 const sessionId=Number(req.params.id);
 if(!Number.isSafeInteger(sessionId)||sessionId<1)return res.status(400).json({error:'Invalid session ID'});
 try{
  const [[session]]=await pool.query(
   `SELECT s.id session_id,s.table_id,t.table_name,s.status session_status,s.started_at,s.ended_at,
    s.final_bill_requested_at,s.closed_by,s.closure_source,s.closure_reason,s.final_bill_snapshot,u.name closed_by_name,
    TIMESTAMPDIFF(MINUTE,s.started_at,COALESCE(s.ended_at,NOW())) session_duration_minutes,
    b.id bill_id,b.subtotal,b.tax_amount,b.discount,b.grand_total,b.payment_status,b.payment_method,b.paid_amount,b.amount_due,b.customer_id,b.paid_at,
    c.customer_name,c.mobile customer_mobile,
    pr.id payment_request_id,pr.method requested_method,pr.status payment_request_status,pr.reference,pr.customer_reference,pr.requested_at,
    pr.verified_at payment_verified_at,pr.rejection_reason payment_rejection_reason,
    (SELECT pp.id FROM payment_proofs pp WHERE pp.payment_request_id=pr.id ORDER BY pp.uploaded_at DESC,pp.id DESC LIMIT 1) proof_id,
    (SELECT COUNT(*) FROM orders o WHERE o.session_id=s.id AND o.status NOT IN ('SERVED','CANCELLED')) pending_orders,
    (SELECT COUNT(*) FROM order_payment_requests opr WHERE opr.session_id=s.id AND opr.amount>0 AND opr.status IN ('PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING','FAILED','LATE_PAYMENT_REVIEW','EXPIRED')) pending_order_payments,
    (SELECT COUNT(*) FROM payment_requests pr2 JOIN bills pb ON pb.session_id=pr2.session_id
      WHERE pr2.session_id=s.id AND pb.grand_total>0 AND pb.amount_due>0
       AND (
        pr2.status IN ('AWAITING_METHOD','REQUESTED','PROOF_UPLOADED')
        OR (pr2.status='DUE' AND NOT EXISTS(
         SELECT 1 FROM customer_ledger l
         WHERE l.bill_id=pb.id AND l.cafe_id=pb.cafe_id AND l.entry_type='BILL'
        ))
       )) pending_payment_requests
    FROM customer_sessions s JOIN cafe_tables t ON t.id=s.table_id JOIN bills b ON b.session_id=s.id
    LEFT JOIN customers c ON c.id=b.customer_id
    LEFT JOIN users u ON u.id=s.closed_by
    LEFT JOIN payment_requests pr ON pr.session_id=s.id
    WHERE s.id=? AND s.status<>'CLOSED' AND b.cafe_id=?`,
   [sessionId,req.user.cafe_id]
  );
  if(!session)return res.status(404).json({error:'Table session not found'});
  const [rows]=await pool.query(
   `SELECT o.id,o.order_number,o.slip_no,o.status,o.notes,o.cancel_reason,o.created_at,
    o.estimated_minutes,o.estimated_seconds,o.accepted_at,o.estimated_ready_at,o.timer_paused_at,
    o.total_paused_seconds,o.ready_at,o.served_at,
    UNIX_TIMESTAMP(o.accepted_at)*1000 accepted_at_ms,
    UNIX_TIMESTAMP(o.estimated_ready_at)*1000 estimated_ready_at_ms,
    UNIX_TIMESTAMP(o.timer_paused_at)*1000 timer_paused_at_ms,
    UNIX_TIMESTAMP(NOW(3))*1000 server_now_ms,
    oi.item_name,oi.quantity,oi.unit_price,oi.line_total,mi.image_url
    FROM orders o JOIN order_items oi ON oi.order_id=o.id
    LEFT JOIN menu_items mi ON mi.id=oi.menu_item_id
    WHERE o.session_id=? ORDER BY o.id,oi.id`,
   [sessionId]
  );
  const orders=new Map();
  for(const row of rows){
   if(!orders.has(row.id))orders.set(row.id,{
    id:row.id,order_number:row.order_number,slip_no:row.slip_no,status:row.status,
    notes:row.notes,cancel_reason:row.cancel_reason,created_at:row.created_at,
    estimated_minutes:row.estimated_minutes===null?null:Number(row.estimated_minutes),
    estimated_seconds:Number(row.estimated_seconds||0),
    accepted_at:row.accepted_at,estimated_ready_at:row.estimated_ready_at,
    timer_paused_at:row.timer_paused_at,total_paused_seconds:Number(row.total_paused_seconds||0),
    accepted_at_ms:Number(row.accepted_at_ms||0),
    estimated_ready_at_ms:Number(row.estimated_ready_at_ms||0),
    timer_paused_at_ms:Number(row.timer_paused_at_ms||0),
    server_now_ms:Number(row.server_now_ms||0),
    ready_at:row.ready_at,served_at:row.served_at,items:[],total:0
   });
   const order=orders.get(row.id);
   order.items.push({item_name:row.item_name,quantity:Number(row.quantity),unit_price:Number(row.unit_price),line_total:Number(row.line_total),image_url:row.image_url||null});
   order.total+=Number(row.line_total);
  }
  for(const order of orders.values()){
   Object.assign(order,computeOrderProgress(order,order.server_now_ms,orderProgressMilestones));
  }
  const [historyRows]=await pool.query(
   `SELECT h.order_id,h.old_status,h.new_status,h.changed_by,h.actor_type,h.reason,h.created_at,u.name changed_by_name
    FROM order_status_history h LEFT JOIN users u ON u.id=h.changed_by
    WHERE h.order_id IN (SELECT id FROM orders WHERE session_id=?) ORDER BY h.order_id,h.created_at,h.id`,
   [sessionId]
  );
  for(const history of historyRows){
   const order=orders.get(Number(history.order_id));
   if(!order)continue;
   order.timeline=order.timeline||[];
   order.timeline.push({
    old_status:history.old_status,new_status:history.new_status,
    changed_by:history.changed_by?Number(history.changed_by):null,
    changed_by_name:history.changed_by_name||null,actor_type:history.actor_type,
    reason:history.reason,created_at:history.created_at
   });
  }
  const [orderPaymentRows]=await pool.query(
   `SELECT opr.id,opr.checkout_id,opr.client_request_id,opr.order_id,o.order_number,opr.method,opr.status,opr.amount,opr.reference,
    opr.customer_reference,opr.requested_at,opr.submitted_at,opr.verified_at,opr.rejection_reason,
    (SELECT pp.id FROM payment_proofs pp WHERE pp.order_payment_request_id=opr.id
     ORDER BY pp.uploaded_at DESC,pp.id DESC LIMIT 1) proof_id
    FROM order_payment_requests opr LEFT JOIN orders o ON o.id=opr.order_id
    WHERE opr.session_id=? ORDER BY opr.requested_at DESC,opr.id DESC`,
   [sessionId]
  );
  const methodHistoryByRequest=new Map();
  if(orderPaymentRows.length){
   const requestIds=orderPaymentRows.map(request=>Number(request.id));
   const [methodHistoryRows]=await pool.query(
    `SELECT order_payment_request_id,previous_method,next_method,previous_status,
     previous_reference,previous_customer_reference,change_reason,created_at
     FROM order_payment_method_history
     WHERE order_payment_request_id IN (${requestIds.map(()=>'?').join(',')})
     ORDER BY created_at,id`,
    requestIds
   );
   for(const history of methodHistoryRows){
    const items=methodHistoryByRequest.get(Number(history.order_payment_request_id))||[];
    items.push(history);
    methodHistoryByRequest.set(Number(history.order_payment_request_id),items);
   }
  }
  const orderPaymentRequests=orderPaymentRows.map(request=>({
   ...request,
   id:Number(request.id),
   order_id:request.order_id===null?null:Number(request.order_id),
   amount:Number(request.amount),
   method_history:methodHistoryByRequest.get(Number(request.id))||[]
  }));
  const [paymentRows]=await pool.query(
   `SELECT p.id,p.payment_type,p.order_id,o.order_number,p.method,p.amount,p.external_reference,p.verified_at
    FROM payments p LEFT JOIN orders o ON o.id=p.order_id
    WHERE p.session_id=? ORDER BY p.verified_at,p.id`,
   [sessionId]
  );
  const payments=paymentRows.map(payment=>({
   ...payment,
   id:Number(payment.id),
   order_id:payment.order_id?Number(payment.order_id):null,
   amount:Number(payment.amount)
  }));
  const [ledgerRows]=await pool.query(
   `SELECT l.id,l.entry_type,l.amount,l.description,l.created_by,l.created_at,l.idempotency_key,
    u.name created_by_name
    FROM customer_ledger l LEFT JOIN users u ON u.id=l.created_by
    WHERE l.cafe_id=? AND (
      l.bill_id=? OR l.order_id IN (SELECT id FROM orders WHERE session_id=?)
    ) ORDER BY l.created_at,l.id`,
   [req.user.cafe_id,session.bill_id,sessionId]
  );
  const khataEntries=ledgerRows.map(row=>({...row,id:Number(row.id),amount:Number(row.amount)}));
  const sessionOrders=[...orders.values()];
  const statusCounters={
   total:sessionOrders.length,
   served:sessionOrders.filter(order=>order.status==='SERVED').length,
   active:sessionOrders.filter(order=>['NEW','ACCEPTED','PREPARING','READY'].includes(order.status)).length,
   preparing:sessionOrders.filter(order=>order.status==='PREPARING').length,
   ready:sessionOrders.filter(order=>order.status==='READY').length,
   cancelled:sessionOrders.filter(order=>order.status==='CANCELLED').length,
   new:sessionOrders.filter(order=>order.status==='NEW').length,
   accepted:sessionOrders.filter(order=>order.status==='ACCEPTED').length
  };
  const cashReceived=payments.filter(payment=>payment.method==='CASH').reduce((sum,payment)=>sum+payment.amount,0);
  const upiVerified=payments.filter(payment=>payment.method==='UPI').reduce((sum,payment)=>sum+payment.amount,0);
  const khataCredit=khataEntries.filter(entry=>entry.entry_type==='BILL').reduce((sum,entry)=>sum+entry.amount,0);
  const totalPaid=cashReceived+upiVerified;
  const outstanding=Math.max(0,Number(session.grand_total||0)-totalPaid-khataCredit);
  const pendingOrderPayments=orderPaymentRequests.filter(request=>
   Number(request.amount)>0&&['PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING','FAILED','LATE_PAYMENT_REVIEW','EXPIRED'].includes(request.status)
  );
  const hasKhataBill=khataEntries.some(entry=>entry.entry_type==='BILL');
  const pendingFinalPayment=Number(session.grand_total||0)>0&&Number(session.amount_due||0)>0&&(
   ['AWAITING_METHOD','REQUESTED','PROOF_UPLOADED'].includes(session.payment_request_status)
   ||session.payment_request_status==='DUE'&&!hasKhataBill
  );
  const pendingPayment=pendingOrderPayments.reduce((sum,request)=>sum+request.amount,0)+(pendingFinalPayment?Number(session.amount_due||0):0);
  const reasons=[];
  for(const order of sessionOrders){
   if(order.status!=='SERVED'&&order.status!=='CANCELLED'){
    reasons.push(`Order #${order.order_number||order.slip_no} is ${String(order.status).toLowerCase().replace(/\b\w/g,character=>character.toUpperCase())} and must be Delivered.`);
   }
   if(order.status==='CANCELLED'&&!String(order.cancel_reason||'').trim()){
    reasons.push(`Order #${order.order_number||order.slip_no} is Cancelled but has no recorded reason.`);
   }
  }
  for(const request of pendingOrderPayments){
   reasons.push(`${request.method} payment ₹${request.amount.toFixed(2)} for ${request.order_number?'order #'+request.order_number:'this session'} is pending.`);
  }
  if(pendingFinalPayment){
   reasons.push(`Final ${session.requested_method||'payment'} ₹${Number(session.amount_due||0).toFixed(2)} is pending verification.`);
  }
  if(Number(session.grand_total||0)>0&&outstanding>0){
   reasons.push(`Outstanding balance is ₹${outstanding.toFixed(2)}.`);
  }
  const closureReadiness={
   eligible:reasons.length===0,
   zeroAmountEligible:Number(session.grand_total||0)===0&&Number(session.paid_amount||0)===0&&outstanding===0&&reasons.length===0,
   reasons,pendingOrders:statusCounters.active,pendingOrderPayments:pendingOrderPayments.length,
   pendingPaymentRequests:pendingFinalPayment?1:0,outstandingBalance:outstanding
  };
  if(typeof session.final_bill_snapshot==='string')session.final_bill_snapshot=JSON.parse(session.final_bill_snapshot);
  res.json({
   ...session,
   closure_readiness:closureReadiness,
   orders:sessionOrders,
   order_payment_requests:orderPaymentRequests,
   payments,
   khata_entries:khataEntries,
   status_counters:statusCounters,
   active_order_count:statusCounters.active,
   completed_order_count:statusCounters.served,
   cancelled_order_count:statusCounters.cancelled,
   payment_summary:{
    total_bill:Number(session.grand_total||0),
    cash_received:cashReceived,
    upi_verified:upiVerified,
    khata_credit:khataCredit,
    total_paid:totalPaid,
    pending_payment:pendingPayment,
    outstanding
   }
  });
 }catch(error){console.error('Table session details lookup failed:',error);res.status(500).json({error:'Could not load table session details'});}
});

app.get('/api/admin/tables/:id/history',...staff,async(req,res)=>{
 const tableId=Number(req.params.id);
 if(!Number.isSafeInteger(tableId)||tableId<1)return res.status(400).json({error:'Invalid table ID'});
 try{
  const [rows]=await pool.query(
   `SELECT s.id session_id,s.status session_status,s.started_at,s.ended_at,t.table_name,
    s.closed_by,s.closure_source,s.closure_reason,s.final_bill_snapshot,u.name closed_by_name,
    TIMESTAMPDIFF(MINUTE,s.started_at,COALESCE(s.ended_at,NOW())) session_duration_minutes,
    b.id bill_id,b.customer_id,c.customer_name,c.mobile customer_mobile,
    b.subtotal,b.tax_amount,b.discount,b.grand_total,b.payment_status,b.payment_method,b.paid_amount,b.paid_at,
    o.id order_id,o.order_number,o.status order_status,o.created_at order_created_at,
    oi.item_name,oi.quantity,oi.unit_price,oi.line_total
    FROM customer_sessions s JOIN bills b ON b.session_id=s.id
    JOIN cafe_tables t ON t.id=s.table_id
    LEFT JOIN users u ON u.id=s.closed_by
    LEFT JOIN customers c ON c.id=b.customer_id AND c.cafe_id=b.cafe_id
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
     table_name:row.table_name,bill_id:Number(row.bill_id),customer_id:row.customer_id,
     customer_name:row.customer_name,customer_mobile:row.customer_mobile,
     session_duration_minutes:Number(row.session_duration_minutes||0),closed_by:row.closed_by,
     closed_by_name:row.closed_by_name,closure_source:row.closure_source,closure_reason:row.closure_reason,
     final_bill_snapshot:row.final_bill_snapshot,payments:[],
     subtotal:row.subtotal,tax_amount:row.tax_amount,discount:row.discount,grand_total:row.grand_total,
     payment_status:row.payment_status,payment_method:row.payment_method,paid_amount:row.paid_amount,paid_at:row.paid_at,orders:[]};
    sessions.set(row.session_id,session);
   }
   if(row.order_id){
    let order=session.orders.find(item=>item.id===row.order_id);
    if(!order){order={id:row.order_id,order_number:row.order_number,status:row.order_status,created_at:row.order_created_at,items:[],total:0};session.orders.push(order);}
    if(row.item_name){order.items.push({item_name:row.item_name,quantity:Number(row.quantity),unit_price:Number(row.unit_price),line_total:Number(row.line_total)});order.total+=Number(row.line_total);}
   }
  }
  const sessionRows=[...sessions.values()];
  if(sessionRows.length){
   const ids=sessionRows.map(session=>Number(session.session_id));
   const [payments]=await pool.query(
    `SELECT p.id,p.session_id,p.payment_type,p.order_id,o.order_number,p.method,p.amount,p.external_reference,p.verified_at
     FROM payments p LEFT JOIN orders o ON o.id=p.order_id
     WHERE p.session_id IN (${ids.map(()=>'?').join(',')}) ORDER BY p.session_id,p.verified_at,p.id`,
    ids
   );
   const sessionById=new Map(sessionRows.map(session=>[Number(session.session_id),session]));
   for(const payment of payments){
    sessionById.get(Number(payment.session_id))?.payments.push({
     id:Number(payment.id),
     payment_type:payment.payment_type,
     order_id:payment.order_id?Number(payment.order_id):null,
     method:payment.method,
     amount:Number(payment.amount),
     external_reference:payment.external_reference,
     verified_at:payment.verified_at
    });
   }
   for(const session of sessionRows){
    const saved=typeof session.final_bill_snapshot==='string'
     ?JSON.parse(session.final_bill_snapshot||'{}')
     :session.final_bill_snapshot||{};
    const cashReceived=session.payments.filter(payment=>payment.payment_type!=='KHATA'&&payment.method==='CASH')
     .reduce((sum,payment)=>sum+payment.amount,0);
    const upiVerified=session.payments.filter(payment=>payment.payment_type!=='KHATA'&&payment.method==='UPI')
     .reduce((sum,payment)=>sum+payment.amount,0);
    session.final_bill_snapshot=saved;
    session.payment_summary={
     ...(saved.payment_summary||{}),
     cash_received:cashReceived,
     upi_verified:upiVerified,
     outstanding_balance:Math.max(0,Number(session.grand_total||0)-Number(session.paid_amount||0))
    };
   }
  }
  res.json(sessionRows);
 }catch(error){console.error('Table history lookup failed:',error);res.status(500).json({error:'Could not load table history'});}
});

app.get('/api/admin/payment-proofs/:id',...khataStaff,async(req,res)=>{
 const proofId=Number(req.params.id);
 if(!Number.isSafeInteger(proofId)||proofId<1)return res.status(400).json({error:'Invalid payment proof ID'});
 try{
  const [[proof]]=await pool.query(
   `SELECT pp.stored_name,pp.mime_type FROM payment_proofs pp
    LEFT JOIN payment_requests pr ON pr.id=pp.payment_request_id
    LEFT JOIN bills b ON b.session_id=pr.session_id
    LEFT JOIN order_payment_requests opr ON opr.id=pp.order_payment_request_id
    WHERE pp.id=? AND (b.cafe_id=? OR opr.cafe_id=?)`,
   [proofId,req.user.cafe_id,req.user.cafe_id]
  );
  if(!proof)return res.status(404).json({error:'Payment proof not found'});
  res.set('Cache-Control','private, no-store');
  res.set('X-Content-Type-Options','nosniff');
  res.type(proof.mime_type).sendFile(path.join(paymentProofDirectory,proof.stored_name),error=>{
   if(error){console.error('Payment proof download failed:',error);if(!res.headersSent)res.status(500).json({error:'Could not load payment proof'});}
  });
 }catch(error){console.error('Payment proof lookup failed:',error);res.status(500).json({error:'Could not load payment proof'});}
});

app.get('/api/customers',...khataStaff,async(req,res)=>{
 const cafeId=customerCafeId(req.user),search=String(req.query.search||'').trim().slice(0,100),filter=String(req.query.filter||'ALL').toUpperCase();
 if(!Number.isSafeInteger(cafeId)||cafeId<1)return res.status(403).json({error:'Cafe access is not configured for this account'});
 if(!['ALL','DUE','ZERO','RECENT','HIGHEST'].includes(filter))return res.status(400).json({error:'Choose a valid customer filter'});
 try{
  const where=['c.cafe_id=?'],values=[cafeId];
  if(search){
   const mobileSearch=search.replace(/\D/g,'');
   if(mobileSearch){where.push('(c.customer_name LIKE ? OR c.mobile LIKE ?)');values.push(`%${search}%`,`%${mobileSearch}%`)}
   else{where.push('c.customer_name LIKE ?');values.push(`%${search}%`)}
  }
  const having=filter==='DUE'?'HAVING outstanding>0':filter==='ZERO'?'HAVING outstanding<=0':'';
  const orderBy=filter==='HIGHEST'?'outstanding DESC,c.customer_name':filter==='RECENT'?'c.created_at DESC,c.id DESC':'c.customer_name,c.id';
  const [customers]=await pool.query(
   `SELECT c.id,c.customer_name,c.mobile,c.address,c.notes,c.created_at,
    COALESCE(SUM(l.amount),0) outstanding,
    COALESCE(SUM(CASE WHEN l.entry_type='BILL' THEN l.amount ELSE 0 END),0) total_bills,
    COALESCE(SUM(CASE WHEN l.entry_type='PAYMENT' THEN -l.amount ELSE 0 END),0) payments_received
    FROM customers c LEFT JOIN customer_ledger l ON l.customer_id=c.id AND l.cafe_id=c.cafe_id
    WHERE ${where.join(' AND ')} GROUP BY c.id ${having} ORDER BY ${orderBy}`,
   values
  );
  const [[summary]]=await pool.query(
   `SELECT COUNT(*) total_customers,
    COALESCE(SUM(balance>0),0) customers_with_due,
    COALESCE(SUM(balance),0) total_outstanding,
    COALESCE(SUM(payments_received),0) payments_received
    FROM (
     SELECT c.id,COALESCE(SUM(l.amount),0) balance,
      COALESCE(SUM(CASE WHEN l.entry_type='PAYMENT' THEN -l.amount ELSE 0 END),0) payments_received
     FROM customers c LEFT JOIN customer_ledger l ON l.customer_id=c.id AND l.cafe_id=c.cafe_id
     WHERE c.cafe_id=? GROUP BY c.id
    ) customer_balances`,
   [cafeId]
  );
  res.json({customers,summary,filter});
 }catch(error){console.error('Customer Khata list failed:',error);res.status(500).json({error:'Could not load customers'});}
});

app.post('/api/customers',...khataStaff,async(req,res)=>{
 const cafeId=customerCafeId(req.user),name=String(req.body?.customer_name||'').trim(),mobile=normalizeMobile(req.body?.mobile);
 const address=String(req.body?.address||'').trim(),notes=String(req.body?.notes||'').trim();
 if(!Number.isSafeInteger(cafeId)||cafeId<1)return res.status(403).json({error:'Cafe access is not configured for this account'});
 if(!name||name.length>150||!mobile)return res.status(400).json({error:'Enter a customer name and valid mobile number'});
 if(address.length>500||notes.length>1000)return res.status(400).json({error:'Address or notes exceed the allowed length'});
 try{
  const [[existing]]=await pool.query('SELECT id,customer_name,mobile,address,notes,created_at FROM customers WHERE cafe_id=? AND mobile=?',[cafeId,mobile]);
  if(existing)return res.json({customer:existing,existing:true});
  const [result]=await pool.query(
   'INSERT INTO customers(cafe_id,customer_name,mobile,address,notes) VALUES(?,?,?,?,?)',
   [cafeId,name,mobile,address||null,notes||null]
  );
  const [[customer]]=await pool.query('SELECT id,customer_name,mobile,address,notes,created_at FROM customers WHERE id=? AND cafe_id=?',[result.insertId,cafeId]);
  res.status(201).json({customer,existing:false});
 }catch(error){
  if(error.code==='ER_DUP_ENTRY'){
   try{
    const [[customer]]=await pool.query('SELECT id,customer_name,mobile,address,notes,created_at FROM customers WHERE cafe_id=? AND mobile=?',[cafeId,mobile]);
    if(customer)return res.json({customer,existing:true});
   }catch(lookupError){console.error('Duplicate customer lookup failed:',lookupError)}
  }
  console.error('Customer creation failed:',error);
  res.status(500).json({error:'Could not create customer'});
 }
});

app.get('/api/customers/reports/due',...khataStaff,async(req,res)=>{
 const cafeId=customerCafeId(req.user);
 if(!Number.isSafeInteger(cafeId)||cafeId<1)return res.status(403).json({error:'Cafe access is not configured for this account'});
 try{
  const [customers]=await pool.query(
   `SELECT c.id,c.customer_name,c.mobile,COALESCE(SUM(l.amount),0) outstanding,
    MAX(CASE WHEN l.entry_type='BILL' THEN l.created_at END) latest_bill_at
    FROM customers c JOIN customer_ledger l ON l.customer_id=c.id AND l.cafe_id=c.cafe_id
    WHERE c.cafe_id=? GROUP BY c.id HAVING outstanding>0 ORDER BY outstanding DESC,c.customer_name`,
   [cafeId]
  );
  const [[summary]]=await pool.query(
   `SELECT COUNT(*) customers_with_due,COALESCE(SUM(outstanding),0) total_outstanding
    FROM (SELECT c.id,COALESCE(SUM(l.amount),0) outstanding
     FROM customers c JOIN customer_ledger l ON l.customer_id=c.id AND l.cafe_id=c.cafe_id
     WHERE c.cafe_id=? GROUP BY c.id HAVING outstanding>0) due_customers`,
   [cafeId]
  );
  res.json({customers,summary});
 }catch(error){console.error('Customer due report failed:',error);res.status(500).json({error:'Could not load the due report'});}
});

app.get('/api/customers/:id',...khataStaff,async(req,res)=>{
 const customerId=Number(req.params.id),cafeId=customerCafeId(req.user);
 if(!Number.isSafeInteger(customerId)||customerId<1)return res.status(400).json({error:'Invalid customer ID'});
 try{
  const [[customer]]=await pool.query(
   `SELECT c.id,c.cafe_id,c.customer_name,c.mobile,c.address,c.notes,c.created_at,c.updated_at,
    COALESCE(SUM(l.amount),0) outstanding,
    COALESCE(SUM(CASE WHEN l.entry_type='BILL' THEN l.amount ELSE 0 END),0) total_bills,
    COALESCE(SUM(CASE WHEN l.entry_type='PAYMENT' THEN -l.amount ELSE 0 END),0) payments_received
    FROM customers c LEFT JOIN customer_ledger l ON l.customer_id=c.id AND l.cafe_id=c.cafe_id
    WHERE c.id=? AND c.cafe_id=? GROUP BY c.id`,
   [customerId,cafeId]
  );
  if(!customer)return res.status(404).json({error:'Customer not found'});
  res.json({customer});
 }catch(error){console.error('Customer details lookup failed:',error);res.status(500).json({error:'Could not load customer details'});}
});

app.get('/api/customers/:id/ledger',...khataStaff,async(req,res)=>{
 const customerId=Number(req.params.id),cafeId=customerCafeId(req.user);
 if(!Number.isSafeInteger(customerId)||customerId<1)return res.status(400).json({error:'Invalid customer ID'});
 try{
  const [[customer]]=await pool.query('SELECT id FROM customers WHERE id=? AND cafe_id=?',[customerId,cafeId]);
  if(!customer)return res.status(404).json({error:'Customer not found'});
  const [entries]=await pool.query(
   `SELECT l.id,l.entry_type,l.bill_id,l.order_id,l.payment_id,l.amount,l.description,l.created_at,
    b.session_id,b.grand_total,b.amount_due,b.payment_status,t.table_name,
    p.method payment_method,p.external_reference
    FROM customer_ledger l LEFT JOIN bills b ON b.id=l.bill_id
    LEFT JOIN customer_sessions s ON s.id=b.session_id
    LEFT JOIN cafe_tables t ON t.id=s.table_id LEFT JOIN payments p ON p.id=l.payment_id
    WHERE l.cafe_id=? AND l.customer_id=? ORDER BY l.created_at DESC,l.id DESC`,
   [cafeId,customerId]
  );
  const [[balance]]=await pool.query('SELECT COALESCE(SUM(amount),0) outstanding FROM customer_ledger WHERE cafe_id=? AND customer_id=?',[cafeId,customerId]);
  res.json({entries,balance:Number(balance.outstanding||0)});
 }catch(error){console.error('Customer ledger lookup failed:',error);res.status(500).json({error:'Could not load the customer ledger'});}
});

app.get('/api/customers/:id/bills',...khataStaff,async(req,res)=>{
 const customerId=Number(req.params.id),cafeId=customerCafeId(req.user);
 if(!Number.isSafeInteger(customerId)||customerId<1)return res.status(400).json({error:'Invalid customer ID'});
 try{
  const [[customer]]=await pool.query('SELECT id FROM customers WHERE id=? AND cafe_id=?',[customerId,cafeId]);
  if(!customer)return res.status(404).json({error:'Customer not found'});
  const [rows]=await pool.query(
   `SELECT b.id bill_id,b.session_id,b.subtotal,b.tax_amount,b.discount,b.grand_total,b.paid_amount,b.amount_due,
    b.payment_status,b.created_at,t.table_name,o.id order_id,o.slip_no,o.status order_status,
    oi.item_name,oi.quantity,oi.unit_price,oi.line_total
    FROM bills b JOIN customer_sessions s ON s.id=b.session_id JOIN cafe_tables t ON t.id=s.table_id
    LEFT JOIN orders o ON o.session_id=s.id LEFT JOIN order_items oi ON oi.order_id=o.id
    WHERE b.cafe_id=? AND b.customer_id=? ORDER BY b.created_at DESC,b.id DESC,o.slip_no,oi.id`,
   [cafeId,customerId]
  );
  const bills=new Map();
  for(const row of rows){
   let bill=bills.get(row.bill_id);
   if(!bill){
    bill={id:row.bill_id,session_id:row.session_id,table_name:row.table_name,subtotal:Number(row.subtotal),
     tax_amount:Number(row.tax_amount),discount:Number(row.discount),grand_total:Number(row.grand_total),
     paid_amount:Number(row.paid_amount),amount_due:Number(row.amount_due),payment_status:row.payment_status,
     created_at:row.created_at,slips:[]};
    bills.set(row.bill_id,bill);
   }
   if(row.order_id){
    let slip=bill.slips.find(item=>item.id===row.order_id);
    if(!slip){slip={id:row.order_id,slip_no:row.slip_no,status:row.order_status,items:[]};bill.slips.push(slip)}
    if(row.item_name)slip.items.push({item_name:row.item_name,quantity:row.quantity,unit_price:row.unit_price,line_total:row.line_total});
   }
  }
  res.json([...bills.values()]);
 }catch(error){console.error('Customer bill history lookup failed:',error);res.status(500).json({error:'Could not load customer bills'});}
});

app.post('/api/bills/:id/mark-due',...khataStaff,async(req,res)=>{
 const billId=Number(req.params.id),customerId=Number(req.body?.customer_id),cafeId=customerCafeId(req.user);
 if(!Number.isSafeInteger(billId)||billId<1)return res.status(400).json({error:'Invalid bill ID'});
 if(!Number.isSafeInteger(customerId)||customerId<1)return res.status(400).json({error:'Choose a customer account'});
 if(req.body?.confirmed!==true)return res.status(400).json({error:'Confirm that this unpaid bill should be added to the customer Khata'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();transaction=true;
  const [[bill]]=await conn.query(
   `SELECT b.id,b.cafe_id,b.customer_id,b.session_id,b.grand_total,b.paid_amount,b.amount_due,b.payment_status,
    s.status session_status,s.final_bill_requested_at,t.table_name,p.id payment_request_id,p.status payment_request_status
    FROM bills b JOIN customer_sessions s ON s.id=b.session_id JOIN cafe_tables t ON t.id=s.table_id
    LEFT JOIN payment_requests p ON p.session_id=s.id
    WHERE b.id=? AND b.cafe_id=? FOR UPDATE`,
   [billId,cafeId]
  );
  if(!bill){await conn.rollback();transaction=false;return res.status(404).json({error:'Bill not found'});}
  const [[customer]]=await conn.query('SELECT id FROM customers WHERE id=? AND cafe_id=? FOR UPDATE',[customerId,cafeId]);
  if(!customer){await conn.rollback();transaction=false;return res.status(404).json({error:'Customer not found'});}
  const [[existingEntry]]=await conn.query(
   "SELECT id,customer_id,amount FROM customer_ledger WHERE cafe_id=? AND bill_id=? AND entry_type='BILL' FOR UPDATE",
   [cafeId,billId]
  );
  if(existingEntry){
   if(Number(existingEntry.customer_id)!==customerId){await conn.rollback();transaction=false;return res.status(409).json({error:'This bill is already assigned to another customer'});}
   await conn.commit();transaction=false;
   return res.json({ok:true,duplicate:true,bill_id:billId,amount_due:Number(existingEntry.amount)});
  }
  if(!['ACTIVE','PAYMENT_REQUESTED'].includes(bill.session_status)||!bill.final_bill_requested_at||!bill.payment_request_id
      ||!['AWAITING_METHOD','REQUESTED','PROOF_UPLOADED'].includes(bill.payment_request_status)
      ||!['UNPAID','PARTIAL'].includes(bill.payment_status)){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'Only an unpaid, requested table bill can be transferred to Khata'});
  }
  const sessionState=await getSessionClosureState(conn,bill.session_id);
  if(sessionState.readiness.pendingOrders||sessionState.readiness.pendingOrderPayments){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'Serve or cancel all orders and resolve all order payments before transferring this bill to Khata.'});
  }
  const amountDue=money(Number(bill.amount_due));
  if(amountDue<=0){await conn.rollback();transaction=false;return res.status(409).json({error:'This bill has no outstanding amount'});}
  const [[slips]]=await conn.query(
   `SELECT GROUP_CONCAT(LPAD(slip_no,2,'0') ORDER BY slip_no SEPARATOR ', ') slip_numbers
    FROM orders WHERE session_id=? AND status<>'CANCELLED'`,
   [bill.session_id]
  );
  const description=`Bill #${bill.id} · ${bill.table_name} · Session ${bill.session_id}${slips.slip_numbers?` · Slip ${slips.slip_numbers}`:''}`;
  await conn.query(
   `INSERT INTO customer_ledger(cafe_id,customer_id,entry_type,bill_id,amount,description,created_by)
    VALUES(?,?,'BILL',?,?,?,?)`,
   [cafeId,customerId,billId,amountDue,description,req.user.id]
  );
  await conn.query(
   "UPDATE bills SET customer_id=?,payment_status=IF(paid_amount>0,'PARTIAL','DUE'),amount_due=? WHERE id=? AND cafe_id=?",
   [customerId,amountDue,billId,cafeId]
  );
  await conn.query(
   "UPDATE payment_requests SET status='DUE',rejection_reason=NULL WHERE id=? AND status<>'VERIFIED'",
   [bill.payment_request_id]
  );
  const resolvedNotifications=await resolveStaffNotifications(conn,{
   cafeId:Number(cafeId),
   sessionId:Number(bill.session_id),
   types:['BILL_REQUESTED','UPI_PAYMENT_REQUESTED','CASH_PAYMENT_REQUESTED']
  });
  await conn.commit();transaction=false;
  publishNotificationChanges('notification:resolved',resolvedNotifications);
  res.json({ok:true,bill_id:billId,customer_id:customerId,amount_due:amountDue});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Khata due rollback failed:',rollbackError)}}
  console.error('Bill to Khata transfer failed:',error);
  if(error.code==='ER_DUP_ENTRY')return res.status(409).json({error:'This bill has already been added to a customer Khata'});
  res.status(500).json({error:'Could not add this bill to Khata'});
 }finally{conn.release();}
});

app.post('/api/admin/payments/:id/settle-with-khata',...khataStaff,async(req,res)=>{
 const paymentRequestId=Number(req.params.id),customerId=Number(req.body?.customer_id);
 if(!Number.isSafeInteger(paymentRequestId)||paymentRequestId<1)return res.status(400).json({error:'Invalid payment request ID'});
 if(req.body?.confirmed!==true)return res.status(400).json({error:'Confirm the received amount and remaining customer Khata balance'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();transaction=true;
  const [[request]]=await conn.query(
   `SELECT p.id,p.session_id,p.method,p.status,p.reference,p.customer_reference,s.status session_status,s.final_bill_requested_at,
    b.id bill_id,b.cafe_id,b.grand_total,b.paid_amount,b.amount_due,b.payment_status
    FROM payment_requests p JOIN customer_sessions s ON s.id=p.session_id
    JOIN bills b ON b.session_id=s.id WHERE p.id=? AND b.cafe_id=? FOR UPDATE`,
   [paymentRequestId,customerCafeId(req.user)]
  );
  if(!request){await conn.rollback();transaction=false;return res.status(404).json({error:'Payment request not found'});}
  if(!['ACTIVE','PAYMENT_REQUESTED'].includes(request.session_status)||!request.final_bill_requested_at
      ||!['AWAITING_METHOD','REQUESTED','PROOF_UPLOADED'].includes(request.status)
      ||!['UNPAID','PARTIAL'].includes(request.payment_status)){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'Only an unpaid, pending table bill can be settled to Khata'});
  }
  const sessionState=await getSessionClosureState(conn,request.session_id);
  if(sessionState.readiness.pendingOrders||sessionState.readiness.pendingOrderPayments){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'Serve or cancel all orders and resolve all order payments before settling this bill to Khata.'});
  }
  const totalOutstanding=money(Number(request.amount_due));
  let settlement;
  try{
   settlement=validateSessionSettlement({
    grandTotal:totalOutstanding,
    paidAmount:req.body?.paid_amount,
    customerId,
    method:request.method
   });
  }catch(validationError){
   await conn.rollback();transaction=false;
   return res.status(400).json({error:validationError.message});
  }
  if(settlement.amountDue<=0){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'Use Verify Payment when the full outstanding amount has been received'});
  }
  const [[customer]]=await conn.query(
   'SELECT id FROM customers WHERE id=? AND cafe_id=? FOR UPDATE',
   [customerId,request.cafe_id]
  );
  if(!customer){await conn.rollback();transaction=false;return res.status(404).json({error:'Customer not found'});}
  const [[existingEntry]]=await conn.query(
   "SELECT id FROM customer_ledger WHERE cafe_id=? AND bill_id=? AND entry_type='BILL' FOR UPDATE",
   [request.cafe_id,request.bill_id]
  );
  if(existingEntry){await conn.rollback();transaction=false;return res.status(409).json({error:'This bill has already been added to a customer Khata'});}
  if(settlement.paid>0){
   await conn.query(
    `INSERT INTO payments(cafe_id,payment_request_id,session_id,method,amount,reference,external_reference,verified_by,verified_at)
     VALUES(?,?,?,?,?,?,?,?,NOW())`,
    [request.cafe_id,request.id,request.session_id,request.method,settlement.paid,request.reference,request.customer_reference,req.user.id]
   );
  }
  const [[slips]]=await conn.query(
   `SELECT GROUP_CONCAT(LPAD(slip_no,2,'0') ORDER BY slip_no SEPARATOR ', ') slip_numbers
    FROM orders WHERE session_id=? AND status<>'CANCELLED'`,
   [request.session_id]
  );
  const description=`Bill #${request.bill_id} · ${settlement.paid>0?`${request.method} received ${money(settlement.paid)} · `:''}Session ${request.session_id}${slips.slip_numbers?` · Slip ${slips.slip_numbers}`:''}`;
  await conn.query(
   `INSERT INTO customer_ledger(cafe_id,customer_id,entry_type,bill_id,amount,description,created_by)
    VALUES(?,?,'BILL',?,?,?,?)`,
   [request.cafe_id,customerId,request.bill_id,settlement.amountDue,description,req.user.id]
  );
  await conn.query(
   `UPDATE bills SET customer_id=?,paid_amount=paid_amount+?,amount_due=?,
    payment_status=IF(? > 0,'PARTIAL','DUE'),payment_method=?,paid_at=NULL WHERE id=? AND cafe_id=?`,
   [customerId,settlement.paid,settlement.amountDue,settlement.paid,settlement.paid>0?request.method:null,request.bill_id,request.cafe_id]
  );
  await conn.query(
   "UPDATE payment_requests SET status='DUE',verified_by=?,verified_at=IF(? > 0,NOW(),NULL),rejection_reason=NULL WHERE id=?",
   [settlement.paid>0?req.user.id:null,settlement.paid,request.id]
  );
  const resolvedNotifications=await resolveStaffNotifications(conn,{
   cafeId:Number(request.cafe_id),
   sessionId:Number(request.session_id),
   types:['BILL_REQUESTED','UPI_PAYMENT_REQUESTED','CASH_PAYMENT_REQUESTED']
  });
  await conn.commit();transaction=false;
  publishNotificationChanges('notification:resolved',resolvedNotifications);
  res.json({
   ok:true,
   bill_id:Number(request.bill_id),
   customer_id:customerId,
   paid_amount:settlement.paid,
   amount_due:settlement.amountDue
  });
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Partial payment rollback failed:',rollbackError)}}
  console.error('Partial payment and Khata settlement failed:',error);
  if(error.code==='ER_DUP_ENTRY')return res.status(409).json({error:'This payment or bill was already recorded'});
  res.status(500).json({error:'Could not settle this payment and Khata balance'});
 }finally{conn.release();}
});

app.post('/api/customers/:id/receive-payment',...khataStaff,async(req,res)=>{
 const customerId=Number(req.params.id),cafeId=customerCafeId(req.user),amount=money(Number(req.body?.amount));
 const method=String(req.body?.method||'').toUpperCase(),externalReference=String(req.body?.reference||'').trim();
 const idempotencyKey=String(req.body?.idempotency_key||'');
 if(!Number.isSafeInteger(customerId)||customerId<1)return res.status(400).json({error:'Invalid customer ID'});
 if(!Number.isFinite(amount)||amount<=0)return res.status(400).json({error:'Enter a payment amount greater than zero'});
 if(!['CASH','UPI','CARD','OTHER'].includes(method))return res.status(400).json({error:'Choose Cash, UPI, Card or Other'});
 if(externalReference.length>255)return res.status(400).json({error:'Payment reference is too long'});
 if(!/^[0-9a-f-]{36}$/i.test(idempotencyKey))return res.status(400).json({error:'A unique payment request ID is required'});
 if(req.body?.confirmed!==true)return res.status(400).json({error:'Confirm that the cash receipt or bank/UPI credit was verified'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();transaction=true;
  const [[customer]]=await conn.query('SELECT id FROM customers WHERE id=? AND cafe_id=? FOR UPDATE',[customerId,cafeId]);
  if(!customer){await conn.rollback();transaction=false;return res.status(404).json({error:'Customer not found'});}
  const [[duplicate]]=await conn.query(
   `SELECT l.id,l.customer_id,l.amount,p.method,p.external_reference
    FROM customer_ledger l LEFT JOIN payments p ON p.id=l.payment_id
    WHERE l.cafe_id=? AND l.idempotency_key=? FOR UPDATE`,
   [cafeId,idempotencyKey]
  );
  if(duplicate){
   if(Number(duplicate.customer_id)!==customerId||money(-Number(duplicate.amount))!==amount
      ||duplicate.method!==method||(duplicate.external_reference||'')!==externalReference){
    await conn.rollback();transaction=false;
    return res.status(409).json({error:'This payment request ID was already used for a different payment'});
   }
   const [[balance]]=await conn.query('SELECT COALESCE(SUM(amount),0) outstanding FROM customer_ledger WHERE cafe_id=? AND customer_id=?',[cafeId,customerId]);
   await conn.commit();transaction=false;
   return res.json({ok:true,duplicate:true,payment_id:duplicate.id,balance:Number(balance.outstanding||0)});
  }
  const [[balanceRow]]=await conn.query(
   'SELECT COALESCE(SUM(amount),0) outstanding FROM customer_ledger WHERE cafe_id=? AND customer_id=?',
   [cafeId,customerId]
  );
  const balance=money(Number(balanceRow.outstanding||0));
  if(balance<=0||amount>balance){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'Payment cannot exceed the current outstanding balance'});
  }
  const [dueBills]=await conn.query(
   `SELECT id,session_id,paid_amount,amount_due FROM bills
    WHERE cafe_id=? AND customer_id=? AND payment_status IN ('DUE','PARTIAL')
    ORDER BY created_at,id FOR UPDATE`,
   [cafeId,customerId]
  );
  const sessionIdByBillId=new Map(dueBills.map(bill=>[Number(bill.id),Number(bill.session_id)]));
  let allocations;
  try{allocations=allocateCustomerPayment(amount,dueBills)}
  catch(allocationError){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:allocationError.message});
  }
  const paymentReference=crypto.randomUUID();
  const [payment]=await conn.query(
   `INSERT INTO payments(payment_request_id,session_id,customer_id,payment_type,idempotency_key,external_reference,
    method,amount,reference,verified_by,verified_at)
    VALUES(NULL,NULL,?,'KHATA',?,?,?,?,?,?,NOW())`,
   [customerId,idempotencyKey,externalReference||null,method,amount,paymentReference,req.user.id]
  );
  await conn.query(
   `INSERT INTO customer_ledger(cafe_id,customer_id,entry_type,payment_id,amount,description,idempotency_key,created_by)
    VALUES(?,?,'PAYMENT',?,?,?, ?,?)`,
   [cafeId,customerId,payment.insertId,-amount,
    `Payment received · ${method}${externalReference?` · Ref ${externalReference}`:''}`,
    idempotencyKey,req.user.id]
  );
  const closures=[];
  for(const allocation of allocations){
   await conn.query(
    `UPDATE bills SET paid_amount=?,amount_due=?,payment_status=?,payment_method=NULL,
     paid_at=IF(?='PAID',NOW(),NULL) WHERE id=? AND cafe_id=? AND customer_id=?`,
    [allocation.paid_amount,allocation.amount_due,allocation.payment_status,allocation.payment_status,
     allocation.id,cafeId,customerId]
   );
   const sessionId=sessionIdByBillId.get(Number(allocation.id));
   if(Number(allocation.amount_due)===0&&sessionId){
    if(closure.closed)closures.push(closure);
   }
  }
  await conn.commit();transaction=false;
  closures.forEach(publishSessionClosure);
  res.json({ok:true,payment_id:payment.insertId,amount,balance:money(balance-amount),closed_sessions:closures.length});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Customer payment rollback failed:',rollbackError)}}
  console.error('Customer Khata payment failed:',error);
  if(error.code==='ER_DUP_ENTRY')return res.status(409).json({error:'This payment request was already processed'});
  res.status(500).json({error:'Could not record this customer payment'});
 }finally{conn.release();}
});

app.post('/api/admin/payments/:id/verify',...admin,async(req,res)=>{
 const paymentRequestId=Number(req.params.id);
 if(!Number.isSafeInteger(paymentRequestId)||paymentRequestId<1)return res.status(400).json({error:'Invalid payment request ID'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();
  transaction=true;
  const [requests]=await conn.query(
   `SELECT p.id,p.session_id,p.method,p.status,p.reference,p.customer_reference,
    s.status session_status,s.final_bill_requested_at,b.cafe_id,b.grand_total,b.paid_amount,b.amount_due,b.payment_status
    FROM payment_requests p JOIN customer_sessions s ON s.id=p.session_id
    JOIN bills b ON b.session_id=s.id WHERE p.id=? AND b.cafe_id=? FOR UPDATE`,
   [paymentRequestId,req.user.cafe_id]
  );
  const request=requests[0];
  if(!request){await conn.rollback();transaction=false;return res.status(404).json({error:'Payment request not found'});}
  if(request.status==='VERIFIED'||request.payment_status==='PAID'){
   await conn.rollback();transaction=false;return res.status(409).json({error:'This payment has already been verified'});
  }
  if(!['CASH','UPI'].includes(request.method)){
   await conn.rollback();transaction=false;return res.status(409).json({error:'Choose a payment method before verification'});
  }
  if(!['REQUESTED','PROOF_UPLOADED'].includes(request.status)
     ||!['ACTIVE','PAYMENT_REQUESTED'].includes(request.session_status)
     ||!request.final_bill_requested_at){
   await conn.rollback();transaction=false;return res.status(409).json({error:'This session has no payable request'});
  }
  const sessionState=await getSessionClosureState(conn,request.session_id);
  if(sessionState.readiness.pendingOrders||sessionState.readiness.pendingOrderPayments){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'Serve or cancel all orders and resolve all order payments before verifying this bill.'});
  }
  const amount=money(Number(request.amount_due));
  if(amount<=0){await conn.rollback();transaction=false;return res.status(400).json({error:'Cannot verify a zero-value bill'});}
  await conn.query(
   'INSERT INTO payments(cafe_id,payment_request_id,session_id,method,amount,reference,external_reference,verified_by,verified_at) VALUES(?,?,?,?,?,?,?,?,NOW())',
   [request.cafe_id,request.id,request.session_id,request.method,amount,request.reference,request.customer_reference,req.user.id]
  );
  await conn.query(
   "UPDATE payment_requests SET status='VERIFIED',verified_by=?,verified_at=NOW(),rejection_reason=NULL WHERE id=?",
   [req.user.id,request.id]
  );
  await conn.query(
   "UPDATE bills SET payment_status='PAID',payment_method=?,paid_amount=paid_amount+?,amount_due=0,paid_at=NOW() WHERE session_id=? AND cafe_id=?",
   [request.method,amount,request.session_id,request.cafe_id]
  );
  const closure=await closeSessionIfEligible(conn,Number(request.session_id),{source:'AUTO'});
  const resolvedNotifications=closure.closed?[]:await resolveStaffNotifications(conn,{
   cafeId:Number(request.cafe_id),
   sessionId:Number(request.session_id),
   types:['BILL_REQUESTED','UPI_PAYMENT_REQUESTED','CASH_PAYMENT_REQUESTED']
  });
  await conn.commit();
  transaction=false;
  publishNotificationChanges('notification:resolved',resolvedNotifications);
  publishSessionClosure(closure);
  io.to(`staff:${Number(request.cafe_id)}`).emit('payment:confirmed',{
   payment_request_id:Number(request.id),
   session_id:Number(request.session_id),
   method:request.method,
   amount
  });
  res.json({ok:true,verified_amount:amount,session_closed:closure.closed});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Payment verification rollback failed:',rollbackError)}}
  console.error('Payment verification failed:',error);
  res.status(500).json({error:'Could not verify this payment'});
 }finally{conn.release();}
});

app.post('/api/admin/payments/:id/reject',...admin,async(req,res)=>{
 const paymentRequestId=Number(req.params.id);
 if(!Number.isSafeInteger(paymentRequestId)||paymentRequestId<1)return res.status(400).json({error:'Invalid payment request ID'});
 const reason=String(req.body?.reason||'').trim().slice(0,255)||null;
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();transaction=true;
  const [[request]]=await conn.query(
   `SELECT p.id,p.session_id,b.cafe_id FROM payment_requests p JOIN bills b ON b.session_id=p.session_id
    WHERE p.id=? AND b.cafe_id=? AND p.status IN ('REQUESTED','PROOF_UPLOADED') FOR UPDATE`,
   [paymentRequestId,req.user.cafe_id]
  );
  if(!request){await conn.rollback();transaction=false;return res.status(404).json({error:'Pending payment request not found'});}
  await conn.query(
   "UPDATE payment_requests SET status='REJECTED',rejection_reason=? WHERE id=?",
   [reason,paymentRequestId]
  );
  const resolvedNotifications=await resolveStaffNotifications(conn,{
   cafeId:Number(request.cafe_id),
   paymentRequestId:Number(request.id),
   types:['UPI_PAYMENT_REQUESTED','CASH_PAYMENT_REQUESTED']
  });
  await conn.commit();transaction=false;
  publishNotificationChanges('notification:resolved',resolvedNotifications);
  res.json({ok:true});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Payment rejection rollback failed:',rollbackError)}}
  console.error('Payment rejection failed:',error);
  res.status(500).json({error:'Could not reject this payment'});
 }finally{conn.release();}
});

app.get('/api/admin/order-payments/pending',...admin,async(req,res)=>{
 const [rows]=await pool.query(
  `SELECT opr.id attempt_id,opr.checkout_id,opr.cafe_id,opr.session_id,opr.method,opr.status,
   opr.reference,opr.customer_reference,opr.amount,opr.requested_at,opr.submitted_at,
   opr.verified_at,opr.rejection_reason,opr.cancelled_at,opr.late_payment_at,
   opr.order_id,opr.order_number,t.table_name,
   (SELECT GROUP_CONCAT(DISTINCT c.customer_name SEPARATOR ', ')
    FROM customer_sessions cs JOIN bills b ON b.session_id=cs.id
    JOIN customers c ON c.id=b.customer_id AND c.cafe_id=?
    WHERE cs.id=opr.session_id) customer_name
   FROM order_payment_requests opr
   JOIN cafe_tables t ON t.id=opr.table_id
   WHERE opr.cafe_id=? AND opr.status IN
    ('PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING')
   ORDER BY opr.requested_at DESC,opr.id DESC`,
  [req.user.cafe_id,req.user.cafe_id]
 );
 res.json({order_payment_requests:rows.map(row=>({
  ...row,
  id:Number(row.attempt_id),
  session_id:row.session_id?Number(row.session_id):null,
  order_id:row.order_id?Number(row.order_id):null,
  amount:Number(row.amount)
 }))});
});

app.post('/api/admin/order-payments/:id/verify',...admin,async(req,res)=>{
 const requestId=Number(req.params.id);
 if(!Number.isSafeInteger(requestId)||requestId<1)return res.status(400).json({error:'Invalid order payment request ID'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();transaction=true;
  const [[attempt]]=await conn.query(
   'SELECT table_id FROM order_payment_requests WHERE id=? AND cafe_id=?',
   [requestId,req.user.cafe_id]
  );
  if(!attempt){await conn.rollback();transaction=false;return res.status(404).json({error:'Order payment request not found'});}
  await conn.query(
   'SELECT id FROM cafe_tables WHERE id=? AND cafe_id=? FOR UPDATE',
   [attempt.table_id,req.user.cafe_id]
  );
  const [[request]]=await conn.query(
   `SELECT p.*,s.status session_status,s.final_bill_requested_at,s.session_code,t.table_name,t.id table_id
    FROM order_payment_requests p LEFT JOIN customer_sessions s ON s.id=p.session_id
    JOIN cafe_tables t ON t.id=p.table_id
    WHERE p.id=? AND p.cafe_id=? FOR UPDATE`,
   [requestId,req.user.cafe_id]
  );
  if(!request){await conn.rollback();transaction=false;return res.status(404).json({error:'Order payment request not found'});}
  if(!request.billing_snapshot){
   const [[savedSnapshot]]=await conn.query(
    `SELECT snapshot FROM billing_order_snapshots
     WHERE order_payment_request_id=? OR checkout_id=? ORDER BY id DESC LIMIT 1`,
    [request.id,request.checkout_id]
   );
   if(savedSnapshot?.snapshot){
    request.billing_snapshot=savedSnapshot.snapshot;
    await conn.query('UPDATE order_payment_requests SET billing_snapshot=? WHERE id=?',[savedSnapshot.snapshot,request.id]);
   }
  }
  if(['VERIFIED','RECEIVED','KHATA_APPROVED','NO_PAYMENT_REQUIRED'].includes(request.status)&&request.order_id){
   await conn.commit();transaction=false;
   return res.json({ok:true,duplicate:true,order_id:Number(request.order_id),order_number:request.order_number});
  }
  const pendingStatus=request.method==='CASH'
   ?['CASH_PENDING','SUBMITTED'].includes(request.status)
   :request.method==='UPI'&&request.status==='SUBMITTED';
  if(!pendingStatus||(request.session_id&&(request.session_status!=='ACTIVE'||request.final_bill_requested_at))){
   await conn.rollback();transaction=false;return res.status(409).json({error:'Only a pending payment attempt can be verified'});
  }
  const amount=money(request.amount);
  if(amount<=0){await conn.rollback();transaction=false;return res.status(400).json({error:'Cannot verify a zero-value order payment'});}
  const confirmedAmount=Number(request.method==='CASH'?req.body?.received_amount:req.body?.verified_amount);
  if(!Number.isFinite(confirmedAmount)||confirmedAmount<0){
   await conn.rollback();transaction=false;
   return res.status(400).json({error:request.method==='CASH'?'Enter the cash amount physically received':'Enter the amount verified in the bank/UPI account'});
  }
  const cashWithKhata=request.method==='CASH'&&req.body?.khata_customer_id!==undefined;
  const khataDue=cashWithKhata?money(amount-confirmedAmount):0;
  if(cashWithKhata&&(confirmedAmount<=0||khataDue<=0)){
   await conn.rollback();transaction=false;
   return res.status(400).json({error:'Cash plus Khata must include a positive cash payment and a positive outstanding amount'});
  }
  if(cashWithKhata&&khataDue>0){
   const khataCustomerId=Number(req.body.khata_customer_id);
   if(!Number.isSafeInteger(khataCustomerId)||khataCustomerId<1){
    await conn.rollback();transaction=false;
    return res.status(400).json({error:'Choose a customer Khata account for the remaining due'});
   }
   const [[billingLatest]]=await conn.query(
    'SELECT config FROM billing_config_versions WHERE cafe_id=? ORDER BY version_number DESC LIMIT 1',
    [request.cafe_id]
   );
   const billingConfig=billingLatest
    ?typeof billingLatest.config==='string'?JSON.parse(billingLatest.config):billingLatest.config
    :{};
   if(billingConfig.khata_enabled===false){
    await conn.rollback();transaction=false;
    return res.status(409).json({error:'Khata credit is disabled by the cafe'});
   }
   const [[customer]]=await conn.query(
    'SELECT id FROM customers WHERE id=? AND cafe_id=? FOR UPDATE',
    [khataCustomerId,request.cafe_id]
   );
   if(!customer){
    await conn.rollback();transaction=false;
    return res.status(404).json({error:'Customer Khata account not found'});
   }
   const creditLimitPaise=billingConfig.khata_credit_limit_paise==null
    ?null:Number(billingConfig.khata_credit_limit_paise);
   if(creditLimitPaise!==null&&Number.isFinite(creditLimitPaise)&&creditLimitPaise>=0){
    const [[balance]]=await conn.query(
     'SELECT COALESCE(SUM(amount),0) outstanding FROM customer_ledger WHERE cafe_id=? AND customer_id=?',
     [request.cafe_id,khataCustomerId]
    );
    if(money(balance.outstanding)+khataDue>money(creditLimitPaise/100)){
     await conn.rollback();transaction=false;
     return res.status(409).json({error:'This order would exceed the customer Khata credit limit'});
    }
   }
  }else if(request.method==='CASH'&&paiseFromNumber(confirmedAmount)<paiseFromNumber(amount)){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:`Cash received cannot be less than the payable amount of ${money(amount).toFixed(2)}. Add the remaining amount to Khata.`});
  }else if(request.method==='UPI'&&paiseFromNumber(confirmedAmount)!==paiseFromNumber(amount)){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:`The confirmed amount must match the payable amount of ${money(amount).toFixed(2)}`});
  }
  const estimatedMinutes=Number(req.body?.estimated_minutes);
  const estimatedSeconds=req.body?.estimated_seconds===undefined?0:Number(req.body.estimated_seconds);
  const estimatedDurationSeconds=estimatedMinutes*60+estimatedSeconds;
  if(!Number.isInteger(estimatedMinutes)||estimatedMinutes<0
    ||!Number.isInteger(estimatedSeconds)||estimatedSeconds<0||estimatedSeconds>59
    ||estimatedDurationSeconds<1||estimatedDurationSeconds>14400){
   await conn.rollback();transaction=false;
   return res.status(400).json({error:'Set a preparation duration from 1 second to 4 hours'});
  }
  const session=await createOrJoinSessionForConfirmedOrder(conn,request.table_id);
  request.session_id=Number(session.id);
  await conn.query('UPDATE order_payment_requests SET session_id=? WHERE id=?',[session.id,request.id]);
  const order=await createVerifiedOrder(conn,request,req.user.id,estimatedMinutes,estimatedSeconds);
  await conn.query(
   'INSERT INTO session_ordering_clients(session_id,client_token) VALUES(?,?) ON DUPLICATE KEY UPDATE id=id',
   [request.session_id,request.client_token]
  );
  await conn.query(
   `INSERT INTO payments(cafe_id,session_id,payment_type,idempotency_key,external_reference,method,amount,reference,order_payment_request_id,order_id,verified_by,verified_at)
    VALUES(?,?,'ORDER',?,?,?,?,?,?,?,?,NOW())`,
   [
    request.cafe_id,request.session_id,request.client_request_id,request.customer_reference,
    request.method,request.method==='CASH'?money(confirmedAmount):amount,request.reference,request.id,order.orderId,req.user.id
   ]
  );
  const paymentAmount=request.method==='CASH'&&!cashWithKhata?amount:request.method==='CASH'?money(confirmedAmount):amount;
  const changeReturned=request.method==='CASH'?money(Math.max(0,confirmedAmount-amount)):0;
  await conn.query(
   `UPDATE bills SET amount_due=GREATEST(grand_total-(paid_amount+?),0),
    payment_status=CASE WHEN paid_amount+?>=grand_total THEN 'PAID'
     WHEN paid_amount+?>0 THEN 'PARTIAL' ELSE 'UNPAID' END,
    payment_method=?,paid_at=IF(paid_amount+?>=grand_total,NOW(),paid_at),
    paid_amount=paid_amount+?
    WHERE session_id=? AND cafe_id=?`,
   [paymentAmount,paymentAmount,paymentAmount,request.method,paymentAmount,paymentAmount,request.session_id,request.cafe_id]
  );
  if(cashWithKhata&&khataDue>0){
   const khataCustomerId=Number(req.body.khata_customer_id);
   const [[bill]]=await conn.query(
    'SELECT id,customer_id FROM bills WHERE session_id=? AND cafe_id=? FOR UPDATE',
    [request.session_id,request.cafe_id]
   );
   if(!bill){throw new Error('The table bill could not be found for the Khata balance');}
   if(bill.customer_id&&Number(bill.customer_id)!==khataCustomerId){
    await conn.rollback();transaction=false;
    return res.status(409).json({error:'This table session is already assigned to another Khata customer'});
   }
   const [[existingEntry]]=await conn.query(
    "SELECT id,customer_id FROM customer_ledger WHERE cafe_id=? AND bill_id=? AND entry_type='BILL' FOR UPDATE",
    [request.cafe_id,bill.id]
   );
   if(existingEntry&&Number(existingEntry.customer_id)!==khataCustomerId){
    await conn.rollback();transaction=false;
    return res.status(409).json({error:'This table bill is already assigned to another Khata customer'});
   }
   if(existingEntry){
    await conn.query(
     'UPDATE customer_ledger SET amount=amount+?,description=CONCAT(description,?) WHERE id=?',
     [khataDue,` · Cash order due ${order.orderNumber}`,existingEntry.id]
    );
   }else{
    await conn.query(
     `INSERT INTO customer_ledger(cafe_id,customer_id,entry_type,bill_id,amount,description,created_by)
      VALUES(?,?,'BILL',?,?,?,?)`,
     [request.cafe_id,khataCustomerId,bill.id,khataDue,`Cash order due · ${request.table_name}`,req.user.id]
    );
   }
   await conn.query(
    'UPDATE bills SET customer_id=?,amount_due=GREATEST(grand_total-paid_amount,0) WHERE id=?',
    [khataCustomerId,bill.id]
   );
  }
  await conn.query(
   `UPDATE order_payment_requests SET status=?,order_id=?,verified_by=?,verified_at=NOW(),rejection_reason=NULL
    WHERE id=? AND status=?`,
   [request.method==='CASH'?'RECEIVED':'VERIFIED',order.orderId,req.user.id,request.id,request.status]
  );
  const resolvedNotifications=await resolveStaffNotifications(conn,{
   cafeId:Number(request.cafe_id),
   orderPaymentRequestId:Number(request.id),
   types:['ORDER_PAYMENT_REQUESTED']
  });
  await conn.commit();transaction=false;
  publishNotificationChanges('notification:resolved',resolvedNotifications);
  publishOrderEvent('order:created',session.id,{
   order_id:order.orderId,
   session_id:Number(session.id),
   slip_no:order.slipNo,
   order_number:order.orderNumber,
   status:'ACCEPTED',
   estimated_minutes:estimatedMinutes,
   estimated_seconds:estimatedSeconds,
   estimated_seconds:estimatedSeconds
  });
  publishOrderEvent('order:accepted',session.id,{
   order_id:order.orderId,session_id:Number(session.id),slip_no:order.slipNo,
   order_number:order.orderNumber,status:'ACCEPTED',estimated_minutes:estimatedMinutes,
   estimated_seconds:estimatedSeconds
  });
  publishOrderEvent('order:progress',session.id,{
   order_id:order.orderId,session_id:Number(session.id),slip_no:order.slipNo,
   order_number:order.orderNumber,status:'ACCEPTED',estimated_minutes:estimatedMinutes,
   estimated_seconds:estimatedSeconds
  });
  io.to(`staff:${Number(request.cafe_id)}`).emit('payment:confirmed',{
   order_payment_request_id:Number(request.id),
   order_id:order.orderId,
   session_id:Number(session.id),
   method:request.method,
   amount:paymentAmount,
   khata_due:khataDue
  });
  res.json({
   ok:true,
   verified_amount:paymentAmount,
   khata_due:khataDue,
   change_returned:changeReturned,
   payment_status:request.method==='CASH'?'RECEIVED':'VERIFIED',
   order_id:order.orderId,
   order_number:order.orderNumber,
   session_code:session.session_code,
   order_status:'ACCEPTED',
   estimated_minutes:estimatedMinutes
  });
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Order payment verification rollback failed:',rollbackError)}}
  console.error('Order payment verification failed:',error);
  if(error.code==='ER_DUP_ENTRY')return res.status(409).json({error:'This payment request has already created an order'});
  res.status(500).json({error:'Could not verify this order payment'});
 }finally{conn.release();}
});

app.post('/api/admin/order-payments/:id/approve-khata',...admin,async(req,res)=>{
 const requestId=Number(req.params.id),customerId=Number(req.body?.customer_id);
 if(!Number.isSafeInteger(requestId)||requestId<1)return res.status(400).json({error:'Invalid order payment request ID'});
 if(!Number.isSafeInteger(customerId)||customerId<1)return res.status(400).json({error:'Choose a customer Khata account'});
 if(req.body?.confirmed!==true)return res.status(400).json({error:'Confirm that this order should be charged to the selected customer Khata'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();transaction=true;
  const [[attempt]]=await conn.query(
   'SELECT table_id FROM order_payment_requests WHERE id=? AND cafe_id=?',
   [requestId,customerCafeId(req.user)]
  );
  if(!attempt){await conn.rollback();transaction=false;return res.status(404).json({error:'Khata order request not found'});}
  await conn.query(
   'SELECT id FROM cafe_tables WHERE id=? AND cafe_id=? FOR UPDATE',
   [attempt.table_id,customerCafeId(req.user)]
  );
  const [[request]]=await conn.query(
   `SELECT p.*,s.status session_status,s.final_bill_requested_at,t.table_name
    FROM order_payment_requests p
    LEFT JOIN customer_sessions s ON s.id=p.session_id
    JOIN cafe_tables t ON t.id=p.table_id
    WHERE p.id=? AND p.cafe_id=? FOR UPDATE`,
   [requestId,customerCafeId(req.user)]
  );
  if(!request){await conn.rollback();transaction=false;return res.status(404).json({error:'Khata order request not found'});}
  if(request.status==='KHATA_APPROVED'&&request.order_id){
   await conn.commit();transaction=false;
   return res.json({ok:true,duplicate:true,order_id:Number(request.order_id),order_number:request.order_number});
  }
  if(request.method!=='KHATA'||request.status!=='KHATA_PENDING'
    ||(request.session_id&&(request.session_status!=='ACTIVE'||request.final_bill_requested_at))){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'Only a pending Khata request can be approved'});
  }
  const estimatedMinutes=Number(req.body?.estimated_minutes);
  const estimatedSeconds=req.body?.estimated_seconds===undefined?0:Number(req.body.estimated_seconds);
  const estimatedDurationSeconds=estimatedMinutes*60+estimatedSeconds;
  if(!Number.isInteger(estimatedMinutes)||estimatedMinutes<0
    ||!Number.isInteger(estimatedSeconds)||estimatedSeconds<0||estimatedSeconds>59
    ||estimatedDurationSeconds<1||estimatedDurationSeconds>14400){
   await conn.rollback();transaction=false;
   return res.status(400).json({error:'Set a preparation duration from 1 second to 4 hours'});
  }
  const amount=money(request.amount);
  if(amount<=0){
   await conn.rollback();transaction=false;
   return res.status(400).json({error:'A zero-value order does not require Khata approval'});
  }
  const [[billingLatest]]=await conn.query(
   'SELECT config FROM billing_config_versions WHERE cafe_id=? ORDER BY version_number DESC LIMIT 1',
   [request.cafe_id]
  );
  const billingConfig=billingLatest
   ?typeof billingLatest.config==='string'?JSON.parse(billingLatest.config):billingLatest.config
   :{};
  if(billingConfig.khata_enabled===false){
   await conn.rollback();transaction=false;return res.status(409).json({error:'Khata credit is disabled by the cafe'});
  }
  const [[customer]]=await conn.query(
   'SELECT id,customer_name FROM customers WHERE id=? AND cafe_id=? FOR UPDATE',
   [customerId,request.cafe_id]
  );
  if(!customer){await conn.rollback();transaction=false;return res.status(404).json({error:'Customer Khata account not found'});}
  const creditLimitPaise=billingConfig.khata_credit_limit_paise==null
   ?null:Number(billingConfig.khata_credit_limit_paise);
  if(creditLimitPaise!==null&&Number.isFinite(creditLimitPaise)&&creditLimitPaise>=0){
   const [[balance]]=await conn.query(
    'SELECT COALESCE(SUM(amount),0) outstanding FROM customer_ledger WHERE cafe_id=? AND customer_id=?',
    [request.cafe_id,customerId]
   );
   if(money(balance.outstanding)+money(request.amount)>money(creditLimitPaise/100)){
    await conn.rollback();transaction=false;
    return res.status(409).json({error:'This order would exceed the customer Khata credit limit'});
   }
  }
  const session=await createOrJoinSessionForConfirmedOrder(conn,request.table_id);
  request.session_id=Number(session.id);
  await conn.query('UPDATE order_payment_requests SET session_id=? WHERE id=?',[session.id,request.id]);
  const order=await createVerifiedOrder(conn,request,req.user.id,estimatedMinutes,estimatedSeconds);
  await conn.query(
   'INSERT INTO session_ordering_clients(session_id,client_token) VALUES(?,?) ON DUPLICATE KEY UPDATE id=id',
   [session.id,request.client_token]
  );
  const [[bill]]=await conn.query(
   'SELECT id,cafe_id,customer_id,grand_total,paid_amount FROM bills WHERE session_id=? FOR UPDATE',
   [session.id]
  );
  if(bill.customer_id&&Number(bill.customer_id)!==customerId){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'This table session is already assigned to another Khata customer'});
  }
  const [[existingEntry]]=await conn.query(
   "SELECT id,customer_id,amount FROM customer_ledger WHERE cafe_id=? AND bill_id=? AND entry_type='BILL' FOR UPDATE",
   [request.cafe_id,bill.id]
  );
  if(existingEntry&&Number(existingEntry.customer_id)!==customerId){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'This table bill is already assigned to another Khata customer'});
  }
  const amountDue=money(request.amount);
  const description=`Order ${order.order_number} · ${request.table_name}`;
  if(existingEntry){
   await conn.query(
    'UPDATE customer_ledger SET amount=amount+?,description=CONCAT(description,?) WHERE id=?',
    [amountDue,` · ${description}`,existingEntry.id]
   );
  }else{
   await conn.query(
    `INSERT INTO customer_ledger(cafe_id,customer_id,entry_type,bill_id,amount,description,created_by)
     VALUES(?,?,'BILL',?,?,?,?)`,
    [request.cafe_id,customerId,bill.id,amountDue,description,req.user.id]
   );
  }
  await conn.query(
   `UPDATE bills SET customer_id=?,payment_status=IF(paid_amount>0,'PARTIAL','DUE'),
    amount_due=GREATEST(grand_total-paid_amount,0) WHERE id=? AND cafe_id=?`,
   [customerId,bill.id,request.cafe_id]
  );
  await conn.query(
   `UPDATE order_payment_requests SET status='KHATA_APPROVED',order_id=?,verified_by=?,verified_at=NOW(),
    rejection_reason=NULL WHERE id=? AND status='KHATA_PENDING'`,
   [order.orderId,req.user.id,request.id]
  );
  const resolvedNotifications=await resolveStaffNotifications(conn,{
   cafeId:Number(request.cafe_id),orderPaymentRequestId:Number(request.id),types:['ORDER_PAYMENT_REQUESTED']
  });
  await conn.commit();transaction=false;
  publishNotificationChanges('notification:resolved',resolvedNotifications);
  publishOrderEvent('order:created',session.id,{
   order_id:order.orderId,session_id:Number(session.id),slip_no:order.slipNo,
   order_number:order.orderNumber,status:'ACCEPTED',payment_status:'KHATA_APPROVED',
   estimated_minutes:estimatedMinutes,estimated_seconds:estimatedSeconds
  });
  publishOrderEvent('order:accepted',session.id,{
   order_id:order.orderId,session_id:Number(session.id),slip_no:order.slipNo,
   order_number:order.orderNumber,status:'ACCEPTED',payment_status:'KHATA_APPROVED',
   estimated_minutes:estimatedMinutes,estimated_seconds:estimatedSeconds
  });
  publishOrderEvent('order:progress',session.id,{
   order_id:order.orderId,session_id:Number(session.id),slip_no:order.slipNo,
   order_number:order.orderNumber,status:'ACCEPTED',payment_status:'KHATA_APPROVED',
   estimated_minutes:estimatedMinutes,estimated_seconds:estimatedSeconds
  });
  res.json({
   ok:true,order_id:order.orderId,order_number:order.orderNumber,
   session_code:session.session_code,payment_status:'KHATA_APPROVED',
   order_status:'ACCEPTED',estimated_minutes:estimatedMinutes,estimated_seconds:estimatedSeconds
  });
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Khata order approval rollback failed:',rollbackError)}}
  console.error('Khata order approval failed:',error);
  if(error.code==='ER_DUP_ENTRY')return res.status(409).json({error:'This Khata order was already recorded'});
  res.status(500).json({error:'Could not approve this Khata order'});
 }finally{conn.release();}
});

app.post('/api/admin/order-payments/:id/reject',...admin,async(req,res)=>{
 const requestId=Number(req.params.id);
 if(!Number.isSafeInteger(requestId)||requestId<1)return res.status(400).json({error:'Invalid order payment request ID'});
 const reason=String(req.body?.reason||'').trim().slice(0,255)||null;
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();transaction=true;
  const [[request]]=await conn.query(
   `SELECT id,cafe_id FROM order_payment_requests
   WHERE id=? AND cafe_id=? AND status IN ('PENDING','SUBMITTED','CASH_PENDING','KHATA_PENDING') FOR UPDATE`,
   [requestId,req.user.cafe_id]
  );
  if(!request){await conn.rollback();transaction=false;return res.status(404).json({error:'Pending order payment request not found'});}
  await conn.query(
   "UPDATE order_payment_requests SET status='REJECTED',rejection_reason=? WHERE id=?",
   [reason,request.id]
  );
  const resolvedNotifications=await resolveStaffNotifications(conn,{
   cafeId:Number(request.cafe_id),
   orderPaymentRequestId:Number(request.id),
   types:['ORDER_PAYMENT_REQUESTED']
  });
  await conn.commit();transaction=false;
  publishNotificationChanges('notification:resolved',resolvedNotifications);
  res.json({ok:true});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Order payment rejection rollback failed:',rollbackError)}}
  console.error('Order payment rejection failed:',error);
  res.status(500).json({error:'Could not reject this order payment'});
 }finally{conn.release();}
});

app.post('/api/admin/sessions/:id/close',...admin,async(req,res)=>{
 const sessionId=Number(req.params.id);
 if(!Number.isSafeInteger(sessionId)||sessionId<1)return res.status(400).json({error:'Invalid session ID'});
 const reason=typeof req.body?.reason==='string'?req.body.reason.trim().slice(0,255):'';
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();
  transaction=true;
  const [[ownedSession]]=await conn.query(
   `SELECT s.id,s.status FROM customer_sessions s JOIN bills b ON b.session_id=s.id
    WHERE s.id=? AND b.cafe_id=? FOR UPDATE`,
   [sessionId,req.user.cafe_id]
  );
  if(!ownedSession){
   await conn.rollback();transaction=false;
   return res.status(404).json({error:'Table session not found'});
  }
  if(ownedSession.status==='CLOSED'){
   await conn.rollback();transaction=false;
   return res.status(409).json({
    error:'This session is already closed.',
    code:'SESSION_ALREADY_CLOSED',
    blockers:[{code:'SESSION_ALREADY_CLOSED',message:'This session is already closed.'}]
   });
  }
  const closure=await closeSessionIfEligible(conn,sessionId,{
   source:'ADMIN',
   closedBy:req.user.id,
   reason
  });
  if(closure.notFound){
   await conn.rollback();transaction=false;
   return res.status(404).json({error:'Table session not found'});
  }
  if(closure.duplicate){
   await conn.rollback();transaction=false;
   return res.status(409).json({
    error:'This session is already closed.',
    code:'SESSION_ALREADY_CLOSED',
    blockers:[{code:'SESSION_ALREADY_CLOSED',message:'This session is already closed.'}]
   });
  }
  if(!closure.closed){
   await conn.rollback();transaction=false;
   const blockers=closure.blockers?.length
    ?closure.blockers
    :(closure.readiness?.reasons||['The session is not ready to close.']).map(message=>({code:'SESSION_CLOSE_BLOCKED',message}));
   return res.status(409).json({
    error:blockers.map(blocker=>blocker.message).join(' '),
    code:'SESSION_CLOSE_BLOCKED',
    blockers,
    readiness:closure.readiness
   });
  }
  await conn.query(
   `INSERT INTO session_action_audit(cafe_id,session_id,action,actor_type,actor_id,reason,metadata)
    VALUES(?,?,?,?,?,?,?)`,
   [req.user.cafe_id,sessionId,'ADMIN_MANUAL_CLOSE','ADMIN',req.user.id,
     closure.readiness?.zeroAmountEligible?'ZERO_AMOUNT_SESSION':reason||'Manual session closure',
     JSON.stringify(closure.readiness||{})]
  );
  await conn.commit();
  transaction=false;
  publishSessionClosure(closure);
  res.json({ok:true,closure_source:'ADMIN'});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Session close rollback failed:',rollbackError)}}
  console.error('Table session close failed:',error);
  res.status(500).json({
   error:'Could not close this table session because of a server error. Please retry; if it continues, contact support.',
   code:'SESSION_CLOSE_FAILED',
   retryable:true
  });
 }finally{conn.release();}
});

// Public homepage menu. Customers only see items that are currently available.
app.get('/api/public/menu',async(_,res)=>{
 const cacheKey='public-menu';
 if(globalThis.__publicMenuCache?.expiresAt> Date.now()){
  res.set('Cache-Control','public, max-age=60, stale-while-revalidate=240');
  return res.json(globalThis.__publicMenuCache.payload);
 }
 try{
  const [items]=await pool.query(`SELECT m.id,m.name,m.description,m.price,m.image_url,c.name category
   FROM menu_items m LEFT JOIN menu_categories c ON c.id=m.category_id
   WHERE m.available=1 ORDER BY c.name,m.name`);
  globalThis.__publicMenuCache={expiresAt:Date.now()+60*1000,payload:items};
  res.set('Cache-Control','public, max-age=60, stale-while-revalidate=240');
  res.json(items);
 }catch(error){
  console.error('Public homepage menu failed:',error);
  res.status(500).json({error:'Could not load the menu'});
 }
});

let googleReviewsCache={expiresAt:0,payload:null};
app.get('/api/public/google-reviews',async(_,res)=>{
 const apiKey=String(process.env.GOOGLE_PLACES_API_KEY||'').trim();
 const placeId=String(process.env.GOOGLE_PLACE_ID||'').trim();
 if(!apiKey||!placeId||/^replace_with_/i.test(apiKey)||/^replace_with_/i.test(placeId)){
  return res.status(503).json({error:'Google Places reviews are not configured'});
 }
 if(googleReviewsCache.payload&&googleReviewsCache.expiresAt>Date.now()){
  res.set('Cache-Control','public, max-age=900');
  return res.json(googleReviewsCache.payload);
 }
 try{
  const response=await fetch(
   `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`,
   {headers:{
    'X-Goog-Api-Key':apiKey,
    'X-Goog-FieldMask':'rating,userRatingCount,reviews,googleMapsUri'
   }}
  );
  const data=await response.json().catch(()=>null);
  if(!response.ok){
   console.error('Google Places reviews request failed:',response.status,data?.error?.message||'No error details');
   return res.status(502).json({error:'Google reviews could not be retrieved'});
  }
  const reviews=(Array.isArray(data?.reviews)?data.reviews:[])
   .map((review,index)=>({
    id:String(review.name||`${placeId}-review-${index}`),
    author:String(review.authorAttribution?.displayName||'').trim(),
    authorUrl:String(review.authorAttribution?.uri||''),
    authorPhotoUrl:String(review.authorAttribution?.photoUri||''),
    rating:Number(review.rating),
    text:String(review.text?.text||review.originalText?.text||'').trim(),
    publishedAt:String(review.relativePublishTimeDescription||'')
   }))
   .filter(review=>review.author&&review.text&&Number.isFinite(review.rating)&&review.rating>=1&&review.rating<=5);
  const payload={
   rating:data?.rating!==null&&Number.isFinite(Number(data?.rating))?Number(data.rating):null,
   reviewCount:Number(data?.userRatingCount)||0,
   mapsUrl:String(data?.googleMapsUri||''),
   reviews
  };
  googleReviewsCache={expiresAt:Date.now()+15*60*1000,payload};
  res.set('Cache-Control','public, max-age=900');
  res.json(payload);
 }catch(error){
  console.error('Google Places reviews request failed:',error);
  res.status(502).json({error:'Google reviews could not be retrieved'});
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
app.delete('/api/menu',...staff,async(req,res)=>{
 let ids;
 try{ids=normalizeMenuItemIds(req.body?.ids);}
 catch(error){return res.status(400).json({error:error.message});}
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();transaction=true;
  const [items]=await conn.query(
   `SELECT id FROM menu_items WHERE id IN (${ids.map(()=>'?').join(',')}) FOR UPDATE`,
   ids
  );
  if(items.length!==ids.length){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'Some selected menu items have changed. Refresh the menu and try again.'});
  }
  const [result]=await conn.query(
   `DELETE FROM menu_items WHERE id IN (${ids.map(()=>'?').join(',')})`,
   ids
  );
  await conn.commit();transaction=false;
  res.json({deleted:Number(result.affectedRows)});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Menu bulk delete rollback failed:',rollbackError);}}
  console.error('Menu bulk delete failed:',error);
  res.status(500).json({error:'Could not delete the selected menu items'});
 }finally{conn.release();}
});

app.get('/api/menu/imports',...staff,async(_,res)=>{
 const [rows]=await pool.query(
  `SELECT b.id,b.source_name,b.status,b.created_at,u.name imported_by,
   COALESCE(SUM(e.operation='INSERTED'),0) inserted,
   COALESCE(SUM(e.operation='UPDATED'),0) updated
   FROM menu_import_batches b JOIN users u ON u.id=b.created_by
   LEFT JOIN menu_import_entries e ON e.batch_id=b.id
   GROUP BY b.id,u.name ORDER BY b.id DESC LIMIT 50`
 );
 res.json(rows);
});

app.post('/api/menu/import',...staff,parseMenuImportImages,async(req,res)=>{
 let rows;
 try{
  rows=normalizeMenuImportRows(JSON.parse(String(req.body.rows||'')),req.files?.length||0);
  if(req.files.some(file=>!hasValidImageSignature(file.buffer,file.mimetype))){
   return res.status(400).json({error:'A menu photo is not a valid JPG, PNG or WebP image'});
  }
 }catch(error){
  return res.status(400).json({error:error.message||'Menu import data is invalid'});
 }

 const savedFiles=[];
 let conn;
 let transaction=false;
 let committed=false;
 try{
  const imagePaths=[];
  for(const file of req.files){
   const filename=`${crypto.randomUUID()}${imageExtensionForMime(file.mimetype)}`;
   await fs.promises.writeFile(path.join(uploadDirectory,filename),file.buffer,{flag:'wx'});
   savedFiles.push(path.join(uploadDirectory,filename));
   imagePaths.push(`/uploads/${filename}`);
  }

  conn=await pool.getConnection();
  await conn.beginTransaction();transaction=true;
  const [categoryRows]=await conn.query('SELECT id,name FROM menu_categories FOR UPDATE');
  const categoryByName=new Map(categoryRows.map(category=>[normalizeMenuName(category.name),Number(category.id)]));
  const createdCategories=[];
  for(const row of rows){
   const key=normalizeMenuName(row.category);
   if(categoryByName.has(key))continue;
   const [created]=await conn.query('INSERT INTO menu_categories(name) VALUES(?)',[row.category]);
   const categoryId=Number(created.insertId);
   categoryByName.set(key,categoryId);
   createdCategories.push(categoryId);
  }

  const [existingItems]=await conn.query(
   'SELECT id,name,category_id,description,price,image_url,available FROM menu_items FOR UPDATE'
  );
  const existingByName=new Map();
  for(const item of existingItems){
   const key=normalizeMenuName(item.name);
   const matches=existingByName.get(key)||[];
   matches.push(item);
   existingByName.set(key,matches);
  }
  for(const row of rows){
   const matches=existingByName.get(normalizeMenuName(row.name))||[];
   if(row.action==='insert'&&matches.length){
    const error=new Error(`“${row.name}” already exists. Choose Update or Skip in the preview.`);
    error.statusCode=409;
    throw error;
   }
   if(row.action==='update'&&!matches.some(item=>Number(item.id)===row.duplicateId)){
    const error=new Error(`The existing menu item for “${row.name}” changed. Refresh the preview and try again.`);
    error.statusCode=409;
    throw error;
   }
  }

  const [batchResult]=await conn.query(
   'INSERT INTO menu_import_batches(created_by,source_name,created_categories_json) VALUES(?,?,?)',
   [req.user.id,String(req.body.source_name||'').trim().slice(0,255)||null,JSON.stringify(createdCategories)]
  );
  const batchId=Number(batchResult.insertId);
  let inserted=0;
  let updated=0;
  for(const row of rows){
   const categoryId=categoryByName.get(normalizeMenuName(row.category));
   const imageUrl=imagePaths[row.imageIndex];
   if(row.action==='update'){
    const existing=(existingByName.get(normalizeMenuName(row.name))||[])
     .find(item=>Number(item.id)===row.duplicateId);
    const before=menuImportSnapshot(existing);
    await conn.query(
     'UPDATE menu_items SET category_id=?,name=?,description=?,price=?,image_url=? WHERE id=?',
     [categoryId,row.name,row.description,row.price,imageUrl,row.duplicateId]
    );
    const after=menuImportSnapshot({
     ...existing,category_id:categoryId,name:row.name,description:row.description,
     price:row.price,image_url:imageUrl
    });
    await conn.query(
     'INSERT INTO menu_import_entries(batch_id,menu_item_id,operation,before_json,after_json,image_path) VALUES(?,?,?,?,?,?)',
     [batchId,row.duplicateId,'UPDATED',JSON.stringify(before),JSON.stringify(after),imageUrl]
    );
    updated+=1;
   }else{
    const [created]=await conn.query(
     'INSERT INTO menu_items(category_id,name,description,price,image_url) VALUES(?,?,?,?,?)',
     [categoryId,row.name,row.description,row.price,imageUrl]
    );
    const itemId=Number(created.insertId);
    const after=menuImportSnapshot({
     id:itemId,category_id:categoryId,name:row.name,description:row.description,
     price:row.price,image_url:imageUrl,available:1
    });
    await conn.query(
     'INSERT INTO menu_import_entries(batch_id,menu_item_id,operation,before_json,after_json,image_path) VALUES(?,?,\'INSERTED\',NULL,?,?)',
     [batchId,itemId,JSON.stringify(after),imageUrl]
    );
    inserted+=1;
   }
  }
  await conn.commit();transaction=false;committed=true;
  res.status(201).json({ok:true,batch_id:batchId,inserted,updated});
 }catch(error){
  if(transaction){
   try{await conn.rollback()}catch(rollbackError){console.error('Menu import rollback failed:',rollbackError);}
  }
  if(!committed){
   await Promise.all(savedFiles.map(file=>fs.promises.unlink(file).catch(unlinkError=>{
    if(unlinkError.code!=='ENOENT')console.error('Uncommitted menu import image cleanup failed:',unlinkError);
   })));
  }
  if(error.statusCode===409)return res.status(409).json({error:error.message});
  console.error('Menu import failed:',error);
  res.status(500).json({error:'Menu import could not be completed'});
 }finally{
  if(conn)conn.release();
 }
});

app.post('/api/menu/imports/:id/rollback',...admin,async(req,res)=>{
 const batchId=Number(req.params.id);
 if(!Number.isSafeInteger(batchId)||batchId<1)return res.status(400).json({error:'Invalid menu import ID'});
 const conn=await pool.getConnection();
 let transaction=false;
 const replacedImages=[];
 try{
  await conn.beginTransaction();transaction=true;
  const [[batch]]=await conn.query(
   "SELECT id,status,created_categories_json FROM menu_import_batches WHERE id=? FOR UPDATE",
   [batchId]
  );
  if(!batch){await conn.rollback();transaction=false;return res.status(404).json({error:'Menu import not found'});}
  if(batch.status!=='IMPORTED'){
   await conn.rollback();transaction=false;return res.status(409).json({error:'This menu import has already been rolled back'});
  }
  const [entries]=await conn.query(
   'SELECT id,menu_item_id,operation,before_json,after_json,image_path FROM menu_import_entries WHERE batch_id=? ORDER BY id FOR UPDATE',
   [batchId]
  );
  const snapshots=[];
  for(const entry of entries){
   if(!entry.menu_item_id){
    const error=new Error('An imported menu item was deleted; rollback cannot safely continue.');
    error.statusCode=409;
    throw error;
   }
   const [[item]]=await conn.query(
    'SELECT id,name,category_id,description,price,image_url,available FROM menu_items WHERE id=? FOR UPDATE',
    [entry.menu_item_id]
   );
   const after=parseMenuImportSnapshot(entry.after_json);
   if(!item||!sameMenuImportSnapshot(item,after)){
    const error=new Error('A menu item changed after this import. Reconcile those items before rolling back.');
    error.statusCode=409;
    throw error;
   }
   snapshots.push({entry,item,before:entry.before_json?parseMenuImportSnapshot(entry.before_json):null});
  }

  let restored=0;
  let deactivated=0;
  for(const {entry,item,before} of snapshots){
   if(entry.operation==='INSERTED'){
    await conn.query('UPDATE menu_items SET available=0 WHERE id=?',[item.id]);
    deactivated+=1;
   }else{
    await conn.query(
     'UPDATE menu_items SET name=?,category_id=?,description=?,price=?,image_url=?,available=? WHERE id=?',
     [before.name,before.category_id,before.description,before.price,before.image_url,before.available,item.id]
    );
    replacedImages.push(entry.image_path);
    restored+=1;
   }
  }
  let createdCategories=[];
  try{createdCategories=JSON.parse(batch.created_categories_json||'[]');}
  catch{throw new Error('Stored category history is invalid; rollback was cancelled.');}
  for(const categoryId of createdCategories){
   const [[usage]]=await conn.query('SELECT COUNT(*) count FROM menu_items WHERE category_id=?',[categoryId]);
   if(!Number(usage.count))await conn.query('DELETE FROM menu_categories WHERE id=?',[categoryId]);
  }
  await conn.query("UPDATE menu_import_batches SET status='ROLLED_BACK',rolled_back_at=NOW() WHERE id=?",[batchId]);
  await conn.commit();transaction=false;

  for(const imagePath of new Set(replacedImages)){
   if(!String(imagePath).startsWith('/uploads/'))continue;
   const [[usage]]=await pool.query('SELECT COUNT(*) count FROM menu_items WHERE image_url=?',[imagePath]);
   if(Number(usage.count))continue;
   const imageFile=path.join(uploadDirectory,path.basename(imagePath));
   try{await fs.promises.unlink(imageFile);}
   catch(error){if(error.code!=='ENOENT')console.error('Rolled-back menu image cleanup failed:',error);}
  }
  res.json({ok:true,restored,deactivated});
 }catch(error){
  if(transaction){
   try{await conn.rollback()}catch(rollbackError){console.error('Menu import rollback transaction failed:',rollbackError);}
  }
  if(error.statusCode===409)return res.status(409).json({error:error.message});
  console.error('Menu import history rollback failed:',error);
  res.status(500).json({error:'Menu import could not be rolled back'});
 }finally{conn.release();}
});

// Cafe payment and Google review settings.
app.get('/api/admin/payments/upi-config',...admin,async(req,res)=>{
 const config=await getCafeUpiConfig(pool,customerCafeId(req.user));
 res.json({...config,upi_configured:config.upi_enabled&&validUpiVpa(config.upi_id)});
});
app.put('/api/admin/payments/upi-config',...admin,async(req,res)=>{
 const upiId=String(req.body?.upi_id||'').trim();
 const payeeName=String(req.body?.payee_name||'').trim();
 const {upi_enabled:upiEnabled,qr_enabled:qrEnabled,app_enabled:appEnabled,cash_enabled:cashEnabled,dynamic_amount:dynamicAmount}=req.body||{};
 if(upiId.length>191||(upiId&&!validUpiVpa(upiId)))return res.status(400).json({error:'Enter a valid cafe UPI ID, for example cafe@okaxis.'});
 if(!payeeName||payeeName.length>70)return res.status(400).json({error:'Payee name is required and must be 70 characters or fewer.'});
 if([upiEnabled,qrEnabled,appEnabled,cashEnabled,dynamicAmount].some(value=>typeof value!=='boolean')){
  return res.status(400).json({error:'Payment options must be enabled or disabled.'});
 }
 if(!upiEnabled&&!cashEnabled)return res.status(400).json({error:'Enable at least one customer payment method.'});
 if(upiEnabled&&(!validUpiVpa(upiId)||(!qrEnabled&&!appEnabled))){
  return res.status(400).json({error:'Enable at least one UPI payment option and enter a valid UPI ID.'});
 }
 await pool.query(
  `INSERT INTO cafe_payment_settings(cafe_id,upi_id,payee_name,upi_enabled,qr_enabled,app_enabled,cash_enabled,dynamic_amount)
   VALUES(?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE upi_id=VALUES(upi_id),payee_name=VALUES(payee_name),
   upi_enabled=VALUES(upi_enabled),qr_enabled=VALUES(qr_enabled),app_enabled=VALUES(app_enabled),
   cash_enabled=VALUES(cash_enabled),dynamic_amount=VALUES(dynamic_amount)`,
  [customerCafeId(req.user),upiId,payeeName,upiEnabled,qrEnabled,appEnabled,cashEnabled,dynamicAmount]
 );
 const config=await getCafeUpiConfig(pool,customerCafeId(req.user));
 res.json({...config,upi_configured:config.upi_enabled&&validUpiVpa(config.upi_id)});
});
app.get('/api/admin/billing/config',...admin,async(req,res)=>{
 const cafeId=customerCafeId(req.user);
 const [[latest]]=await pool.query(
  'SELECT id,version_number,config,created_at FROM billing_config_versions WHERE cafe_id=? ORDER BY version_number DESC,id DESC LIMIT 1',
  [cafeId]
 );
 if(!latest)return res.json({config:{},version:null});
 res.json({
  config:typeof latest.config==='string'?JSON.parse(latest.config):latest.config,
  version:{id:Number(latest.id),version_number:Number(latest.version_number),created_at:latest.created_at}
 });
});
app.put('/api/admin/billing/config',...admin,async(req,res)=>{
 const cafeId=customerCafeId(req.user);
 const value=req.body||{};
 if(!value||typeof value!=='object'||Array.isArray(value))return res.status(400).json({error:'Billing configuration must be an object'});
 if(!String(value.cafe_name||'').trim())return res.status(400).json({error:'Cafe name is required'});
 if(!['NONE','NEAREST_RS_1','UP_RS_1','DOWN_RS_1'].includes(value.rounding_method))return res.status(400).json({error:'Invalid rounding method'});
 if(!['DETAILED','TOTAL_ONLY'].includes(value.display_format))return res.status(400).json({error:'Invalid display format'});
 if(!Array.isArray(value.tax_rules||[])||!Array.isArray(value.discounts||[])||!Array.isArray(value.mappings||[])){
  return res.status(400).json({error:'Tax rules, discounts and mappings must be lists'});
 }
 for(const rule of value.tax_rules||[]){
  if(!String(rule.name||'').trim())return res.status(400).json({error:'Every tax rule needs a name'});
  const rate=Number(rule.rate_bps||0)/100;
  if(!Number.isFinite(rate)||rate<0||rate>100)return res.status(400).json({error:'Tax rates must be between 0 and 100 percent'});
  if(rule.effective_from&&!/^\d{4}-\d{2}-\d{2}$/.test(String(rule.effective_from)))return res.status(400).json({error:'Tax effective date must use YYYY-MM-DD'});
  if(!['ALL','CATEGORY','PRODUCT'].includes(rule.scope_type))return res.status(400).json({error:'Invalid tax rule scope'});
  if(Array.isArray(rule.components)&&rule.components.some(component=>!String(component.name||'').trim()))return res.status(400).json({error:'Every tax component needs a name'});
 }
 for(const discount of value.discounts||[]){
  if(!String(discount.name||'').trim())return res.status(400).json({error:'Every discount needs a name'});
  if(!['PERCENT','FIXED'].includes(discount.discount_type))return res.status(400).json({error:'Invalid discount type'});
  if(!['ALL','CATEGORY','PRODUCT'].includes(discount.scope_type))return res.status(400).json({error:'Invalid discount scope'});
  const valuePaise=Number(discount.value_bps_or_paise||0);
  if(!Number.isSafeInteger(valuePaise)||valuePaise<0)return res.status(400).json({error:'Invalid discount value'});
  if(discount.discount_type==='PERCENT'&&valuePaise>10000)return res.status(400).json({error:'Percentage discount cannot exceed 100 percent'});
  if(discount.start_at&&discount.end_at&&discount.end_at<discount.start_at)return res.status(400).json({error:'Discount expiry must be after its start date'});
  if(discount.total_usage_limit!==null&&(!Number.isInteger(Number(discount.total_usage_limit))||Number(discount.total_usage_limit)<1))return res.status(400).json({error:'Usage limit must be a positive whole number'});
 }
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();transaction=true;
  const [[latest]]=await conn.query('SELECT COALESCE(MAX(version_number),0) next_version FROM billing_config_versions WHERE cafe_id=? FOR UPDATE',[cafeId]);
  const versionNumber=Number(latest.next_version)+1;
  const [created]=await conn.query(
   'INSERT INTO billing_config_versions(cafe_id,version_number,config,created_by) VALUES(?,?,?,?)',
   [cafeId,versionNumber,JSON.stringify(value),req.user.id]
  );
  await conn.query(
   'INSERT INTO billing_audit(cafe_id,action,entity_type,entity_id,actor_id,details) VALUES(?,?,?,?,?,?)',
   [cafeId,'CONFIG_VERSION_CREATED','BILLING_CONFIG',created.insertId,req.user.id,JSON.stringify({version_number:versionNumber})]
  );
  await conn.commit();transaction=false;
  res.json({ok:true,config:value,version:{id:Number(created.insertId),version_number:versionNumber}});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Billing config rollback failed:',rollbackError)}}
  console.error('Billing config save failed:',error);
  res.status(500).json({error:'Could not save billing configuration'});
 }finally{conn.release();}
});
app.post('/api/admin/billing/preview',...admin,async(req,res)=>{
 const items=Array.from(new Map((Array.isArray(req.body?.items)?req.body.items:[]).map(item=>[Number(item.menu_item_id),item])).values());
 if(!items.length)return res.status(400).json({error:'At least one preview item is required'});
 const [[latest]]=await pool.query('SELECT config FROM billing_config_versions WHERE cafe_id=? ORDER BY version_number DESC LIMIT 1',[customerCafeId(req.user)]);
 const config=latest?typeof latest.config==='string'?JSON.parse(latest.config):latest.config:{};
 const normalized=[];
 for(const item of items){
  const menuId=Number(item.menu_item_id);
  const quantity=Number(item.quantity);
  if(!Number.isSafeInteger(menuId)||menuId<1||!Number.isSafeInteger(quantity)||quantity<1)return res.status(400).json({error:'Invalid preview item'});
  const [[product]]=await pool.query(
   'SELECT mi.id,mi.name,mi.price,mi.category_id FROM menu_items mi WHERE mi.id=? AND mi.available=1',
   [menuId]
  );
  if(!product)return res.status(404).json({error:'Preview menu item was not found'});
  normalized.push({menu_item_id:product.id,name:product.name,category_id:product.category_id,quantity,unit_price:Number(product.price).toFixed(2)});
 }
 const bill=calculateBill({
  items:normalized,
   taxRules:resolveMappedTaxRules(config),
  discountRules:(config.discounts||[]).filter(rule=>rule.active!==false),
  defaultTaxRateBps:0,
  taxInclusive:Boolean(config.tax_inclusive),
  discountBeforeTax:config.discount_before_tax!==false,
  roundingMethod:config.rounding_method||'NONE'
 });
 res.json({preview:true,config_version:null,...bill,subtotal:paiseToDecimal(bill.subtotal_paise),grand_total:paiseToDecimal(bill.grand_total_paise)});
});
app.get('/api/settings/google-review',async(_,res)=>{
 try {
  const [r]=await pool.query('SELECT google_review_url FROM survey_settings WHERE cafe_id=1');
  if(r.length&&r[0].google_review_url)return res.json({url:r[0].google_review_url});
  const [legacy]=await pool.query("SELECT setting_value FROM cafe_settings WHERE setting_key='google_review_url'");
  res.json({url:legacy[0]?.setting_value||''});
 } catch { res.json({url:''}); }
});
app.put('/api/settings/google-review',...staff,async(req,res)=>{
 const url=String(req.body.url||'').trim();
 if(url && !/^https:\/\/(g\.page\/|search\.google\.com\/local\/writereview|maps\.app\.goo\.gl\/|www\.google\.com\/maps)/i.test(url))
  return res.status(400).json({error:'Enter a valid Google review link (Google Maps / g.page / Google review URL).'});
 await pool.query("INSERT INTO cafe_settings(setting_key,setting_value) VALUES('google_review_url',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",[url]);
 const cafeId=customerCafeId(req.user);
 if(Number.isSafeInteger(cafeId)&&cafeId>0){
  await pool.query(
   'INSERT INTO survey_settings(cafe_id,google_review_url) VALUES(?,?) ON DUPLICATE KEY UPDATE google_review_url=VALUES(google_review_url)',
   [cafeId,url]
  );
 }
 res.json({ok:true,url});
});
registerSurveyRoutes(app,pool,{
 staff,admin,customerCafeId,
 publicBaseUrl:process.env.PUBLIC_BASE_URL||'http://localhost:5173'
});
const preferenceDefaults={
 profile:{name:'The Elevene 11 Cafe',address:'',phone:'',email:''},
 payment:{upiLink:'',methods:['UPI','CARD','CASH']},
 notifications:{orderAlerts:true,emailAlerts:true,reviewPrompt:true},
 system:{currency:'INR',gstRate:0,language:'English'},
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
app.get('/api/settings/google-review/qr',...staff,async(req,res)=>{
 const [r]=await pool.query('SELECT google_review_url FROM survey_settings WHERE cafe_id=?',[customerCafeId(req.user)]);
 const url=r[0]?.google_review_url||'';
 if(!url)return res.status(404).json({error:'Save your Google review link first'});
 res.json({url,qr:await QRCode.toDataURL(url,{width:420,margin:2})});
});

// Orders, kitchen workflow and session checkout
app.get('/api/orders',...staff,async(_,res)=>{
 const [r]=await pool.query(`SELECT o.*,t.table_name,s.session_code,oi.item_name,oi.quantity,oi.unit_price,oi.line_total,
 UNIX_TIMESTAMP(o.accepted_at)*1000 accepted_at_ms,
 UNIX_TIMESTAMP(o.estimated_ready_at)*1000 estimated_ready_at_ms,
 UNIX_TIMESTAMP(o.timer_paused_at)*1000 timer_paused_at_ms,
 UNIX_TIMESTAMP(NOW(3))*1000 server_now_ms
 FROM orders o JOIN customer_sessions s ON s.id=o.session_id JOIN cafe_tables t ON t.id=s.table_id
 JOIN order_items oi ON oi.order_id=o.id WHERE s.status<>'CLOSED' ORDER BY o.created_at DESC,oi.id`);
 for(const row of r){
 Object.assign(row,computeOrderProgress(row,Number(row.server_now_ms),orderProgressMilestones));
 }
 res.json({orders:r,progress_milestones:orderProgressMilestones});
});
app.patch('/api/orders/:id/status',...staff,async(req,res)=>{
 const orderId=Number(req.params.id),nextStatus=String(req.body?.status||'');
 const allowed=['ACCEPTED','PREPARING','READY','SERVED','CANCELLED'];
 if(!Number.isSafeInteger(orderId)||orderId<1)return res.status(400).json({error:'Invalid order ID'});
 if(!allowed.includes(nextStatus))return res.status(400).json({error:'Invalid order status'});
 const estimatedMinutes=Number(req.body?.estimated_minutes);
 const estimatedSeconds=req.body?.estimated_seconds===undefined?0:Number(req.body.estimated_seconds);
 const estimatedDurationSeconds=estimatedMinutes*60+estimatedSeconds;
 const reason=String(req.body?.reason||'').trim().slice(0,255);
 if(nextStatus==='ACCEPTED'&&(!Number.isInteger(estimatedMinutes)||estimatedMinutes<0
   ||!Number.isInteger(estimatedSeconds)||estimatedSeconds<0||estimatedSeconds>59
   ||estimatedDurationSeconds<1||estimatedDurationSeconds>14400)){
  return res.status(400).json({error:'Set a preparation time between 1 second and 4 hours'});
 }
 if(nextStatus==='CANCELLED'&&!reason)return res.status(400).json({error:'A reason is required to reject or cancel an order'});
 const conn=await pool.getConnection();
 let transaction=false;
 let closure=null;
 try{
  await conn.beginTransaction();
  transaction=true;
  const [orders]=await conn.query(
   `SELECT o.id,o.session_id,o.slip_no,o.status order_status,s.status session_status,
    s.final_bill_requested_at,t.cafe_id
    FROM orders o JOIN customer_sessions s ON s.id=o.session_id
    JOIN cafe_tables t ON t.id=s.table_id WHERE o.id=? FOR UPDATE`,
   [orderId]
  );
  const order=orders[0];
  if(!order){await conn.rollback();transaction=false;return res.status(404).json({error:'Order not found'});}
  if(order.session_status==='CLOSED'){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'The table session is closed'});
  }
  if((order.session_status!=='ACTIVE'||order.final_bill_requested_at)&&nextStatus==='CANCELLED'){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:'Orders cannot be cancelled after the final bill is requested'});
  }
  const transitions={
   NEW:['ACCEPTED','CANCELLED'],
   ACCEPTED:['PREPARING','READY','SERVED','CANCELLED'],
   PREPARING:['READY','SERVED','CANCELLED'],
   READY:['SERVED','CANCELLED'],
   SERVED:[],
   CANCELLED:[]
  };
  if(!transitions[order.order_status]?.includes(nextStatus)){
   await conn.rollback();transaction=false;
   return res.status(409).json({error:`Cannot change an order from ${order.order_status} to ${nextStatus}`});
  }
  if(nextStatus==='ACCEPTED'){
   await conn.query(
    `UPDATE orders SET status='ACCEPTED',estimated_minutes=?,estimated_seconds=?,accepted_at=NOW(),
     estimated_ready_at=TIMESTAMPADD(SECOND,?,NOW()),timer_paused_at=NULL,total_paused_seconds=0
     WHERE id=?`,
    [estimatedMinutes,estimatedSeconds,estimatedDurationSeconds,order.id]
   );
   await conn.query(
    `INSERT IGNORE INTO customer_order_experiences(order_id,session_id)
     VALUES(?,?)`,
    [order.id,order.session_id]
   );
  }else if(nextStatus==='READY'){
   await conn.query("UPDATE orders SET status='READY',ready_at=NOW() WHERE id=?",[order.id]);
  }else if(nextStatus==='SERVED'){
   await conn.query("UPDATE orders SET status='SERVED',served_at=NOW() WHERE id=?",[order.id]);
  }else if(nextStatus==='CANCELLED'){
   await conn.query('UPDATE orders SET status=?,cancel_reason=? WHERE id=?',[nextStatus,reason,order.id]);
  }else{
   await conn.query('UPDATE orders SET status=? WHERE id=?',[nextStatus,order.id]);
  }
  await conn.query(
   `INSERT INTO order_status_history(order_id,action,old_status,new_status,changed_by,actor_type,reason)
    VALUES(?,?,?,?,?,'STAFF',?)`,
   [order.id,nextStatus==='SERVED'?'DELIVER':'STATUS_CHANGED',order.order_status,nextStatus,req.user.id,reason||null]
  );
  if((order.order_status==='CANCELLED')!==(nextStatus==='CANCELLED')){
   const [[totals]]=await conn.query(
    "SELECT COALESCE(SUM(oi.line_total),0) subtotal FROM orders o JOIN order_items oi ON oi.order_id=o.id WHERE o.session_id=? AND o.status<>'CANCELLED'",
    [order.session_id]
   );
   await conn.query(
    'UPDATE bills SET subtotal=?,grand_total=GREATEST(0,?+tax_amount-discount) WHERE session_id=?',
    [totals.subtotal,totals.subtotal,order.session_id]
   );
  }
  const resolvedNotifications=['ACCEPTED','CANCELLED'].includes(nextStatus)
   ? await resolveStaffNotifications(conn,{cafeId:Number(order.cafe_id),orderId:order.id,types:['NEW_ORDER']})
   : [];
  if(nextStatus==='SERVED'){
   closure=await closeSessionIfEligible(conn,Number(order.session_id),{source:'AUTO',allowAutoClose:true});
  }
  await conn.commit();
  transaction=false;
  const eventPayload={order_id:order.id,session_id:order.session_id,slip_no:order.slip_no,status:nextStatus};
  publishOrderEvent('order:status_changed',order.session_id,eventPayload);
  publishNotificationChanges('notification:resolved',resolvedNotifications);
  if(nextStatus==='ACCEPTED'){
   publishOrderEvent('order:accepted',order.session_id,{...eventPayload,estimated_minutes:estimatedMinutes,estimated_seconds:estimatedSeconds});
   publishOrderEvent('order:progress',order.session_id,{...eventPayload,estimated_minutes:estimatedMinutes,estimated_seconds:estimatedSeconds});
  }
  if(nextStatus==='SERVED')publishOrderEvent('order:served',order.session_id,eventPayload);
  publishSessionClosure(closure);
  res.json({ok:true,slip_no:order.slip_no,status:nextStatus,session_closed:Boolean(closure?.closed)});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Order status rollback failed:',rollbackError)}}
  console.error('Order status update failed:',error);
  res.status(500).json({error:'Could not update order status'});
 }finally{conn.release();}
});
app.post('/api/orders/:id/timer/pause',...staff,async(req,res)=>{
 const orderId=Number(req.params.id),reason=String(req.body?.reason||'').trim().slice(0,255);
 if(!Number.isSafeInteger(orderId)||orderId<1)return res.status(400).json({error:'Invalid order ID'});
 if(!reason)return res.status(400).json({error:'A reason is required to pause the timer'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();transaction=true;
  const [[order]]=await conn.query(
   `SELECT o.id,o.session_id,o.slip_no,o.status,o.timer_paused_at,s.status session_status
    FROM orders o JOIN customer_sessions s ON s.id=o.session_id WHERE o.id=? FOR UPDATE`,
   [orderId]
  );
  if(!order){await conn.rollback();transaction=false;return res.status(404).json({error:'Order not found'});}
  if(order.session_status==='CLOSED'||!['ACCEPTED','PREPARING'].includes(order.status)){
   await conn.rollback();transaction=false;return res.status(409).json({error:'Only an accepted or preparing order can be paused'});
  }
  if(order.timer_paused_at){
   await conn.rollback();transaction=false;return res.status(409).json({error:'This order timer is already paused'});
  }
  await conn.query('UPDATE orders SET timer_paused_at=NOW() WHERE id=?',[order.id]);
  await conn.query(
   `INSERT INTO order_status_history(order_id,action,old_status,new_status,changed_by,actor_type,reason)
    VALUES(?,'TIMER_PAUSED',?,?,?,'STAFF',?)`,
   [order.id,order.status,order.status,req.user.id,reason]
  );
  await conn.commit();transaction=false;
  const payload={order_id:order.id,session_id:order.session_id,slip_no:order.slip_no,status:order.status,reason};
  publishOrderEvent('order:progress',order.session_id,payload);
  res.json({ok:true,paused:true});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Timer pause rollback failed:',rollbackError)}}
  console.error('Order timer pause failed:',error);res.status(500).json({error:'Could not pause the order timer'});
 }finally{conn.release();}
});
app.post('/api/orders/:id/timer/resume',...staff,async(req,res)=>{
 const orderId=Number(req.params.id),reason=String(req.body?.reason||'').trim().slice(0,255);
 if(!Number.isSafeInteger(orderId)||orderId<1)return res.status(400).json({error:'Invalid order ID'});
 if(!reason)return res.status(400).json({error:'A reason is required to resume the timer'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();transaction=true;
  const [[order]]=await conn.query(
   `SELECT o.id,o.session_id,o.slip_no,o.status,o.timer_paused_at,s.status session_status
    FROM orders o JOIN customer_sessions s ON s.id=o.session_id WHERE o.id=? FOR UPDATE`,
   [orderId]
  );
  if(!order){await conn.rollback();transaction=false;return res.status(404).json({error:'Order not found'});}
  if(order.session_status==='CLOSED'||!['ACCEPTED','PREPARING'].includes(order.status)){
   await conn.rollback();transaction=false;return res.status(409).json({error:'Only an accepted or preparing order timer can be resumed'});
  }
  if(!order.timer_paused_at){
   await conn.rollback();transaction=false;return res.status(409).json({error:'This order timer is not paused'});
  }
  await conn.query(
   `UPDATE orders SET
    total_paused_seconds=total_paused_seconds+GREATEST(0,TIMESTAMPDIFF(SECOND,timer_paused_at,NOW())),
    estimated_ready_at=TIMESTAMPADD(SECOND,GREATEST(0,TIMESTAMPDIFF(SECOND,timer_paused_at,NOW())),estimated_ready_at),
    timer_paused_at=NULL WHERE id=?`,
   [order.id]
  );
  await conn.query(
   `INSERT INTO order_status_history(order_id,action,old_status,new_status,changed_by,actor_type,reason)
    VALUES(?,'TIMER_RESUMED',?,?,?,'STAFF',?)`,
   [order.id,order.status,order.status,req.user.id,reason]
  );
  await conn.commit();transaction=false;
  const payload={order_id:order.id,session_id:order.session_id,slip_no:order.slip_no,status:order.status,reason};
  publishOrderEvent('order:progress',order.session_id,payload);
  res.json({ok:true,paused:false});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Timer resume rollback failed:',rollbackError)}}
  console.error('Order timer resume failed:',error);res.status(500).json({error:'Could not resume the order timer'});
 }finally{conn.release();}
});
app.patch('/api/orders/:id/eta',...staff,async(req,res)=>{
 const orderId=Number(req.params.id),estimatedMinutes=Number(req.body?.estimated_minutes);
 const estimatedSeconds=req.body?.estimated_seconds===undefined?0:Number(req.body.estimated_seconds);
 const estimatedDurationSeconds=estimatedMinutes*60+estimatedSeconds;
 const reason=String(req.body?.reason||'').trim().slice(0,255);
 if(!Number.isSafeInteger(orderId)||orderId<1)return res.status(400).json({error:'Invalid order ID'});
 if(!Number.isInteger(estimatedMinutes)||estimatedMinutes<0
   ||!Number.isInteger(estimatedSeconds)||estimatedSeconds<0||estimatedSeconds>59
   ||estimatedDurationSeconds<1||estimatedDurationSeconds>14400){
  return res.status(400).json({error:'Set a preparation time between 1 second and 4 hours'});
 }
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();transaction=true;
  const [[order]]=await conn.query(
   `SELECT o.id,o.session_id,o.slip_no,o.status,o.estimated_minutes,o.estimated_seconds,o.accepted_at,
    o.estimated_ready_at,o.timer_paused_at,
    o.total_paused_seconds,s.status session_status,
    UNIX_TIMESTAMP(o.accepted_at)*1000 accepted_at_ms,
    UNIX_TIMESTAMP(o.estimated_ready_at)*1000 estimated_ready_at_ms,
    UNIX_TIMESTAMP(o.timer_paused_at)*1000 timer_paused_at_ms,
    UNIX_TIMESTAMP(NOW(3))*1000 server_now_ms
    FROM orders o JOIN customer_sessions s ON s.id=o.session_id WHERE o.id=? FOR UPDATE`,
   [orderId]
  );
  if(!order){await conn.rollback();transaction=false;return res.status(404).json({error:'Order not found'});}
  if(order.session_status==='CLOSED'||!['ACCEPTED','PREPARING'].includes(order.status)||!order.accepted_at){
   await conn.rollback();transaction=false;return res.status(409).json({error:'ETA can only be adjusted after an order timer starts'});
  }
  const currentProgress=computeOrderProgress(order,Number(order.server_now_ms),orderProgressMilestones);
  const oldDurationSeconds=Number(order.estimated_minutes||0)*60+Number(order.estimated_seconds||0);
  const elapsedSeconds=Math.max(0,oldDurationSeconds-currentProgress.remaining_seconds);
  const newRemainingSeconds=Math.max(0,estimatedDurationSeconds-elapsedSeconds);
  if(order.timer_paused_at){
   await conn.query(
    'UPDATE orders SET estimated_minutes=?,estimated_seconds=?,estimated_ready_at=TIMESTAMPADD(SECOND,?,timer_paused_at) WHERE id=?',
    [estimatedMinutes,estimatedSeconds,newRemainingSeconds,order.id]
   );
  }else{
   await conn.query(
    'UPDATE orders SET estimated_minutes=?,estimated_seconds=?,estimated_ready_at=TIMESTAMPADD(SECOND,?,NOW()) WHERE id=?',
    [estimatedMinutes,estimatedSeconds,newRemainingSeconds,order.id]
   );
  }
  const oldMinutes=Number(order.estimated_minutes||0),oldSeconds=Number(order.estimated_seconds||0);
  const historyReason=reason||`Preparation time changed from ${oldMinutes}m ${oldSeconds}s to ${estimatedMinutes}m ${estimatedSeconds}s`;
  await conn.query(
   `INSERT INTO order_status_history(order_id,action,old_status,new_status,changed_by,actor_type,reason)
    VALUES(?,'ETA_ADJUSTED',?,?,?,'STAFF',?)`,
   [order.id,order.status,order.status,req.user.id,historyReason]
  );
  await conn.commit();transaction=false;
  const payload={order_id:order.id,session_id:order.session_id,slip_no:order.slip_no,status:order.status,estimated_minutes:estimatedMinutes,estimated_seconds:estimatedSeconds,reason:historyReason};
  publishOrderEvent('order:eta_updated',order.session_id,payload);
  publishOrderEvent('order:progress',order.session_id,payload);
  res.json({ok:true,estimated_minutes:estimatedMinutes,estimated_seconds:estimatedSeconds,remaining_seconds:newRemainingSeconds});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('ETA update rollback failed:',rollbackError)}}
  console.error('Order ETA update failed:',error);res.status(500).json({error:'Could not update the estimated preparation time'});
 }finally{conn.release();}
});
app.get('/api/orders/:id/history',...staff,async(req,res)=>{
 const orderId=Number(req.params.id);
 if(!Number.isSafeInteger(orderId)||orderId<1)return res.status(400).json({error:'Invalid order ID'});
 try{
  const [[exists]]=await pool.query('SELECT id FROM orders WHERE id=?',[orderId]);
  if(!exists)return res.status(404).json({error:'Order not found'});
  const [history]=await pool.query(
   `SELECT h.id,h.action,h.old_status,h.new_status,h.actor_type,h.reason,h.created_at,u.name changed_by
    FROM order_status_history h LEFT JOIN users u ON u.id=h.changed_by
    WHERE h.order_id=? ORDER BY h.created_at,h.id`,
   [orderId]
  );
  res.json(history);
 }catch(error){console.error('Order status history lookup failed:',error);res.status(500).json({error:'Could not load order status history'});}
});
app.post('/api/sessions/:id/request-payment',...staff,async(req,res)=>{
 const sessionId=Number(req.params.id);
 if(!Number.isSafeInteger(sessionId)||sessionId<1)return res.status(400).json({error:'Invalid session ID'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();
  transaction=true;
  const [sessions]=await conn.query(
   `SELECT s.id,s.status,s.final_bill_requested_at
    FROM customer_sessions s JOIN bills b ON b.session_id=s.id
    WHERE s.id=? AND b.cafe_id=? FOR UPDATE`,
   [sessionId,req.user.cafe_id]
  );
  const session=sessions[0];
  if(!session){await conn.rollback();transaction=false;return res.status(404).json({error:'Table session not found'});}
  if(!['ACTIVE','PAYMENT_REQUESTED'].includes(session.status)){
   await conn.rollback();transaction=false;return res.status(409).json({error:'This table session is not open'});
  }
  const [[pendingOrderPayments]]=await conn.query(
   `SELECT COUNT(*) pending_count FROM order_payment_requests
    WHERE session_id=? AND status IN ('PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING')`,
   [sessionId]
  );
  if(Number(pendingOrderPayments.pending_count)>0){
   await conn.rollback();transaction=false;
   return res.status(409).json({
    error:'Resolve pending order payments before requesting the final bill.',
    pending_order_payments:Number(pendingOrderPayments.pending_count)
   });
  }
  const bill=session.status==='ACTIVE'
   ? await prepareFinalBill(conn,sessionId)
   : (await conn.query('SELECT * FROM bills WHERE session_id=? FOR UPDATE',[sessionId]))[0][0];
  if(!bill){await conn.rollback();transaction=false;return res.status(404).json({error:'Bill not found for this session'});}
  const [[orderState]]=await conn.query(
   "SELECT COUNT(*) order_count FROM orders WHERE session_id=? AND status<>'CANCELLED'",
   [sessionId]
  );
  if(!Number(orderState.order_count)){
   await conn.rollback();transaction=false;
   return res.status(400).json({error:'Place an order before opening the final bill'});
  }
  await conn.query(
   "UPDATE customer_sessions SET final_bill_requested_at=COALESCE(final_bill_requested_at,NOW()) WHERE id=?",
   [sessionId]
  );
  await createFinalInvoiceSnapshot(conn,sessionId,bill);
  const [[pendingOrders]]=await conn.query(
   "SELECT COUNT(*) pending_count FROM orders WHERE session_id=? AND status NOT IN ('SERVED','CANCELLED')",
   [sessionId]
  );
  if(Number(pendingOrders.pending_count)){
   await conn.commit();transaction=false;
   res.json({
    ok:true,
    pending:true,
    pending_orders:Number(pendingOrders.pending_count),
    pending_order_payments:0,
    total:Number(bill.grand_total),
    amount_due:Number(bill.amount_due)
   });
   return;
  }
  if(Number(bill.amount_due)<=0){
   const closure=await closeSessionIfEligible(conn,sessionId,{source:'AUTO'});
   await conn.commit();transaction=false;
   publishSessionClosure(closure);
   res.json({ok:true,closed:closure.closed,total:Number(bill.grand_total),amount_due:0});
   return;
  }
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
app.post('/api/sessions/:id/pay-and-close',...admin,async(req,res)=>{
 const paymentMethod=String(req.body?.payment_method||'').toUpperCase();
 const paidAmount=Number(req.body?.paid_amount);
 if(!Number.isFinite(paidAmount)||paidAmount<0||(paidAmount!==0&&!['CASH','UPI'].includes(paymentMethod)))return res.status(400).json({error:'Enter the verified payment method and amount'});
 const conn=await pool.getConnection();
 let transaction=false;
 try{
  await conn.beginTransaction();
  transaction=true;
  const [sessions]=await conn.query(
   `SELECT s.status session_status,s.final_bill_requested_at,b.grand_total,b.paid_amount,b.amount_due,b.payment_status,b.payment_method,b.cafe_id,
    p.status payment_request_status
    FROM customer_sessions s JOIN bills b ON b.session_id=s.id
   LEFT JOIN payment_requests p ON p.session_id=s.id WHERE s.id=? AND b.cafe_id=? FOR UPDATE`,
   [req.params.id,req.user.cafe_id]
  );
  const session=sessions[0];
  if(!session){await conn.rollback();transaction=false;return res.status(404).json({error:'Table session not found'});}
  if(session.payment_status==='PAID'
     &&(paymentMethod!==session.payment_method||paidAmount<Number(session.paid_amount))){
   await conn.rollback();transaction=false;return res.status(400).json({error:'Payment method and amount must match the verified bill'});
  }
  const closure=await closeSessionIfEligible(conn,Number(req.params.id),{
   source:'ADMIN',
   closedBy:req.user.id
  });
  if(!closure.closed&&!closure.duplicate){
   await conn.rollback();transaction=false;
   return res.status(409).json({
    error:closure.readiness?.reasons.join(' ')||'The session is not ready to close.',
    readiness:closure.readiness
   });
  }
  await conn.commit();
  transaction=false;
  publishSessionClosure(closure);
  res.json({ok:true,duplicate:closure.duplicate||false,final_total:Number(session.grand_total)});
 }catch(error){
  if(transaction){try{await conn.rollback()}catch(rollbackError){console.error('Legacy session close rollback failed:',rollbackError)}}
  console.error('Legacy session close failed:',error);
  res.status(500).json({error:'Could not close the table session'});
 }finally{conn.release();}
});
app.get('/api/reports/summary',...staff,async(_,res)=>{
 const [salesRows,orderRows,tableRows,tableCountRows,pendingRows,weeklySales,topItems,payments]=await Promise.all([
  pool.query("SELECT COALESCE(SUM(grand_total),0) revenue,COUNT(*) paid_bills FROM bills WHERE payment_status='PAID' AND paid_at>=CURDATE() AND paid_at<CURDATE()+INTERVAL 1 DAY"),
  pool.query("SELECT COUNT(*) total_orders FROM orders WHERE created_at>=CURDATE() AND created_at<CURDATE()+INTERVAL 1 DAY"),
  pool.query("SELECT COUNT(DISTINCT table_id) active_tables FROM customer_sessions WHERE status<>'CLOSED'"),
  pool.query("SELECT COUNT(*) total_tables FROM cafe_tables WHERE active=1"),
  pool.query("SELECT COUNT(*) pending_orders FROM orders WHERE status IN ('NEW','ACCEPTED','PREPARING')"),
  pool.query(`SELECT DATE(paid_at) day,COALESCE(SUM(grand_total),0) revenue
   FROM bills WHERE payment_status='PAID' AND paid_at>=CURDATE()-INTERVAL 6 DAY
   AND paid_at<CURDATE()+INTERVAL 1 DAY GROUP BY DATE(paid_at) ORDER BY day`),
  pool.query(`SELECT oi.item_name name,SUM(oi.quantity) quantity
   FROM order_items oi JOIN orders o ON o.id=oi.order_id
   WHERE o.status<>'CANCELLED' GROUP BY oi.item_name ORDER BY quantity DESC LIMIT 4`),
  pool.query(`SELECT payment_method method,COALESCE(SUM(grand_total),0) amount
   FROM bills WHERE payment_status='PAID' AND paid_at>=CURDATE() AND paid_at<CURDATE()+INTERVAL 1 DAY
   GROUP BY payment_method`)
 ]);
 const [sales]=salesRows,[orders]=orderRows,[tables]=tableRows,[tableCount]=tableCountRows,[pending]=pendingRows;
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
  const [rows]=await pool.query(`SELECT o.id,o.session_id,o.order_number,o.slip_no,o.status,o.created_at,t.table_name,s.status session_status,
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
    order={id:row.id,session_id:row.session_id,order_number:row.order_number,slip_no:row.slip_no,status:row.status,created_at:row.created_at,table_name:row.table_name,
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

const port=Number(process.env.PORT||10000);
httpServer.listen(port,'0.0.0.0',()=>console.log(`Elevene 11 Cafe API running on port ${port}`));
const notificationReminderInterval=setInterval(()=>{
 dispatchDueNotificationReminders().catch(error=>{
  console.error('Scheduled notification reminder dispatch failed:',error);
 });
},5000);
notificationReminderInterval.unref();
