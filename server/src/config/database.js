import mongoose from 'mongoose';

export function openDatabase(uri, { dbName } = {}) {
  if (!uri) return Promise.resolve();
  return mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });
}

export function databaseStatus() {
  return mongoose.connection.readyState === 1 ? 'connected' : 'unavailable';
}

export function closeDatabase() {
  return mongoose.disconnect();
}
