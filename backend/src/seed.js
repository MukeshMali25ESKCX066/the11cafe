import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import {pool} from './db.js';
dotenv.config();
const users=[
 {name:'Cafe Admin',email:'admin@elevene11.cafe',password:'Admin@12345',role:'ADMIN'},
 {name:'Cafe Manager',email:'manager@elevene11.cafe',password:'Manager@12345',role:'MANAGER'}
];
for(const u of users){
 const [exists]=await pool.query('SELECT id FROM users WHERE email=?',[u.email]);
 if(!exists.length) await pool.query('INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)',[u.name,u.email,await bcrypt.hash(u.password,12),u.role]);
}
const [cats]=await pool.query('SELECT id FROM menu_categories LIMIT 1');
let cat=cats[0]?.id;
if(!cat){const [c]=await pool.query("INSERT INTO menu_categories(name) VALUES('Fast Food')");cat=c.insertId;}
const [items]=await pool.query('SELECT id FROM menu_items LIMIT 1');
if(!items.length){
 for(const x of [['Classic Burger',129],['Cheese Pizza',199],['French Fries',89],['Cold Coffee',120],['Grilled Sandwich',149]])
  await pool.query('INSERT INTO menu_items(name,price,category_id,description) VALUES(?,?,?,?)',[x[0],x[1],cat,'Sample menu item — edit price and details from dashboard.']);
}
console.log('Seed complete. Change the default passwords after first login.');
await pool.end();
