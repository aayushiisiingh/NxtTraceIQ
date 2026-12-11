import mongoose from 'mongoose';

const user = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
}, { timestamps: true, toJSON: { transform: (_doc, value) => {
  delete value.passwordHash;
  return value;
} } });

export const User = mongoose.model('User', user);
