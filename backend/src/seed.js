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
console.log('Seed complete. Change the default passwords after first login.');
await pool.end();
