import mongoose from 'mongoose';

export const projectRoles = ['developer', 'reviewer'];

const project = new mongoose.Schema({
  name: { type: String, required: true },
  description: { type: String, default: '' },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  members: { type: Map, of: { type: String, enum: projectRoles }, default: () => ({}) },
  demo: { type: Boolean, default: false },
  demoInitializedAt: Date,
  inputPriceUsdPerMillion: Number,
  deletedAt: { type: Date, default: null },
}, { timestamps: true });

export const Project = mongoose.model('Project', project);
