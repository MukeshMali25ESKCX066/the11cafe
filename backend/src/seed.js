import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import {pool} from './db.js';
import {readSeedUsers} from './seed-config.js';
dotenv.config();
const users=readSeedUsers(process.env);
try{
 for(const user of users){
  const [exists]=await pool.query('SELECT id FROM users WHERE email=?',[user.email]);
  if(!exists.length){
   await pool.query(
    'INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)',
    [user.name,user.email,await bcrypt.hash(user.password,12),user.role]
   );
  }
 }
 console.log('Seed complete. Configured accounts were created only when their email did not already exist.');
}finally{
 await pool.end();
}
