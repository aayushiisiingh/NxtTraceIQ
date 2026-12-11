import { recordActivity } from '../services/activity.js';
import * as projects from '../services/projects.js';

export async function list(_req, res) {
  const { id } = res.locals.user;
  const items = await projects.listProjects(id);
  res.json({ projects: items.map((item) => projects.projectView(item, id)) });
}

export async function create(_req, res) {
  const { user, body } = res.locals;
  const project = await projects.createProject(user.id, body);
  await recordActivity(project.id, user.id, 'project.created', project.id);
  res.status(201).json({ project: await projects.projectDetails(project, user.id) });
}

export async function read(_req, res) {
  const { project, user } = res.locals;
  res.json({ project: await projects.projectDetails(project, user.id) });
}

export async function update(_req, res) {
  const { project, user, body } = res.locals;
  const updated = await projects.updateProject(project, user.id, body);
  res.json({ project: await projects.projectDetails(updated, user.id) });
}

export async function remove(_req, res) {
  const { project, user } = res.locals;
  await projects.deleteProject(project, user.id);
  res.status(204).end();
}

export async function saveMember(_req, res) {
  const { project, user, body } = res.locals;
  const updated = await projects.setMember(project, user.id, body);
  await recordActivity(project.id, user.id, 'member.updated', project.id);
  res.json({ project: updated });
}

export async function deleteMember(_req, res) {
  const { project, user, params } = res.locals;
  const updated = await projects.removeMember(project, user.id, params.userId);
  await recordActivity(project.id, user.id, 'member.removed', project.id);
  res.json({ project: updated });
}
