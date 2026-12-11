import { Project } from '../models/project.js';
import { User } from '../models/user.js';
import { ApiError } from '../middleware/errors.js';
import { publicUser } from './auth.js';

function membershipPath(userId) {
  return `members.${userId}`;
}

export function projectAccess(userId) {
  return {
    deletedAt: null,
    $or: [{ owner: userId }, { [membershipPath(userId)]: { $in: ['developer', 'reviewer'] } }],
  };
}

export function projectRole(project, userId) {
  return project.owner.toString() === userId ? 'owner' : project.members?.get(userId);
}

export function projectView(project, userId) {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    demo: Boolean(project.demo),
    role: projectRole(project, userId),
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

export function requireProject(project) {
  if (!project) throw new ApiError(404, 'PROJECT_NOT_FOUND', 'Project not found.');
  return project;
}

export async function projectDetails(project, userId) {
  const view = projectView(project, userId);
  if (view.role === 'owner') {
    const roles = project.members ?? new Map();
    const users = await User.find({ _id: { $in: Array.from(roles.keys()) } }).sort('name');
    view.members = users.map((user) => ({ ...publicUser(user), role: roles.get(user.id) }));
  }
  return view;
}

export function listProjects(userId) {
  return Project.find(projectAccess(userId)).sort({ updatedAt: -1, _id: 1 });
}

export function createProject(userId, input) {
  return Project.create({ ...input, owner: userId });
}

export async function findProject(projectId, userId) {
  return requireProject(await Project.findOne({ _id: projectId, ...projectAccess(userId) }));
}

export async function updateProject(project, userId, input) {
  const updated = await Project.findOneAndUpdate({
    _id: project.id, deletedAt: null,
    $or: [{ owner: userId }, { [membershipPath(userId)]: 'developer' }],
  }, { $set: input }, { returnDocument: 'after', runValidators: true });
  return requireProject(updated);
}

async function updateAsOwner(project, userId, changes) {
  return requireProject(await Project.findOneAndUpdate(
    { _id: project.id, owner: userId, deletedAt: null },
    changes,
    { returnDocument: 'after', runValidators: true },
  ));
}

export function deleteProject(project, userId) {
  return updateAsOwner(project, userId, { $set: { deletedAt: new Date() } });
}

export async function setMember(project, userId, { email, role }) {
  const user = await User.findOne({ email });
  if (!user) throw new ApiError(404, 'USER_NOT_FOUND', 'This email does not belong to a registered account.');
  if (user.id === userId) throw new ApiError(400, 'OWNER_ROLE', 'The owner’s role cannot be changed.');
  const updated = await updateAsOwner(project, userId, { $set: { [membershipPath(user.id)]: role } });
  return projectDetails(updated, userId);
}

export async function removeMember(project, userId, memberId) {
  const updated = await updateAsOwner(project, userId, { $unset: { [membershipPath(memberId)]: '' } });
  return projectDetails(updated, userId);
}
