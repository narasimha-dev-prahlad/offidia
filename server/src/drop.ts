// Guarded database drop: OFFIDIA_CONFIRM_DROP must equal the target database name exactly.
import mongoose from 'mongoose';

const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/offidia';
const dbName = new URL(uri).pathname.replace(/^\//, '') || 'offidia';
const confirm = process.env.OFFIDIA_CONFIRM_DROP || '';

if (confirm !== dbName) {
  console.error(`Refusing to drop database "${dbName}". Set OFFIDIA_CONFIRM_DROP=${dbName} to confirm.`);
  process.exit(2);
}

const conn = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 5000 }).asPromise();
const db = conn.db;
if (!db) throw new Error('No database connection');
await db.dropDatabase();
await conn.close();
console.log(`Dropped database ${dbName}`);
