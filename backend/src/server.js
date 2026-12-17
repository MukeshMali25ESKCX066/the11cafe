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
import { signToken, requireAuth, allowRoles } from './auth.js';
dotenv.config();
const app = express();
const allowedOrigins = new Set((process.env.FRONTEND_URL || 'http://localhost:5173,http://localhost:5174').split(',').map(origin=>origin.trim()).filter(Boolean));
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
function parseMenuImage(req,res,next){
 imageUpload.single('image')(req,res,error=>{
  if(error)return res.status(400).json({error:error.message||'Image upload failed'});
  next();
 });
}
app.use('/api/auth/login', rateLimit({windowMs:15*60*1000,limit:20}));
const admin = [requireAuth,allowRoles('ADMIN')];
const staff = [requireAuth,allowRoles('ADMIN','MANAGER')];
const money = n => Math.round(Number(n)*100)/100;

app.get('/api/health',async(_,res)=>{
 try{
  await pool.query('SELECT id FROM users LIMIT 1');
  res.json({ok:true,brand:'The Elevene 11 Cafe',database:'connected'});
 }catch(error){
  console.error('Database health check failed:',error);
  res.status(503).json({ok:false,error:'Database unavailable'});
 }
});

app.post('/api/auth/login', async(req,res)=>{
 try {
  const {email,password}=req.body;
  const [rows]=await pool.query('SELECT * FROM users WHERE email=? AND active=1',[String(email||'').toLowerCase()]);
  if(!rows.length || !await bcrypt.compare(password||'',rows[0].password_hash)) return res.status(401).json({error:'Invalid email or password'});
  const u=rows[0]; res.json({token:signToken(u),user:{id:u.id,name:u.name,email:u.email,role:u.role}});
 } catch(e){console.error('Login request failed:',e);res.status(500).json({error:'Login service unavailable; check server logs.'});}
});
app.get('/api/auth/me',requireAuth,(req,res)=>res.json({user:req.user}));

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
 const [t]=await pool.query('SELECT id,table_name FROM cafe_tables WHERE qr_token=? AND active=1',[req.params.token]);
 if(!t.length)return res.status(404).json({error:'Invalid table QR'});
 const conn=await pool.getConnection();
 try{
  await conn.beginTransaction();
  let [s]=await conn.query("SELECT * FROM customer_sessions WHERE table_id=? AND status<>'CLOSED' FOR UPDATE",[t[0].id]);
  let session=s[0];
  if(!session){const code=crypto.randomUUID();const [ins]=await conn.query("INSERT INTO customer_sessions(table_id,session_code,status) VALUES(?,?,'ACTIVE')",[t[0].id,code]);session={id:ins.insertId,session_code:code,status:'ACTIVE'};await conn.query('INSERT INTO bills(session_id) VALUES(?)',[session.id]);}
  await conn.commit();
  const [items]=await pool.query(`SELECT m.id,m.name,m.description,m.price,m.image_url,c.name category
   FROM menu_items m LEFT JOIN menu_categories c ON c.id=m.category_id WHERE m.available=1 ORDER BY c.name,m.name`);
  const [bill]=await pool.query('SELECT * FROM bills WHERE session_id=?',[session.id]);
  res.json({table:t[0],session:{id:session.id,code:session.session_code,status:session.status},menu:items,bill:bill[0]});
 }catch(e){await conn.rollback();res.status(500).json({error:'Could not open menu'});}finally{conn.release();}
});
app.post('/api/customer/:token/orders',async(req,res)=>{
 const {items,notes,session_code,client_token}=req.body;
 if(!Array.isArray(items)||!items.length)return res.status(400).json({error:'Add at least one item'});
 if(!client_token||! /^[0-9a-f-]{36}$/i.test(client_token))return res.status(400).json({error:'Customer device token is required'});
 const conn=await pool.getConnection();
 try{
  await conn.beginTransaction();
  const [t]=await conn.query('SELECT id FROM cafe_tables WHERE qr_token=? AND active=1',[req.params.token]);
  if(!t.length)throw new Error('Invalid table QR');
  const [ss]=await conn.query("SELECT * FROM customer_sessions WHERE table_id=? AND session_code=? AND status='ACTIVE' FOR UPDATE",[t[0].id,session_code]);
  if(!ss.length)throw new Error('This customer session is closed');
  const session=ss[0], ids=[...new Set(items.map(x=>Number(x.menu_item_id)))];
  await conn.query('INSERT IGNORE INTO session_ordering_clients(session_id,client_token) VALUES(?,?)',[session.id,client_token]);
  const [menu]=await conn.query(`SELECT id,name,price FROM menu_items WHERE available=1 AND id IN (${ids.map(()=>'?').join(',')})`,ids);
  if(menu.length!==ids.length)throw new Error('One or more items are unavailable');
  const orderNo=`E11-${Date.now()}`;
  const [o]=await conn.query('INSERT INTO orders(session_id,order_number,notes) VALUES(?,?,?)',[session.id,orderNo,String(notes||'').slice(0,500)]);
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
 const [s]=await pool.query(`SELECT s.id,s.status,t.table_name,b.subtotal,b.tax_amount,b.discount,b.grand_total,b.payment_status
 FROM customer_sessions s JOIN cafe_tables t ON t.id=s.table_id JOIN bills b ON b.session_id=s.id WHERE s.session_code=?`,[req.params.code]);
 if(!s.length)return res.status(404).json({error:'Session not found'});
 const clientToken=String(req.query.client_token||'');
 const [registered]=clientToken ? await pool.query('SELECT id FROM session_ordering_clients WHERE session_id=? AND client_token=? LIMIT 1',[s[0].id,clientToken]) : [[]];
 const [orders]=registered.length ? await pool.query(`SELECT o.id,o.order_number,o.status,o.created_at,oi.item_name,oi.quantity,oi.line_total
 FROM orders o JOIN order_items oi ON oi.order_id=o.id WHERE o.session_id=? ORDER BY o.id DESC,oi.id`,[s[0].id]) : [[]];
 res.json({session:s[0],orders,client_ordered:registered.length>0});
});

app.post('/api/customer/session/:code/request-payment',async(req,res)=>{
 const clientToken=String(req.body?.client_token||'');
 if(!/^[0-9a-f-]{36}$/i.test(clientToken))return res.status(400).json({error:'Customer device token required'});
 const conn=await pool.getConnection();
 try{
  await conn.beginTransaction();
  const [sessions]=await conn.query('SELECT id,status FROM customer_sessions WHERE session_code=? LIMIT 1 FOR UPDATE',[req.params.code]);
  if(!sessions.length){await conn.rollback();return res.status(404).json({error:'Session not found'});}
  const session=sessions[0];
  const [clients]=await conn.query('SELECT id FROM session_ordering_clients WHERE session_id=? AND client_token=? LIMIT 1',[session.id,clientToken]);
  if(!clients.length){await conn.rollback();return res.status(403).json({error:'Only a customer who placed an order can request the bill'});}
  if(session.status==='PAYMENT_REQUESTED'){await conn.commit();return res.json({ok:true,message:'Final bill already requested'});}
  if(session.status!=='ACTIVE'){await conn.rollback();return res.status(400).json({error:'Session is not active'});}
  await conn.query("UPDATE customer_sessions SET status='PAYMENT_REQUESTED' WHERE id=? AND status='ACTIVE'",[session.id]);
  await conn.commit();
  res.json({ok:true,message:'Final bill requested'});
 }catch(error){
  await conn.rollback();
  console.error('Customer bill request failed:',error);
  res.status(500).json({error:'Could not request final bill'});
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
 const [r]=await pool.query(`SELECT o.*,t.table_name,s.session_code,oi.item_name,oi.quantity,oi.line_total
 FROM orders o JOIN customer_sessions s ON s.id=o.session_id JOIN cafe_tables t ON t.id=s.table_id
 JOIN order_items oi ON oi.order_id=o.id WHERE s.status<>'CLOSED' ORDER BY o.created_at DESC,oi.id`);
 res.json(r);
});
app.patch('/api/orders/:id/status',...staff,async(req,res)=>{
 const allowed=['ACCEPTED','PREPARING','READY','SERVED','CANCELLED'];
 if(!allowed.includes(req.body.status))return res.status(400).json({error:'Invalid order status'});
 await pool.query('UPDATE orders SET status=? WHERE id=?',[req.body.status,req.params.id]);res.json({ok:true});
});
app.post('/api/sessions/:id/request-payment',...staff,async(req,res)=>{
 await pool.query("UPDATE customer_sessions SET status='PAYMENT_REQUESTED' WHERE id=? AND status='ACTIVE'",[req.params.id]);res.json({ok:true});
});
app.post('/api/sessions/:id/pay-and-close',...staff,async(req,res)=>{
 const {payment_method,paid_amount,tax_amount=0,discount=0}=req.body;
 if(!['CASH','UPI','CARD','OTHER'].includes(payment_method))return res.status(400).json({error:'Select a valid payment method'});
 const conn=await pool.getConnection();
 try{
  await conn.beginTransaction();
  const [s]=await conn.query("SELECT * FROM customer_sessions WHERE id=? AND status<>'CLOSED' FOR UPDATE",[req.params.id]);
  if(!s.length)throw new Error('Session already closed');
  const [b]=await conn.query('SELECT * FROM bills WHERE session_id=? FOR UPDATE',[req.params.id]);
  const subtotal=Number(b[0].subtotal),tax=money(tax_amount),disc=money(discount),total=money(Math.max(0,subtotal+tax-disc));
  if(Number(paid_amount)<total)throw new Error('Paid amount is less than the final bill');
  await conn.query("UPDATE bills SET tax_amount=?,discount=?,grand_total=?,payment_status='PAID',payment_method=?,paid_amount=?,paid_at=NOW() WHERE session_id=?",[tax,disc,total,payment_method,paid_amount,req.params.id]);
  await conn.query("UPDATE customer_sessions SET status='CLOSED',ended_at=NOW(),closed_by=? WHERE id=?",[req.user.id,req.params.id]);
  await conn.commit();res.json({ok:true,final_total:total});
 }catch(e){await conn.rollback();res.status(400).json({error:e.message});}finally{conn.release();}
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
