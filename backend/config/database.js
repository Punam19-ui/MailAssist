const mongoose = require('mongoose');

/**
 * MongoDB Database Configuration
 * Connects to MongoDB using the connection string from environment variables
 * or defaults to mongodb://localhost:27017/mailassist
 */
const connectDB = async () => {
  try {
    const conn = await mongoose.connect(
      process.env.MONGODB_URI || 'mongodb://localhost:27017/mailassist',
      {
        useNewUrlParser: true,
        useUnifiedTopology: true,
      }
    );

    console.log(`MongoDB Connected: ${conn.connection.host}`);
    
    // Create indexes for performance
    await createIndexes();
    
  } catch (error) {
    console.error('Database connection error:', error);
    process.exit(1);
  }
};

/**
 * Create database indexes for optimal performance
 */
const createIndexes = async () => {
  try {
    // Users collection indexes
    await mongoose.connection.collection('users').createIndex({ email: 1 }, { unique: true });
    
    // Tickets collection indexes
    await mongoose.connection.collection('tickets').createIndex({ ticketId: 1 }, { unique: true });
    await mongoose.connection.collection('tickets').createIndex({ userEmail: 1 });
    await mongoose.connection.collection('tickets').createIndex({ status: 1 });
    await mongoose.connection.collection('tickets').createIndex({ urgency: 1 });
    await mongoose.connection.collection('tickets').createIndex({ createdAt: 1 });
    await mongoose.connection.collection('tickets').createIndex({ slaDeadline: 1 });
    
    // System state collection indexes
    await mongoose.connection.collection('system_state').createIndex({ key: 1 }, { unique: true });
    
    console.log('Database indexes created successfully');
  } catch (error) {
    console.error('Error creating indexes:', error);
  }
};

module.exports = connectDB;
