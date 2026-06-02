/**
 * Seed a single admin user into MongoDB.
 *
 * Run from the `backend` directory:
 *   npm run seed:admin
 *   node scripts/seedAdmin.js
 *
 * Uses `backend/.env` for MONGO_URI (same as `config/db.js`).
 */

const path = require('path');

const backendRoot = path.resolve(__dirname, '..');
require('dotenv').config({ path: path.join(backendRoot, '.env') });

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');

/** Same as `userSchema.pre('save')` in `models/User.js` */
const BCRYPT_SALT_ROUNDS = 10;

const ADMIN_EMAIL = 'saurabh.raj.se.work@gmail.com';
const PLAIN_PASSWORD = '$aurabhRAJ36';

async function main() {
  const uri = process.env.MONGO_URI || 'mongodb://localhost:27017/alumni_association';
  const options = {
    autoIndex: true,
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000,
  };

  await mongoose.connect(uri, options);
  console.log(`MongoDB connected: ${mongoose.connection.host}`);

  const emailNormalized = ADMIN_EMAIL.toLowerCase().trim();
  const existing = await User.findOne({ email: emailNormalized });
  if (existing) {
    console.log('Admin already exists');
    await mongoose.connection.close();
    return;
  }

  const passwordHash = await bcrypt.hash(PLAIN_PASSWORD, BCRYPT_SALT_ROUNDS);

  const now = new Date();
  await User.collection.insertOne({
    name: 'Saurabh',
    email: emailNormalized,
    password: passwordHash,
    role: 'admin',
    isApproved: true,
    profileImage: { url: null, public_id: null },
    createdAt: now,
    updatedAt: now,
  });

  console.log('Admin user created successfully');
  await mongoose.connection.close();
}

main().catch(async (err) => {
  console.error(err);
  try {
    await mongoose.connection.close();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
