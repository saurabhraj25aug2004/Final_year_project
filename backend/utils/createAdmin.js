const mongoose = require('mongoose');
const User = require('../models/User');
require('dotenv').config();

/** Canonical admin credentials (same as `scripts/seedAdmin.js`). */
const ADMIN_EMAIL = 'saurabh.raj.se.work@gmail.com';
const ADMIN_PASSWORD = '$aurabhRAJ36';

const createAdminUser = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/alumni_association');
    console.log('Connected to MongoDB');

    const emailNormalized = ADMIN_EMAIL.toLowerCase().trim();
    const existing = await User.findOne({ email: emailNormalized });
    if (existing) {
      console.log('Admin already exists');
      process.exit(0);
    }

    const adminUser = await User.create({
      name: 'Saurabh',
      email: emailNormalized,
      password: ADMIN_PASSWORD,
      role: 'admin',
      isApproved: true,
    });

    console.log('Admin user created successfully:', {
      id: adminUser._id,
      name: adminUser.name,
      email: adminUser.email,
      role: adminUser.role,
    });

    process.exit(0);
  } catch (error) {
    console.error('Error creating admin user:', error);
    process.exit(1);
  }
};

createAdminUser();
