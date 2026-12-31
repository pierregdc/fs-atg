import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { STATE_PATH } from './fs_core.mjs';

const defaultRoot = join(dirname(STATE_PATH), '.fsatg_deferred');
const states = ['paused', 'pending', 'claimed', 'submitted', 'cancelled', 'failed', 'team'];
const maxRecords = 150;
const isMissing = (error) => error?.code === 'ENOENT';

export function deferredStore(root = defaultRoot) {
  const teamUpdates = new Map();
  function filename(id, status) {
    if (!/^[a-f0-9-]{36}$/i.test(id) || !states.includes(status)) throw new Error('Identifiant de tâche invalide.');
    return join(root, `${id}.${status}.json`);
  }

  async function write(record, status) {
    await mkdir(root, { recursive: true, mode: 0o700 });
    const target = filename(record.id, status);
    const temporary = target + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temporary, JSON.stringify({ ...record, status }), { flag: 'wx', mode: 0o600 });
      await rename(temporary, target);
    } finally { await rm(temporary, { force: true }); }
    return { ...record, status };
  }

  async function list() {
    const names = await readdir(root).catch((error) => { if (!isMissing(error)) throw error; return []; });
    const records = await Promise.all(names.filter((name) => /^[a-f0-9-]{36}\.[a-z]+\.json$/i.test(name))
      .map(async (name) => {
        try {
          const record = JSON.parse(await readFile(join(root, name), 'utf8'));
          const status = name.split('.')[1];
          if (['pending', 'paused', 'claimed'].includes(status)) delete record.error;
          return { ...record, status };
        } catch (error) { if (!isMissing(error)) throw error; return null; }
      }));
    // A final record is written before the claimed marker is removed.
    const distinct = new Map();
    for (const record of records.filter(Boolean)) {
      if (!distinct.has(record.id) || record.status !== 'claimed') distinct.set(record.id, record);
    }
    const locked = new Set(names.filter((name) => name.endsWith('.transition')).map((name) => name.slice(0, -11)));
    return [...distinct.values()].map((item) => item.status === 'pending' && locked.has(item.id)
      ? { ...item, status: 'claimed' } : item).sort((a, b) => b.createdAt - a.createdAt);
  }

  async function move(id, previous, next) {
    const source = filename(id, previous);
    const target = filename(id, next);
    const exclusion = join(root, id + '.transition');
    try {
      mkdirSync(exclusion, { mode: 0o700 });
    } catch (error) {
      if (error.code === 'EEXIST' || isMissing(error)) return false;
      throw error;
    }
    try {
      await rename(source, target);
      if (next !== 'claimed') await rm(exclusion, { recursive: true, force: true });
      return true;
    } catch (error) {
      await rm(exclusion, { force: true, recursive: true });
      if (!isMissing(error)) throw error;
      return false;
    }
  }

  async function create(record, status) {
    const entries = await list();
    if (entries.length >= maxRecords) {
      const oldest = entries.slice().reverse().find((item) => ['submitted', 'failed', 'cancelled'].includes(item.status)
        || (item.status === 'team' && item.members.every((member) => ['done', 'error', 'cancelled', 'needs_approval'].includes(member.status))));
      if (!oldest) throw new Error('Trop de tâches en attente ou d’équipes actives.');
      await rm(filename(oldest.id, oldest.status), { force: true });
      await rm(join(root, oldest.id + '.transition'), { force: true, recursive: true });
    }
    return write({ ...record, id: randomUUID(), createdAt: Date.now() }, status);
  }

  return {
    list,
    createSchedule: (record) => create(record, 'pending'),
    createTeam: (record) => create(record, 'team'),
    retry: id => move(id, 'failed', 'pending'),
    pause: id => move(id, 'pending', 'paused'),
    resume: id => move(id, 'paused', 'pending'),
    cancel: (id, paused = false) => move(id, paused ? 'paused' : 'pending', 'cancelled'),
    async setAgentPause(teamId, jobId, paused) {
      const marker = filename(teamId, 'team') + '.' + encodeURIComponent(jobId) + '.pause';
      if (paused) await writeFile(marker, '1', { mode: 0o600 });
      else await rm(marker, { force: true });
    },
    async agentPaused(teamId, jobId) {
      const marker = filename(teamId, 'team') + '.' + encodeURIComponent(jobId) + '.pause';
      try { return await readFile(marker, 'utf8') === '1'; }
      catch (error) { if (!isMissing(error)) throw error; return false; }
    },
    claim: (id) => move(id, 'pending', 'claimed'),
    async finish(record, status, extra) {
      if (!['submitted', 'failed'].includes(status)) throw new Error('État final invalide.');
      await write({ ...record, ...extra, dispatchedAt: Date.now() }, status);
      await rm(filename(record.id, 'claimed'), { force: true });
      await rm(join(root, record.id + '.transition'), { force: true, recursive: true });
    },
    async recordMember(teamId, member) {
      const update = (teamUpdates.get(teamId) || Promise.resolve()).catch(() => {}).then(async () => {
        const path = filename(teamId, 'team');
        const team = JSON.parse(await readFile(path, 'utf8'));
        team.members = team.members.map((item) => item.jobId === member.jobId ? { ...item, ...member } : item);
        return write(team, 'team');
      });
      teamUpdates.set(teamId, update);
      try { return await update; }
      finally { if (teamUpdates.get(teamId) === update) teamUpdates.delete(teamId); }
    },
  };
}

export function publicDeferredItems(records, jobs = []) {
  const byId = new Map(jobs.map((job) => [job.jobId || job.id, job]));
  return records.map((item) => {
    if (item.status !== 'team') {
      const { id, title, createdAt, runAt, minBudget, status, jobId, error } = item;
      return { id, title, createdAt, runAt, minBudget, status, jobId, error };
    }
    return {
      id: item.id, title: item.title, createdAt: item.createdAt, status: 'team',
      members: item.members.map((member) => {
        const job = byId.get(member.jobId);
        return job ? {
          ...member,
          status: job.status,
          model: job.model,
          agentId: job.agentId ?? member.agentId ?? null,
          agentName: job.agentName ?? member.agentName ?? null,
          startedAt: job.startedAt,
          endedAt: job.endedAt,
          phase: job.activityPhase,
          error: job.error,
          summary: job.summary || String(job.response || '').slice(0, 340),
        } : member;
      }),
    };
  });
}
